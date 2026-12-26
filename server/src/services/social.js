import {
  Block,
  Connection,
  Conversation,
  Member,
  Notification,
  PushSubscription,
  User,
} from "../models.js";
import { env } from "../config.js";
import { fail, pair, publicUser } from "../security.js";
import webpush from "web-push";

let io;
export function setRealtime(server) {
  io = server;
}
export function realtimeReady() {
  return Boolean(io?.httpServer?.listening);
}
export function userOnline(user) {
  return Boolean(io?.sockets.adapter.rooms.get(`user:${user}`)?.size);
}
export function sessionOnline(session) {
  return Boolean(session && io?.sockets.adapter.rooms.get(`session:${session}`)?.size);
}
export function emitUser(user, event, data) {
  io?.to(`user:${user}`).emit(event, data);
}
export function emitSession(session, event, data) {
  io?.to(`session:${session}`).emit(event, data);
}
export function emitOtherSessions(user, session, event, data) {
  io?.to(`user:${user}`).except(`session:${session}`).emit(event, data);
}
export async function pushUser(user, payload) {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY || !env.VAPID_SUBJECT)
    return;
  webpush.setVapidDetails(
    env.VAPID_SUBJECT,
    env.VAPID_PUBLIC_KEY,
    env.VAPID_PRIVATE_KEY,
  );
  const subscriptions = await PushSubscription.find({ user });
  await Promise.allSettled(
    subscriptions.map(async (subscription) => {
      try {
        await webpush.sendNotification(
          subscription.toObject(),
          JSON.stringify(payload),
          {
            TTL: payload.kind === "calls" ? 40 : 86400,
            urgency: payload.kind === "calls" ? "high" : "normal",
          },
        );
      } catch (error) {
        if ([404, 410].includes(error.statusCode))
          await subscription.deleteOne();
      }
    }),
  );
}
export async function notify(user, kind, title, link, body = "", extra = {}) {
  const target = await User.findById(user);
  if (
    !target ||
    target.status !== "active" ||
    target.notifications?.[kind] === false
  )
    return;
  const notice = await Notification.create({
    user,
    kind,
    title,
    link,
    body: target.notifications.previews ? body : "",
  });
  emitUser(user, "notification", notice);
  await pushUser(user, {
    title,
    body: kind === "calls" ? body : notice.body,
    link,
    kind,
    ...extra,
  });
}
export async function blocked(a, b) {
  return Boolean(
    await Block.exists({
      $or: [
        { owner: a, target: b },
        { owner: b, target: a },
      ],
    }),
  );
}
export async function connected(a, b) {
  return Boolean(
    await Connection.exists({ pair: pair(a, b), state: "accepted" }),
  );
}
export async function sharedGroup(a, b) {
  if (String(a) === String(b)) return false;
  const myGroups = await Member.find({ user: a }).distinct("conversation");
  if (!myGroups.length) return false;
  const groupConvs = await Conversation.find({
    _id: { $in: myGroups },
    type: "group",
    restricted: { $ne: true },
  }).distinct("_id");
  if (!groupConvs.length) return false;
  return Boolean(
    await Member.exists({ conversation: { $in: groupConvs }, user: b }),
  );
}
export async function canDirectMessage(senderId, recipientId) {
  if (String(senderId) === String(recipientId)) return false;
  if (await blocked(senderId, recipientId)) return false;
  if (await connected(senderId, recipientId)) return true;
  const target = await User.findById(recipientId);
  if (!target || target.status !== "active" || !target.emailVerified)
    return false;
  if ((target.privacy?.groupMessages || "everyone") !== "everyone")
    return false;
  return sharedGroup(senderId, recipientId);
}
export async function allowed(a, b, preference) {
  if (String(a) === String(b) || (await blocked(a, b))) return false;
  const target = await User.findById(b);
  if (!target || target.status !== "active" || !target.emailVerified)
    return false;
  return (
    target.privacy[preference] === "everyone" ||
    (target.privacy[preference] === "connections" && (await connected(a, b)))
  );
}
export async function visibleUser(
  viewer,
  target,
  { inSharedGroup = false } = {},
) {
  if (
    !target ||
    target.status !== "active" ||
    !target.emailVerified ||
    (await blocked(viewer, target.id))
  )
    return null;
  const isConnection =
    String(viewer) === target.id || (await connected(viewer, target.id));
  const isGroupPeer =
    inSharedGroup && !(await blocked(viewer, target.id));
  const can = (key) =>
    target.privacy[key] === "everyone" ||
    (target.privacy[key] === "connections" &&
      (isConnection ||
        (isGroupPeer && (key === "avatar" || key === "about")))) ||
    String(viewer) === target.id;
  return {
    ...publicUser(target),
    ...(can("avatar") && { avatar: target.avatar }),
    ...(can("about") && { about: target.about }),
    ...(can("lastSeen") && { lastSeen: target.lastSeen }),
    ...(can("online") && {
      availability: target.availability,
      online: userOnline(target.id),
    }),
  };
}
export async function requireMember(user, conversationId, action) {
  const [membership, conversation] = await Promise.all([
    Member.findOne({ user, conversation: conversationId }),
    Conversation.findById(conversationId),
  ]);
  if (!membership || !conversation || conversation.restricted)
    fail(403, "Conversation unavailable");
  if (
    action &&
    conversation.type === "group" &&
    conversation.permissions[action] === "admins" &&
    membership.role !== "admin"
  )
    fail(403, "Group administrator permission required");
  if (action === "send" && conversation.type === "direct") {
    const other = await Member.findOne({
      conversation: conversationId,
      user: { $ne: user },
    });
    if (
      !other ||
      (await blocked(user, other.user)) ||
      !(await canDirectMessage(user, other.user))
    )
      fail(403, "Messaging unavailable");
  }
  return { membership, conversation };
}
export async function directConversation(user, other) {
  if (!(await canDirectMessage(user, other))) {
    const isBlocked = await blocked(user, other);
    fail(
      403,
      isBlocked
        ? "Conversation unavailable"
        : "Only accepted connections can message this user directly",
    );
  }
  const key = pair(user, other);
  const conversation = await Conversation.findOneAndUpdate(
    { pair: key },
    { $setOnInsert: { type: "direct", pair: key, creator: user } },
    { upsert: true, returnDocument: "after" },
  );
  await Member.bulkWrite([
    {
      updateOne: {
        filter: { conversation: conversation.id, user },
        update: {
          $setOnInsert: { conversation: conversation.id, user },
          $set: { deleted: false },
        },
        upsert: true,
      },
    },
    {
      updateOne: {
        filter: { conversation: conversation.id, user: other },
        update: {
          $setOnInsert: { conversation: conversation.id, user: other },
        },
        upsert: true,
      },
    },
  ]);
  return conversation;
}
export async function broadcastConversation(conversation, event, data) {
  const members = await Member.find({ conversation }).select("user");
  for (const member of members) emitUser(member.user, event, data);
}
