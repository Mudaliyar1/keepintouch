import express from "express";
import crypto from "node:crypto";
import { z } from "zod";
import {
  Block,
  Call,
  Connection,
  Conversation,
  GroupEvent,
  Member,
  Message,
  Media,
  Receipt,
  User,
} from "../models.js";
import { fail, objectId, pair, publicUser } from "../security.js";
import {
  allowed,
  blocked,
  broadcastConversation,
  canDirectMessage,
  connected,
  directConversation,
  emitUser,
  hasActiveUserStream,
  isUserOnlineAnywhere,
  notify,
  requireMember,
  sharedGroup,
  visibleUser,
} from "../services/social.js";
import {
  cacheWrap,
  convsCacheKey,
  invalidateConversationCaches,
} from "../services/cache.js";
import { getActiveGroupCalls } from "./calls.js";

export const chatRouter = express.Router();
const visibilityFilter = (userId) => ({
  $or: [
    { visibleTo: { $exists: false } },
    { visibleTo: { $size: 0 } },
    { visibleTo: userId },
  ],
});

const sinceDate = (member) => {
  const ms = Math.max(
    member?.clearedAt?.getTime() || 0,
    member?.historyFrom?.getTime() || 0,
  );
  return ms > 0 ? new Date(ms) : null;
};

const isVoiceAttachment = (item) =>
  !item ||
  item.category === "voice" ||
  Boolean(item.mime?.startsWith("audio/")) ||
  /^(voice|audio)[-_]/i.test(item.filename || "");

const messageInput = z.object({
  conversation: objectId,
  clientId: z.string().uuid(),
  text: z.string().trim().max(8000).default(""),
  media: objectId.optional(),
  replyTo: objectId.optional(),
  forward: objectId.optional(),
});
async function presentMessages(messages, user) {
  if (!messages.length) return [];
  const rows = messages.map((message) =>
    typeof message.toObject === "function" ? message.toObject() : { ...message },
  );
  const senderIds = [...new Set(rows.map((row) => String(row.sender)))];
  const mediaIds = rows
    .filter((row) => row.media && !row.deletedAt)
    .map((row) => row.media);
  const ownRows = rows.filter((row) => String(row.sender) === String(user));
  const ownIds = ownRows.map((row) => row._id);
  const ownConvIds = [...new Set(ownRows.map((row) => String(row.conversation)))];
  const [senders, attachments, receipts, groupConvs, groupMembers] =
    await Promise.all([
      User.find({ _id: { $in: senderIds } })
        .select("name username avatar privacy")
        .lean(),
      mediaIds.length
        ? Media.find({ _id: { $in: mediaIds } })
            .select("filename mime bytes category")
            .lean()
        : [],
      ownIds.length
        ? Receipt.find({ message: { $in: ownIds } })
            .select("message user deliveredAt readAt")
            .lean()
        : [],
      ownConvIds.length
        ? Conversation.find({ _id: { $in: ownConvIds }, type: "group" })
            .select("_id")
            .lean()
        : [],
      ownConvIds.length
        ? Member.find({
            conversation: { $in: ownConvIds },
            user: { $ne: user },
          })
            .select("conversation user historyFrom")
            .lean()
        : [],
    ]);
  const people = new Map(
    senders.map((sender) => {
      const canShowAvatar =
        String(sender._id) === String(user) ||
        sender.privacy?.avatar !== "nobody";
      return [
        String(sender._id),
        {
          _id: sender._id,
          name: sender.name,
          username: sender.username,
          ...(canShowAvatar && sender.avatar ? { avatar: sender.avatar } : {}),
        },
      ];
    }),
  );
  const media = new Map(attachments.map((item) => [String(item._id), item]));
  const groupSet = new Set(groupConvs.map((conv) => String(conv._id)));
  const membersByConv = new Map();
  for (const member of groupMembers) {
    const key = String(member.conversation);
    if (!membersByConv.has(key)) membersByConv.set(key, []);
    membersByConv.get(key).push(member);
  }
  const byMessage = new Map();
  for (const receipt of receipts) {
    const key = String(receipt.message);
    if (!byMessage.has(key)) byMessage.set(key, []);
    byMessage.get(key).push(receipt);
  }
  return rows.map((row) => {
    const senderId = String(row.sender);
    row.sender = people.get(senderId) || { name: "Deleted account" };
    row.media = !row.deletedAt ? media.get(String(row.media)) || null : null;
    if (row.deletedAt) {
      row.text = "";
      row.reactions = [];
    }
    if (senderId === String(user)) {
      row.receipts = byMessage.get(String(row._id)) || [];
      const convId = String(row.conversation);
      if (groupSet.has(convId)) {
        const msgTime = row.createdAt ? new Date(row.createdAt).getTime() : 0;
        const visibleSet =
          Array.isArray(row.visibleTo) && row.visibleTo.length
            ? new Set(row.visibleTo.map(String))
            : null;
        const eligible = (membersByConv.get(convId) || []).filter(
          (m) =>
            (!m.historyFrom || msgTime > new Date(m.historyFrom).getTime()) &&
            (!visibleSet || visibleSet.has(String(m.user))),
        );
        row.recipientIds = eligible.map((m) => String(m.user));
        row.recipientCount = row.recipientIds.length;
      } else {
        row.recipientCount = 1;
      }
    }
    delete row.hiddenBy;
    delete row.visibleTo;
    return row;
  });
}
export async function presentMessage(message, user) {
  return (await presentMessages([message], user))[0];
}
export async function sendMessage(user, input) {
  const data = messageInput.parse(input);
  const { conversation } = await requireMember(
    user.id,
    data.conversation,
    "send",
  );
  let message = await Message.findOne({
    sender: user.id,
    clientId: data.clientId,
  });
  if (message) {
    if (String(message.conversation) !== data.conversation)
      fail(409, "Message identifier already in use");
    return presentMessage(message, user.id);
  }
  if (
    data.media &&
    !(await Media.exists({
      _id: data.media,
      uploader: user.id,
      conversation: conversation.id,
    }))
  )
    fail(403, "Attachment unavailable");
  if (
    data.replyTo &&
    !(await Message.exists({
      _id: data.replyTo,
      conversation: conversation.id,
      deletedAt: null,
      hiddenBy: { $ne: user.id },
    }))
  )
    fail(400, "Reply unavailable");
  if (data.forward) {
    const original = await Message.findOne({
      _id: data.forward,
      deletedAt: null,
      hiddenBy: { $ne: user.id },
    });
    if (!original) fail(404, "Message unavailable");
    await requireMember(user.id, original.conversation);
    data.text = original.text;
    data.media = original.media;
  }
  if (!data.text && !data.media) fail(400, "Enter a message or attachment");
  if (data.media) {
    const updated = await Media.updateOne(
      { _id: data.media, deletingAt: null },
      { lastUsedAt: new Date() },
    );
    if (!updated.matchedCount) fail(404, "Attachment unavailable");
  }
  try {
    message = await Message.create({
      ...data,
      sender: user.id,
      forwarded: Boolean(data.forward),
    });
  } catch (error) {
    if (error.code !== 11000) throw error;
    message = await Message.findOne({
      sender: user.id,
      clientId: data.clientId,
    });
    if (String(message.conversation) !== data.conversation)
      fail(409, "Message identifier already in use");
    return presentMessage(message, user.id);
  }
  await Promise.all([
    Conversation.updateOne(
      { _id: conversation.id },
      { $max: { lastMessage: message._id } },
    ),
    Member.updateMany(
      { conversation: conversation.id, deleted: true },
      { $set: { deleted: false } },
    ),
  ]);
  const row = await presentMessage(message, user.id);
  delete row.receipts;
  const senderRecipientIds = row.recipientIds;
  delete row.recipientIds;
  await broadcastConversation(conversation.id, "message", row);
  invalidateConversationCaches(Member, conversation.id).catch(() => {});
  const members = await Member.find({
    conversation: conversation.id,
    user: { $ne: user.id },
    muted: { $ne: true },
  });
  const streamDeliveredIds = [];
  await Promise.allSettled(
    members.map(async (member) => {
      if (hasActiveUserStream(member.user)) {
        streamDeliveredIds.push(member.user);
      }
      await notify(
        member.user,
        conversation.type === "group" ? "group" : "personal",
        `New message from ${user.name}`,
        `/app/chats/${conversation.id}`,
        data.text || "Attachment",
      );
    }),
  );
  if (streamDeliveredIds.length) {
    const streamUsers = await User.find({
      _id: { $in: streamDeliveredIds },
      status: "active",
    });
    await Promise.allSettled(
      streamUsers.map((recipient) => recordReceipts(recipient, [message], false)),
    );
  }
  return {
    ...row,
    receipts: [],
    ...(senderRecipientIds && { recipientIds: senderRecipientIds }),
  };
}
export async function receipt(user, messageId, read = false) {
  const message = await Message.findById(objectId.parse(messageId));
  if (!message || String(message.sender) === user.id) return;
  await requireMember(user.id, message.conversation);
  await recordReceipts(user, [message], read);
}
async function recordReceipts(user, messages, read) {
  if (!messages.length) return;
  const time = new Date();
  const stamps = {
    deliveredAt: time,
    ...(read && user.privacy.receipts && { readAt: time }),
  };
  const operations = messages.map((message) => ({
    updateOne: {
      filter: { message: message._id, user: user.id },
      update: { $min: stamps },
      upsert: true,
    },
  }));
  try {
    await Receipt.bulkWrite(operations, { ordered: false });
  } catch (error) {
    if (
      error.code !== 11000 &&
      !(
        error.writeErrors?.length &&
        error.writeErrors.every((item) => item.code === 11000)
      )
    )
      throw error;
    await Receipt.bulkWrite(
      operations.map((operation) => ({
        updateOne: { ...operation.updateOne, upsert: false },
      })),
      { ordered: false },
    );
  }
  const senderByMessage = new Map(
    messages.map((message) => [String(message._id), message.sender]),
  );
  const rows = await Receipt.find({
    message: { $in: messages.map((message) => message._id) },
    user: user.id,
  }).lean();
  for (const row of rows)
    emitUser(senderByMessage.get(String(row.message)), "receipt", row);
}
export async function syncPendingDeliveriesForUser(user) {
  const memberships = await Member.find({ user: user.id }).populate(
    "conversation",
    "restricted",
  );
  const conversations = memberships
    .filter((member) => member.conversation && !member.conversation.restricted)
    .map((member) => {
      const since = sinceDate(member);
      return {
        conversation: member.conversation._id,
        ...(since && { createdAt: { $gt: since } }),
      };
    });
  if (!conversations.length) return;
  const rows = await Message.aggregate([
    {
      $match: {
        $or: conversations,
        ...visibilityFilter(user._id),
        sender: { $ne: user._id },
        hiddenBy: { $ne: user._id },
      },
    },
    { $sort: { _id: -1 } },
    { $limit: 200 },
    {
      $lookup: {
        from: Receipt.collection.name,
        localField: "_id",
        foreignField: "message",
        pipeline: [
          { $match: { user: user._id, deliveredAt: { $exists: true } } },
          { $project: { _id: 1 } },
        ],
        as: "delivered",
      },
    },
    { $match: { delivered: { $size: 0 } } },
    { $project: { _id: 1, sender: 1, conversation: 1 } },
  ]);
  if (rows.length) await recordReceipts(user, rows, false);
}

export async function markConversationDeliveredForUser(
  user,
  { conversationId = null, messageId = null } = {},
) {
  if (messageId) {
    await receipt(user, messageId, false);
    return;
  }
  if (!conversationId) {
    await syncPendingDeliveriesForUser(user);
    return;
  }
  const { membership } = await requireMember(user.id, conversationId);
  const since = sinceDate(membership);
  const rows = await Message.aggregate([
    {
      $match: {
        conversation: membership.conversation,
        ...(since && { createdAt: { $gt: since } }),
        ...visibilityFilter(user._id),
        sender: { $ne: user._id },
        hiddenBy: { $ne: user._id },
      },
    },
    { $sort: { _id: -1 } },
    { $limit: 100 },
    {
      $lookup: {
        from: Receipt.collection.name,
        localField: "_id",
        foreignField: "message",
        pipeline: [
          { $match: { user: user._id, deliveredAt: { $exists: true } } },
          { $project: { _id: 1 } },
        ],
        as: "delivered",
      },
    },
    { $match: { delivered: { $size: 0 } } },
    { $project: { _id: 1, sender: 1, conversation: 1 } },
  ]);
  if (rows.length) await recordReceipts(user, rows, false);
}

export async function syncPendingDeliveries(user, socket) {
  const memberships = await Member.find({ user: user.id }).populate(
    "conversation",
    "restricted",
  );
  const conversations = memberships
    .filter((member) => member.conversation && !member.conversation.restricted)
    .map((member) => {
      const since = sinceDate(member);
      return {
        conversation: member.conversation._id,
        ...(since && { createdAt: { $gt: since } }),
      };
    });
  if (!conversations.length) return;
  let cursor;
  while (socket.connected) {
    const rows = await Message.aggregate([
      {
        $match: {
          $or: conversations,
          ...visibilityFilter(user._id),
          sender: { $ne: user._id },
          hiddenBy: { $ne: user._id },
          ...(cursor && { _id: { $gt: cursor } }),
        },
      },
      { $sort: { _id: 1 } },
      {
        $lookup: {
          from: Receipt.collection.name,
          localField: "_id",
          foreignField: "message",
          pipeline: [
            { $match: { user: user._id, deliveredAt: { $exists: true } } },
            { $project: { _id: 1 } },
          ],
          as: "delivered",
        },
      },
      { $match: { delivered: { $size: 0 } } },
      { $limit: 100 },
      {
        $project: {
          _id: 1,
          sender: 1,
          conversation: 1,
          text: 1,
          media: 1,
          deletedAt: 1,
          createdAt: 1,
        },
      },
    ]);
    if (!rows.length || !socket.connected) return;
    const acknowledged = await socket
      .timeout(10000)
      .emitWithAck("message:pending", rows);
    if (acknowledged !== true || !socket.connected) return;
    await recordReceipts(user, rows, false);
    cursor = rows.at(-1)._id;
    if (rows.length < 100) return;
  }
}
chatRouter.get("/conversations", async (req, res) => {
  const viewerId = req.user.id;
  const payload = await cacheWrap(convsCacheKey(viewerId), 15, async () => {
    const memberships = await Member.find({
      user: viewerId,
      deleted: { $ne: true },
    })
      .populate("conversation")
      .sort({ pinned: -1, updatedAt: -1 });
    const activeMemberships = memberships.filter(
      (m) => m.conversation && !m.conversation.restricted,
    );
    if (!activeMemberships.length) return [];

    const directConvIds = activeMemberships
      .filter((m) => m.conversation.type === "direct")
      .map((m) => m.conversation._id);
    const groupIds = activeMemberships
      .filter((m) => m.conversation.type === "group")
      .map((m) => m.conversation._id);

    const [
      otherDirectMembers,
      myBlocks,
      myConnections,
      activeGroupCalls,
      groupCounts,
      myGroupConvIds,
    ] = await Promise.all([
      directConvIds.length
        ? Member.find({
            conversation: { $in: directConvIds },
            user: { $ne: viewerId },
          }).lean()
        : [],
      Block.find({ $or: [{ owner: viewerId }, { target: viewerId }] }).lean(),
      Connection.find({ users: viewerId, state: "accepted" }).lean(),
      getActiveGroupCalls(groupIds),
      groupIds.length
        ? Member.aggregate([
            { $match: { conversation: { $in: groupIds } } },
            { $group: { _id: "$conversation", count: { $sum: 1 } } },
          ])
        : [],
      Member.find({ user: viewerId }).distinct("conversation"),
    ]);

    const otherByConv = new Map(
      otherDirectMembers.map((m) => [String(m.conversation), String(m.user)]),
    );
    const blockedIds = new Set();
    for (const b of myBlocks) {
      const o = String(b.owner);
      const t = String(b.target);
      if (o !== String(viewerId)) blockedIds.add(o);
      if (t !== String(viewerId)) blockedIds.add(t);
    }
    const connectedIds = new Set();
    for (const c of myConnections) {
      for (const uid of c.users || []) {
        if (String(uid) !== String(viewerId)) connectedIds.add(String(uid));
      }
    }

    const peerUserIds = [
      ...new Set(
        otherDirectMembers
          .map((m) => String(m.user))
          .filter((uid) => uid && !blockedIds.has(uid)),
      ),
    ];

    const nonConnectedPeerIds = peerUserIds.filter((uid) => !connectedIds.has(uid));
    let sharedPeerIds = new Set();
    let peerUsers = [];
    if (peerUserIds.length) {
      const validMyGroupConvs = myGroupConvIds.length
        ? await Conversation.find({
            _id: { $in: myGroupConvIds },
            type: "group",
            restricted: { $ne: true },
          }).distinct("_id")
        : [];
      const [usersLoaded, sharedUsersLoaded] = await Promise.all([
        User.find({ _id: { $in: peerUserIds } }),
        nonConnectedPeerIds.length && validMyGroupConvs.length
          ? Member.find({
              conversation: { $in: validMyGroupConvs },
              user: { $in: nonConnectedPeerIds },
            }).distinct("user")
          : [],
      ]);
      peerUsers = usersLoaded;
      sharedPeerIds = new Set(sharedUsersLoaded.map(String));
    }

    const onlineCheckIds = peerUsers
      .filter((u) => {
        if (u.status !== "active" || !u.emailVerified) return false;
        const priv = u.privacy?.online || "connections";
        return (
          priv === "everyone" ||
          (priv === "connections" && connectedIds.has(u.id)) ||
          String(viewerId) === u.id
        );
      })
      .map((u) => u.id);
    const onlineSet = new Set();
    await Promise.all(
      onlineCheckIds.map(async (uid) => {
        if (await isUserOnlineAnywhere(uid)) onlineSet.add(uid);
      }),
    );

    const peerById = new Map();
    const canMsgByPeerId = new Map();
    for (const target of peerUsers) {
      if (target.status !== "active" || !target.emailVerified) continue;
      const isConn = connectedIds.has(target.id);
      const isGroupPeer = sharedPeerIds.has(target.id);
      const can = (key) =>
        target.privacy[key] === "everyone" ||
        (target.privacy[key] === "connections" &&
          (isConn || (isGroupPeer && (key === "avatar" || key === "about")))) ||
        String(viewerId) === target.id;
      peerById.set(target.id, {
        ...publicUser(target),
        ...(can("avatar") && { avatar: target.avatar }),
        ...(can("about") && { about: target.about }),
        ...(can("lastSeen") && { lastSeen: target.lastSeen }),
        ...(can("online")
          ? {
              availability: target.availability,
              online: onlineSet.has(target.id),
            }
          : {}),
      });
      canMsgByPeerId.set(
        target.id,
        isConn ||
          ((target.privacy?.groupMessages || "everyone") === "everyone" &&
            isGroupPeer),
      );
    }

    const eligibleRows = [];
    for (const member of activeMemberships) {
      const conversation = member.conversation;
      let peer;
      let isConnected = true;
      let canMessage = true;
      if (conversation.type === "direct") {
        const otherId = otherByConv.get(conversation.id);
        peer = otherId ? peerById.get(otherId) : null;
        if (!peer) continue;
        isConnected = connectedIds.has(otherId);
        canMessage = Boolean(canMsgByPeerId.get(otherId));
      }
      eligibleRows.push({
        member,
        conversation,
        peer,
        isConnected,
        canMessage,
        since: sinceDate(member),
      });
    }
    if (!eligibleRows.length) return [];

    const lastMsgFilters = eligibleRows.map(({ conversation, since }) => ({
      conversation: conversation._id,
      ...visibilityFilter(req.user._id),
      hiddenBy: { $ne: req.user._id },
      ...(since && { createdAt: { $gt: since } }),
    }));
    const unreadFilters = eligibleRows.map(({ member, conversation, since }) => ({
      conversation: conversation._id,
      ...visibilityFilter(req.user._id),
      hiddenBy: { $ne: req.user._id },
      sender: { $ne: req.user._id },
      createdAt: {
        $gt: new Date(
          Math.max(member.readAt?.getTime() || 0, since?.getTime() || 0),
        ),
      },
    }));
    const callEligible = eligibleRows.filter(
      ({ conversation }) =>
        conversation.type === "direct" || conversation.type === "group",
    );
    const callFilters = callEligible.map(({ conversation, since }) => ({
      conversation: conversation._id,
      $or: [
        { caller: req.user._id },
        { recipient: req.user._id },
        { participants: req.user._id },
      ],
      ...(since && { createdAt: { $gt: since } }),
    }));

    const [lastMsgGroups, unreadGroups, lastCallGroups] = await Promise.all([
      Message.aggregate([
        { $match: { $or: lastMsgFilters } },
        { $sort: { _id: -1 } },
        { $group: { _id: "$conversation", doc: { $first: "$$ROOT" } } },
      ]),
      Message.aggregate([
        { $match: { $or: unreadFilters } },
        { $group: { _id: "$conversation", count: { $sum: 1 } } },
      ]),
      callFilters.length
        ? Call.aggregate([
            { $match: { $or: callFilters } },
            { $sort: { _id: -1 } },
            { $group: { _id: "$conversation", doc: { $first: "$$ROOT" } } },
          ])
        : [],
    ]);

    const lastMsgByConv = new Map(
      lastMsgGroups.map((g) => [String(g._id), g.doc]),
    );
    const unreadByConv = new Map(
      unreadGroups.map((g) => [String(g._id), g.count]),
    );
    const lastCallByConv = new Map(
      lastCallGroups.map((g) => [String(g._id), g.doc]),
    );
    const memberCountMap = new Map(
      groupCounts.map((item) => [String(item._id), item.count]),
    );

    const visibleRows = eligibleRows.map(
      ({ member, conversation, peer, isConnected, canMessage }) => {
        const cid = conversation.id;
        return {
          ...conversation.toObject(),
          peer,
          connected: isConnected,
          canMessage,
          settings: {
            pinned: member.pinned,
            archived: member.archived,
            muted: member.muted,
            unread: member.unread,
            role: member.role,
          },
          last: lastMsgByConv.get(cid) || null,
          lastCall: lastCallByConv.get(cid) || null,
          unreadCount: unreadByConv.get(cid) || 0,
          ...(conversation.type === "group" && {
            activeCall: activeGroupCalls.get(cid) || null,
            memberCount: memberCountMap.get(cid) || 0,
          }),
        };
      },
    );

    const previews = await presentMessages(
      visibleRows.map((row) => row.last).filter(Boolean),
      viewerId,
    );
    const previewById = new Map(previews.map((row) => [String(row._id), row]));
    for (const row of visibleRows) {
      if (row.last) row.last = previewById.get(String(row.last._id)) || row.last;
    }

    const activity = (row) =>
      Math.max(
        new Date(row.last?.createdAt || row.createdAt),
        new Date(row.lastCall?.createdAt || row.createdAt),
      );
    return visibleRows.sort(
      (a, b) =>
        Number(Boolean(b.settings.pinned)) -
          Number(Boolean(a.settings.pinned)) || activity(b) - activity(a),
    );
  });
  res.json(payload);
});
chatRouter.post("/direct", async (req, res) =>
  res.json(
    await directConversation(req.user.id, objectId.parse(req.body.user)),
  ),
);
chatRouter.post("/groups", async (req, res) => {
  const data = z
    .object({
      name: z.string().trim().min(2).max(80),
      description: z.string().max(500).default(""),
      members: z.array(objectId).max(100).default([]),
    })
    .parse(req.body);
  for (const user of new Set(data.members))
    if (
      !(await connected(req.user.id, user)) ||
      !(await allowed(req.user.id, user, "groups"))
    )
      fail(403, "A selected member is unavailable");
  const conversation = await Conversation.create({
    type: "group",
    name: data.name,
    description: data.description,
    creator: req.user.id,
  });
  await Member.create([
    { conversation: conversation.id, user: req.user.id, role: "admin" },
    ...[...new Set(data.members)].map((user) => ({
      conversation: conversation.id,
      user,
    })),
  ]);
  const memberUsers = data.members.length
    ? await User.find({ _id: { $in: [...new Set(data.members)] } })
        .select("name")
        .lean()
    : [];
  const memberNames = new Map(memberUsers.map((u) => [String(u._id), u.name]));
  await GroupEvent.create([
    {
      conversation: conversation.id,
      type: "created",
      actor: req.user.id,
      target: req.user.id,
      text: `${req.user.name} created the group`,
    },
    ...[...new Set(data.members)].map((userId) => ({
      conversation: conversation.id,
      type: "added",
      actor: req.user.id,
      target: userId,
      text: `${req.user.name} added ${memberNames.get(String(userId)) || "a member"}`,
    })),
  ]);
  await Promise.allSettled(
    data.members.map((user) =>
      notify(
        user,
        "group",
        `Added to ${data.name}`,
        `/app/chats/${conversation.id}`,
      ),
    ),
  );
  res.status(201).json(conversation);
});
chatRouter.get("/:id/members", async (req, res) => {
  const { conversation } = await requireMember(req.user.id, req.params.id);
  const rows = await Member.find({ conversation: req.params.id });
  const otherPairs = rows
    .filter((row) => String(row.user) !== req.user.id)
    .map((row) => pair(req.user.id, row.user));
  const connRows = otherPairs.length
    ? await Connection.find({ pair: { $in: otherPairs } }).lean()
    : [];
  const connByPair = new Map(connRows.map((c) => [c.pair, c]));
  res.json(
    (
      await Promise.all(
        rows.map(async (row) => {
          const target = await User.findById(row.user);
          const visible = await visibleUser(req.user.id, target, {
            inSharedGroup: conversation.type === "group",
          });
          if (!visible) return null;
          const uid = String(row.user);
          if (uid === req.user.id) {
            return {
              role: row.role,
              user: visible,
              self: true,
              canMessage: false,
              canRequest: false,
              connection: null,
            };
          }
          const connDoc = connByPair.get(pair(req.user.id, uid));
          const [canMessage, canRequest] = await Promise.all([
            canDirectMessage(req.user.id, uid),
            allowed(req.user.id, uid, "requests"),
          ]);
          return {
            role: row.role,
            user: visible,
            self: false,
            canMessage,
            canRequest,
            groupMessagesPolicy: target?.privacy?.groupMessages || "everyone",
            connection: connDoc
              ? {
                  _id: String(connDoc._id),
                  state: connDoc.state,
                  incoming: String(connDoc.requester) !== req.user.id,
                }
              : null,
          };
        }),
      )
    ).filter(Boolean),
  );
});
chatRouter.patch("/:id/group", async (req, res) => {
  const { conversation, membership } = await requireMember(
    req.user.id,
    req.params.id,
    "edit",
  );
  if (conversation.type !== "group") fail(400, "Group required");
  const data = z
    .object({
      name: z.string().trim().min(2).max(80).optional(),
      description: z.string().max(500).optional(),
      permissions: z
        .object({
          send: z.enum(["members", "admins"]),
          edit: z.enum(["members", "admins"]),
          add: z.enum(["members", "admins"]),
          invite: z.enum(["members", "admins"]),
        })
        .partial()
        .optional(),
    })
    .parse(req.body);
  if (data.permissions && membership.role !== "admin")
    fail(403, "Administrator required");
  if (data.permissions)
    Object.assign(conversation.permissions, data.permissions);
  delete data.permissions;
  Object.assign(conversation, data);
  await conversation.save();
  await broadcastConversation(conversation.id, "conversation", conversation.id);
  res.json(conversation);
});
chatRouter.post("/:id/members", async (req, res) => {
  const { conversation } = await requireMember(
    req.user.id,
    req.params.id,
    "add",
  );
  if (conversation.type !== "group") fail(400, "Group required");
  const targets = [
    ...new Set(
      Array.isArray(req.body?.users)
        ? req.body.users.map((value) => objectId.parse(value))
        : [objectId.parse(req.body.user)],
    ),
  ];
  if (!targets.length) fail(400, "Select at least one member");
  for (const target of targets) {
    if (
      !(await connected(req.user.id, target)) ||
      !(await allowed(req.user.id, target, "groups"))
    )
      fail(403, "Member unavailable");
  }
  const shareHistory = z.boolean().default(false).parse(req.body?.shareHistory);
  const historyFloor = shareHistory ? null : new Date();
  const targetUsers = await User.find({ _id: { $in: targets } })
    .select("name")
    .lean();
  const namesById = new Map(targetUsers.map((u) => [String(u._id), u.name]));
  await Promise.all(
    targets.map(async (target) => {
      const result = await Member.updateOne(
        { conversation: conversation.id, user: target },
        {
          $setOnInsert: { conversation: conversation.id, user: target },
          ...(shareHistory
            ? { $unset: { historyFrom: "" }, $set: { clearedAt: null } }
            : { $set: { historyFrom: historyFloor } }),
        },
        { upsert: true },
      );
      if (result.upsertedCount) {
        await GroupEvent.create({
          conversation: conversation.id,
          type: "added",
          actor: req.user.id,
          target,
          text: `${req.user.name} added ${namesById.get(String(target)) || "a member"}`,
        });
      }
      await notify(
        target,
        "group",
        `Added to ${conversation.name}`,
        `/app/chats/${conversation.id}`,
      );
    }),
  );
  await broadcastConversation(conversation.id, "conversation", conversation.id);
  res.json({ success: true });
});
chatRouter.patch("/:id/members/:user", async (req, res) => {
  const { conversation, membership } = await requireMember(
    req.user.id,
    req.params.id,
  );
  if (conversation.type !== "group" || membership.role !== "admin")
    fail(403, "Administrator required");
  const target = objectId.parse(req.params.user);
  const role = z.enum(["member", "admin"]).parse(req.body.role);
  if (target === req.user.id) fail(400, "Cannot change your own role");
  const updated = await Member.updateOne(
    { conversation: conversation.id, user: target },
    { role },
  );
  if (!updated.matchedCount) fail(404, "Member not found");
  const targetUser = await User.findById(target).select("name").lean();
  await GroupEvent.create({
    conversation: conversation.id,
    type: role === "admin" ? "promoted" : "demoted",
    actor: req.user.id,
    target,
    text:
      role === "admin"
        ? `${req.user.name} made ${targetUser?.name || "a member"} an admin`
        : `${req.user.name} removed ${targetUser?.name || "a member"} as admin`,
  });
  await broadcastConversation(conversation.id, "conversation", conversation.id);
  res.json({ success: true });
});
chatRouter.delete("/:id/members/:user", async (req, res) => {
  const { conversation, membership } = await requireMember(
    req.user.id,
    req.params.id,
  );
  const target = objectId.parse(req.params.user);
  if (
    conversation.type !== "group" ||
    (target !== req.user.id && membership.role !== "admin")
  )
    fail(403, "Action unavailable");
  if (
    target === req.user.id &&
    membership.role === "admin" &&
    (await Member.countDocuments({
      conversation: conversation.id,
      role: "admin",
    })) === 1 &&
    (await Member.countDocuments({ conversation: conversation.id })) > 1
  )
    fail(400, "Assign another group administrator first");
  const targetUser = await User.findById(target).select("name").lean();
  await Member.deleteOne({ conversation: conversation.id, user: target });
  if (target === req.user.id) {
    const leaveText = `${targetUser?.name || "A member"} left the group`;
    await GroupEvent.create({
      conversation: conversation.id,
      type: "left",
      actor: target,
      target,
      text: leaveText,
    });
    const admins = await Member.find({
      conversation: conversation.id,
      role: "admin",
    })
      .select("user")
      .lean();
    const adminIds = admins.map((a) => a.user);
    if (adminIds.length) {
      const notice = await Message.create({
        conversation: conversation.id,
        sender: target,
        clientId: crypto.randomUUID(),
        text: leaveText,
        system: true,
        visibleTo: adminIds,
      });
      const row = await presentMessage(notice, String(adminIds[0]));
      delete row.receipts;
      for (const adminId of adminIds) {
        emitUser(adminId, "message", row);
        notify(
          adminId,
          "group",
          conversation.name || "Group update",
          `/app/chats/${conversation.id}`,
          row.text,
        ).catch(() => {});
      }
    }
  } else {
    const removedText = `${req.user.name} removed ${targetUser?.name || "a member"}`;
    await GroupEvent.create({
      conversation: conversation.id,
      type: "removed",
      actor: req.user.id,
      target,
      text: removedText,
    });
    const notice = await Message.create({
      conversation: conversation.id,
      sender: req.user.id,
      clientId: crypto.randomUUID(),
      text: removedText,
      system: true,
    });
    await Conversation.updateOne(
      { _id: conversation.id },
      { $max: { lastMessage: notice._id } },
    );
    const row = await presentMessage(notice, req.user.id);
    delete row.receipts;
    await broadcastConversation(conversation.id, "message", row);
  invalidateConversationCaches(Member, conversation.id).catch(() => {});
  }
  emitUser(target, "conversation", conversation.id);
  await broadcastConversation(conversation.id, "conversation", conversation.id);
  res.json({ success: true });
});
chatRouter.get("/:id/member-changes", async (req, res) => {
  const { conversation } = await requireMember(req.user.id, req.params.id);
  if (conversation.type !== "group") fail(400, "Group required");
  const events = await GroupEvent.find({ conversation: conversation.id })
    .sort({ _id: -1 })
    .limit(100)
    .lean();
  const userIds = [
    ...new Set(
      events
        .flatMap((event) => [event.actor, event.target])
        .filter(Boolean)
        .map(String),
    ),
  ];
  const users = userIds.length
    ? await User.find({ _id: { $in: userIds } })
        .select("name username avatar")
        .lean()
    : [];
  const byId = new Map(users.map((u) => [String(u._id), u]));
  res.json(
    events.map((event) => ({
      ...event,
      actorUser: byId.get(String(event.actor)) || { name: "Member" },
      targetUser: byId.get(String(event.target)) || { name: "Member" },
    })),
  );
});
chatRouter.patch("/:id/settings", async (req, res) => {
  const { membership } = await requireMember(req.user.id, req.params.id);
  const data = z
    .object({
      pinned: z.boolean(),
      archived: z.boolean(),
      muted: z.boolean(),
      unread: z.boolean(),
      clear: z.boolean(),
      delete: z.boolean(),
    })
    .partial()
    .parse(req.body);
  if (data.clear || data.delete) membership.clearedAt = new Date();
  if (data.delete) {
    membership.deleted = true;
    membership.pinned = false;
    membership.archived = false;
    membership.unread = false;
  }
  delete data.clear;
  delete data.delete;
  Object.assign(membership, data);
  await membership.save();
  res.json({ success: true });
});
chatRouter.get("/:id/shared", async (req, res) => {
  const { membership } = await requireMember(req.user.id, req.params.id);
  const since = sinceDate(membership);
  const filter = {
    conversation: req.params.id,
    ...visibilityFilter(req.user._id),
    deletedAt: null,
    hiddenBy: { $ne: req.user.id },
    ...(since && { createdAt: { $gt: since } }),
  };
  const [attachments, texts] = await Promise.all([
    Message.find({ ...filter, media: { $ne: null } })
      .sort({ _id: -1 })
      .limit(150)
      .populate("media", "filename mime bytes category createdAt"),
    Message.find({ ...filter, text: { $regex: "https?://" } })
      .sort({ _id: -1 })
      .select("text")
      .limit(100),
  ]);
  const sharedMedia = attachments
    .map((row) => row.media)
    .filter((item) => item && !isVoiceAttachment(item));
  const links = [
    ...new Set(
      texts.flatMap((row) => row.text.match(/https?:\/\/[^\s<>]+/g) || []),
    ),
  ].slice(0, 100);
  res.json({
    attachments: sharedMedia,
    photos: sharedMedia.filter((m) => m.mime?.startsWith("image/")),
    videos: sharedMedia.filter((m) => m.mime?.startsWith("video/")),
    docs: sharedMedia.filter(
      (m) => !m.mime?.startsWith("image/") && !m.mime?.startsWith("video/"),
    ),
    links,
  });
});
chatRouter.get("/:id/search", async (req, res) => {
  const { membership } = await requireMember(req.user.id, req.params.id);
  const q = z.string().trim().min(1).max(200).parse(req.query.q);
  const since = sinceDate(membership);
  const rows = await Message.find({
    conversation: req.params.id,
    ...visibilityFilter(req.user._id),
    hiddenBy: { $ne: req.user.id },
    deletedAt: null,
    ...(since && { createdAt: { $gt: since } }),
    text: { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" },
  })
    .sort({ _id: -1 })
    .limit(200)
    .select("_id")
    .lean();
  res.json({ matches: rows.map((row) => String(row._id)) });
});
chatRouter.get("/:id/messages", async (req, res) => {
  const { membership, conversation } = await requireMember(
    req.user.id,
    req.params.id,
  );
  const cursor = objectId.optional().parse(req.query.before);
  const until = objectId.optional().parse(req.query.until);
  const q = z.string().max(200).optional().parse(req.query.q);
  const since = sinceDate(membership);
  const idBounds =
    cursor || (!q && until)
      ? {
          _id: {
            ...(cursor && { $lt: cursor }),
            ...(!q && until && { $gte: until }),
          },
        }
      : {};
  const limit = !q && until ? 200 : 40;
  const filter = {
    conversation: req.params.id,
    ...visibilityFilter(req.user._id),
    hiddenBy: { $ne: req.user.id },
    ...idBounds,
    ...(since && { createdAt: { $gt: since } }),
    ...(q && {
      text: { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" },
      deletedAt: null,
    }),
  };
  const [messages, calls] = await Promise.all([
    Message.find(filter).sort({ _id: -1 }).limit(limit + 1),
    !q
      ? Call.find({
          conversation: conversation.id,
          $or: [
            { caller: req.user.id },
            { recipient: req.user.id },
            { participants: req.user.id },
          ],
          ...idBounds,
          ...(since && {
            createdAt: { $gt: since },
          }),
        })
          .sort({ _id: -1 })
          .limit(limit + 1)
      : [],
  ]);
  const timeline = [
    ...messages.map((row) => ({ row, kind: "message" })),
    ...calls.map((row) => ({ row, kind: "call" })),
  ].sort((a, b) => String(b.row._id).localeCompare(String(a.row._id)));
  let hasMore = timeline.length > limit;
  const page = timeline.slice(0, limit).reverse();
  if (!hasMore && !q && until && page.length) {
    const oldestId = page[0].row._id;
    hasMore = Boolean(
      await Message.exists({
        conversation: req.params.id,
        ...visibilityFilter(req.user._id),
        hiddenBy: { $ne: req.user.id },
        _id: { $lt: oldestId },
        ...(since && { createdAt: { $gt: since } }),
      }),
    );
  }
  res.json({
    messages: await presentMessages(
      page.filter((item) => item.kind === "message").map((item) => item.row),
      req.user.id,
    ),
    calls: page.filter((item) => item.kind === "call").map((item) => item.row),
    nextCursor: hasMore && page[0] ? page[0].row.id : null,
    hasMore,
  });
});
chatRouter.post("/:id/read", async (req, res) => {
  const { membership } = await requireMember(req.user.id, req.params.id);
  const ids = z
    .array(objectId)
    .max(100)
    .parse(req.body.messages || []);
  const rows = await Message.find({
    _id: { $in: ids },
    conversation: req.params.id,
    sender: { $ne: req.user.id },
    hiddenBy: { $ne: req.user.id },
  });
  const latest = rows.reduce(
    (date, row) => (row.createdAt > date ? row.createdAt : date),
    membership.readAt || new Date(0),
  );
  await Promise.all([
    Member.updateOne(
      { _id: membership.id },
      { $max: { readAt: latest }, $set: { unread: false } },
    ),
    recordReceipts(req.user, rows, true),
    invalidateConversationCaches(Member, req.params.id),
  ]);
  res.json({ success: true });
});
chatRouter.post("/messages", async (req, res) =>
  res.status(201).json(await sendMessage(req.user, req.body)),
);
chatRouter.patch("/messages/:id", async (req, res) => {
  const message = await Message.findById(objectId.parse(req.params.id));
  if (!message || message.hiddenBy.some((id) => String(id) === req.user.id))
    fail(404, "Message unavailable");
  await requireMember(req.user.id, message.conversation);
  const data = z
    .object({
      action: z.enum(["edit", "delete", "hide", "react"]),
      text: z.string().trim().max(8000).optional(),
      emoji: z.string().max(16).optional(),
    })
    .parse(req.body);
  if (
    ["edit", "delete"].includes(data.action) &&
    String(message.sender) !== req.user.id
  )
    fail(403, "Only the sender can change this message");
  if (data.action === "hide") {
    await Message.updateOne(
      { _id: message.id },
      { $addToSet: { hiddenBy: req.user.id } },
    );
    emitUser(req.user.id, "message:hidden", {
      _id: message.id,
      conversation: String(message.conversation),
    });
    return res.json({ success: true });
  }
  if (message.deletedAt) fail(400, "Message deleted");
  let changes;
  if (data.action === "edit") {
    if (!data.text || !message.text) fail(400, "Text required");
    changes = { text: data.text, editedAt: new Date() };
  }
  if (data.action === "delete") {
    changes = { deletedAt: new Date(), text: "", reactions: [], media: null };
  }
  if (data.action === "react") {
    message.reactions = message.reactions.filter(
      (item) => String(item.user) !== req.user.id,
    );
    if (data.emoji)
      message.reactions.push({ user: req.user.id, emoji: data.emoji });
    changes = { reactions: message.reactions };
  }
  const updated = await Message.findOneAndUpdate(
    { _id: message.id, deletedAt: null, hiddenBy: { $ne: req.user.id } },
    { $set: changes },
    { returnDocument: "after" },
  );
  if (!updated) fail(409, "Message has changed");
  const row = await presentMessage(updated, req.user.id);
  delete row.receipts;
  await broadcastConversation(message.conversation, "message:update", row);
  invalidateConversationCaches(Member, message.conversation).catch(() => {});
  res.json(row);
});
