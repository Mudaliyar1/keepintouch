import crypto from "node:crypto";
import mongoose from "mongoose";
import {
  Block,
  Connection,
  Conversation,
  Member,
  Notification,
  PushSubscription,
  RealtimeEvent,
  Session,
  User,
} from "../models.js";
import { env } from "../config.js";
import { fail, pair, publicUser } from "../security.js";
import webpush from "web-push";

export const INSTANCE_ID = crypto.randomUUID();

let io;
let changeStream;
let pollTimer;
let lastPolledId = null;
const sseStreams = new Map();
const SSE_EVENTS = new Set([
  "notification",
  "call:incoming",
  "call:end",
  "call:other-device",
  "call:accepted",
  "session:revoked",
]);

export function registerUserStream(userId, sessionId, res) {
  const entry = {
    userId: String(userId),
    sessionId: String(sessionId || ""),
    res,
  };
  let set = sseStreams.get(entry.userId);
  if (!set) {
    set = new Set();
    sseStreams.set(entry.userId, set);
  }
  set.add(entry);
  return () => {
    const current = sseStreams.get(entry.userId);
    if (!current) return;
    current.delete(entry);
    if (!current.size) sseStreams.delete(entry.userId);
  };
}

function pushSse(kind, target, exceptSession, event, data) {
  if (!SSE_EVENTS.has(event)) return;
  const payload = `event: ${event}\ndata: ${JSON.stringify(data ?? null)}\n\n`;
  if (kind === "session") {
    for (const set of sseStreams.values()) {
      for (const entry of set) {
        if (entry.sessionId === String(target)) {
          try {
            entry.res.write(payload);
          } catch {}
        }
      }
    }
    return;
  }
  const set = sseStreams.get(String(target));
  if (!set?.size) return;
  for (const entry of set) {
    if (
      kind === "otherSessions" &&
      exceptSession &&
      entry.sessionId === String(exceptSession)
    )
      continue;
    try {
      entry.res.write(payload);
    } catch {}
  }
}

function deliverLocal(kind, target, exceptSession, event, data) {
  pushSse(kind, target, exceptSession, event, data);
  if (!io) return;
  if (kind === "user") io.to(`user:${target}`).emit(event, data);
  else if (kind === "session") io.to(`session:${target}`).emit(event, data);
  else if (kind === "otherSessions")
    io.to(`user:${target}`).except(`session:${exceptSession}`).emit(event, data);
}

function relayRemote(kind, target, event, data, exceptSession = null) {
  if (!io || env.NODE_ENV === "test") return;
  RealtimeEvent.create({
    instanceId: INSTANCE_ID,
    kind,
    target: String(target),
    ...(exceptSession ? { exceptSession: String(exceptSession) } : {}),
    event,
    data,
    expiresAt: new Date(Date.now() + 60_000),
  }).catch(() => {});
}

function startPollingFallback() {
  if (pollTimer || env.NODE_ENV === "test") return;
  if (!lastPolledId) lastPolledId = new mongoose.Types.ObjectId();
  pollTimer = setInterval(async () => {
    if (!io) return;
    try {
      const rows = await RealtimeEvent.find({
        _id: { $gt: lastPolledId },
        instanceId: { $ne: INSTANCE_ID },
      })
        .sort({ _id: 1 })
        .limit(100)
        .lean();
      for (const row of rows) {
        lastPolledId = row._id;
        deliverLocal(
          row.kind,
          row.target,
          row.exceptSession,
          row.event,
          row.data,
        );
      }
    } catch {}
  }, 400);
  pollTimer.unref?.();
}

export function stopRealtime() {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  if (changeStream) {
    changeStream.close().catch(() => {});
    changeStream = null;
  }
}

export function setRealtime(server) {
  stopRealtime();
  io = server;
  if (!server || env.NODE_ENV === "test") return;
  try {
    changeStream = RealtimeEvent.watch([
      { $match: { operationType: "insert" } },
    ]);
    changeStream.on("change", (change) => {
      const doc = change?.fullDocument;
      if (!doc || doc.instanceId === INSTANCE_ID) return;
      deliverLocal(doc.kind, doc.target, doc.exceptSession, doc.event, doc.data);
    });
    changeStream.on("error", () => {
      if (changeStream) {
        changeStream.close().catch(() => {});
        changeStream = null;
      }
      startPollingFallback();
    });
  } catch {
    startPollingFallback();
  }
}
export function realtimeReady() {
  return Boolean(io?.httpServer?.listening);
}
export function userOnline(user) {
  return Boolean(io?.sockets.adapter.rooms.get(`user:${user}`)?.size);
}
export function hasActiveUserStream(userId) {
  return Boolean(sseStreams.get(String(userId))?.size);
}
export function sessionOnline(session) {
  return Boolean(session && io?.sockets.adapter.rooms.get(`session:${session}`)?.size);
}
export async function isUserOnlineAnywhere(user) {
  if (userOnline(user)) return true;
  if (env.NODE_ENV === "test") return false;
  return Boolean(
    await Session.exists({
      user,
      socketOnline: true,
      revokedAt: null,
      expiresAt: { $gt: new Date() },
      socketSeenAt: { $gt: new Date(Date.now() - 45_000) },
    }),
  );
}
export async function isSessionOnlineAnywhere(session) {
  if (!session) return false;
  if (sessionOnline(session)) return true;
  if (env.NODE_ENV === "test") return false;
  return Boolean(
    await Session.exists({
      _id: session,
      socketOnline: true,
      revokedAt: null,
      expiresAt: { $gt: new Date() },
      socketSeenAt: { $gt: new Date(Date.now() - 45_000) },
    }),
  );
}
export function emitUser(user, event, data) {
  deliverLocal("user", String(user), null, event, data);
  relayRemote("user", String(user), event, data);
}
export function emitSession(session, event, data) {
  deliverLocal("session", String(session), null, event, data);
  relayRemote("session", String(session), event, data);
}
export function emitOtherSessions(user, session, event, data) {
  deliverLocal("otherSessions", String(user), String(session), event, data);
  relayRemote("otherSessions", String(user), event, data, String(session));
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
    body: target.notifications?.previews !== false ? body : "",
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
    ...(can("online")
      ? {
          availability: target.availability,
          online: await isUserOnlineAnywhere(target.id),
        }
      : {}),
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
