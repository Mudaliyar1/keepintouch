import express from "express";
import bcrypt from "bcrypt";
import { z } from "zod";
import {
  Block,
  Challenge,
  Connection,
  Invitation,
  Member,
  Message,
  Notification,
  PushSubscription,
  Report,
  Session,
  Setting,
  User,
} from "../models.js";
import {
  email,
  fail,
  hash,
  objectId,
  pair,
  password,
  phone,
  pickUser,
  recent,
  token,
  username,
} from "../security.js";
import {
  allowed,
  blocked,
  canDirectMessage,
  connected,
  directConversation,
  emitSession,
  emitUser,
  notify,
  registerUserStream,
  requireMember,
  sharedGroup,
  visibleUser,
} from "../services/social.js";
import { findActiveIncomingCallForUser } from "./calls.js";
import {
  markConversationDeliveredForUser,
  syncPendingDeliveriesForUser,
} from "./chat.js";
import { consumeChallenge, issueChallenge } from "./auth.js";
import { recordAudit } from "../services/audit.js";
import { env } from "../config.js";

export const userRouter = express.Router();
const visibility = z.enum(["everyone", "connections", "nobody"]);
const profile = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  username: username.optional(),
  about: z.string().max(300).optional(),
  phone: phone.optional(),
  theme: z.enum(["system", "light", "dark"]).optional(),
  availability: z.enum(["available", "away", "busy"]).optional(),
  privacy: z
    .object({
      avatar: visibility,
      about: visibility,
      online: visibility,
      lastSeen: visibility,
      requests: visibility,
      calls: visibility,
      groups: visibility,
      groupMessages: z.enum(["everyone", "connections"]),
      receipts: z.boolean(),
    })
    .partial()
    .optional(),
  notifications: z
    .object({
      personal: z.boolean(),
      group: z.boolean(),
      calls: z.boolean(),
      requests: z.boolean(),
      previews: z.boolean(),
      sounds: z.boolean(),
      ringtone: z.enum(["classic", "chime", "pulse", "silent"]),
      ringtoneVolume: z.number().int().min(0).max(100),
      callTones: z.boolean(),
    })
    .partial()
    .optional(),
});
userRouter.get("/me", (req, res) => res.json(pickUser(req.user)));
userRouter.patch("/me", async (req, res) => {
  const { privacy, notifications, ...data } = profile.parse(req.body);
  const prevUsername = req.user.username;
  const prevPhone = req.user.phone;
  const prevName = req.user.name;
  const prevAbout = req.user.about;
  if (data.phone) {
    recent(req);
    req.user.phoneVerified = false;
  }
  Object.assign(req.user, data);
  if (privacy) Object.assign(req.user.privacy, privacy);
  if (notifications) Object.assign(req.user.notifications, notifications);
  await req.user.save();
  if (data.username && data.username !== prevUsername) {
    await recordAudit({
      req,
      category: "account",
      action: "username changed",
      target: req.user.id,
      reason: `@${prevUsername} -> @${req.user.username}`,
    });
  }
  if (data.phone && data.phone !== prevPhone) {
    await recordAudit({
      req,
      category: "account",
      action: "phone changed",
      target: req.user.id,
      reason: `${prevPhone} -> ${req.user.phone}`,
    });
  }
  if (
    (data.name && data.name !== prevName) ||
    (data.about !== undefined && data.about !== prevAbout)
  ) {
    await recordAudit({
      req,
      category: "account",
      action: "profile updated",
      target: req.user.id,
      reason: `updated ${[
        data.name && data.name !== prevName ? "name" : "",
        data.about !== undefined && data.about !== prevAbout ? "about" : "",
      ]
        .filter(Boolean)
        .join(", ")}`,
    });
  }
  if (privacy || notifications) {
    await recordAudit({
      req,
      category: "account",
      action: "preferences updated",
      target: req.user.id,
      reason: [
        privacy ? "privacy" : "",
        notifications ? "notifications" : "",
      ]
        .filter(Boolean)
        .join(", "),
    });
  }
  emitUser(req.user.id, "profile", pickUser(req.user));
  res.json(pickUser(req.user));
});
userRouter.post("/email", async (req, res) => {
  recent(req);
  const address = email.parse(req.body.email);
  if (await User.exists({ email: address })) fail(409, "Email unavailable");
  await issueChallenge(req.user, "email-change", address);
  res.json({ success: true });
});
userRouter.post("/email/verify", async (req, res) => {
  recent(req);
  const code = z
    .string()
    .regex(/^\d{6}$/)
    .parse(req.body.code);
  const challenge = await consumeChallenge(req.user, "email-change", code);
  const prevEmail = req.user.email;
  req.user.email = challenge.address;
  await req.user.save();
  await recordAudit({
    req,
    category: "account",
    action: "email changed",
    target: req.user.id,
    reason: `${prevEmail} -> ${req.user.email}`,
  });
  res.json(pickUser(req.user));
});
userRouter.post("/password", async (req, res) => {
  recent(req);
  const value = password.parse(req.body.password);
  await User.updateOne(
    { _id: req.user.id },
    { password: await bcrypt.hash(value, 12) },
  );
  await Session.updateMany(
    { user: req.user.id, _id: { $ne: req.session.id } },
    { revokedAt: new Date() },
  );
  await PushSubscription.deleteMany({
    user: req.user.id,
    session: { $ne: req.session.id },
  });
  await recordAudit({
    req,
    category: "account",
    action: "password changed",
    target: req.user.id,
    reason: "password updated and other sessions revoked",
  });
  res.json({ success: true });
});
userRouter.get("/sessions", async (req, res) =>
  res.json(
    await Session.find({
      user: req.user.id,
      revokedAt: null,
      expiresAt: { $gt: new Date() },
    })
      .select("device pwa apk primary createdAt updatedAt expiresAt")
      .lean()
      .then((rows) =>
        rows.map((row) => ({
          ...row,
          current: String(row._id) === req.session.id,
        })),
      ),
  ),
);
userRouter.delete("/sessions/:id", async (req, res) => {
  const id = objectId.parse(req.params.id);
  const targetSession = await Session.findOne({ _id: id, user: req.user.id });
  if (targetSession?.primary && !req.session.primary) {
    fail(403, "Primary Android app session cannot be logged out from another device");
  }
  await Session.updateOne(
    { _id: id, user: req.user.id },
    { revokedAt: new Date() },
  );
  await PushSubscription.deleteMany({ session: id, user: req.user.id });
  emitSession(id, "session:revoked");
  await recordAudit({
    req,
    category: "auth",
    action: "session revoked",
    target: id,
    reason: `revoked device session (${targetSession?.device || "device"})`,
  });
  res.json({ success: true });
});
export async function deleteAccount(user) {
  await User.updateOne(
    { _id: user.id },
    {
      name: "Deleted account",
      username: `deleted_${user.id}`,
      email: `${user.id}@deleted.invalid`,
      phone: `deleted_${user.id}`,
      about: "",
      avatar: null,
      password: await bcrypt.hash(token(), 12),
      status: "deleted",
    },
  );
  await Promise.all([
    Session.updateMany({ user: user.id }, { revokedAt: new Date() }),
    PushSubscription.deleteMany({ user: user.id }),
    Challenge.deleteMany({ user: user.id }),
    Invitation.deleteMany({ owner: user.id }),
    Connection.deleteMany({ users: user.id }),
    Block.deleteMany({ $or: [{ owner: user.id }, { target: user.id }] }),
    Notification.deleteMany({ user: user.id }),
  ]);
}
userRouter.delete("/me", async (req, res) => {
  recent(req);
  z.literal("DELETE").parse(req.body.confirmation);
  const prevUsername = req.user.username;
  const prevEmail = req.user.email;
  await deleteAccount(req.user);
  await recordAudit({
    req,
    category: "account",
    action: "account deleted",
    target: req.user.id,
    reason: `self-deleted (@${prevUsername}, ${prevEmail})`,
  });
  res.json({ success: true });
});
userRouter.get("/search", async (req, res) => {
  const q = z
    .string()
    .trim()
    .min(2)
    .max(24)
    .regex(/^[a-zA-Z0-9_]+$/)
    .parse(req.query.q)
    .toLowerCase();
  const rows = await User.find({
    username: { $regex: `^${q}` },
    _id: { $ne: req.user.id },
    emailVerified: true,
    status: "active",
  }).limit(30);
  res.json(
    (
      await Promise.all(rows.map((user) => visibleUser(req.user.id, user)))
    ).filter(Boolean),
  );
});
userRouter.get("/profile/:username", async (req, res) => {
  const user = await User.findOne({
    username: username.parse(req.params.username),
  });
  const visible = await visibleUser(req.user.id, user);
  if (!visible) fail(404, "Profile not found");
  res.json(visible);
});
userRouter.get("/card/:id", async (req, res) => {
  const targetId = objectId.parse(req.params.id);
  const target = await User.findById(targetId);
  const inGroup = await sharedGroup(req.user.id, targetId);
  const visible = await visibleUser(req.user.id, target, {
    inSharedGroup: inGroup,
  });
  if (!visible) fail(404, "Profile not found");
  if (targetId === req.user.id) {
    return res.json({
      user: visible,
      self: true,
      canMessage: false,
      canCall: false,
      canRequest: false,
      sharedGroup: false,
      connection: null,
    });
  }
  const [connRow, canMessage, canCall, canRequest] = await Promise.all([
    Connection.findOne({ pair: pair(req.user.id, targetId) }).lean(),
    canDirectMessage(req.user.id, targetId),
    allowed(req.user.id, targetId, "calls"),
    allowed(req.user.id, targetId, "requests"),
  ]);
  res.json({
    user: visible,
    self: false,
    sharedGroup: inGroup,
    canMessage,
    canCall,
    canRequest,
    groupMessagesPolicy: target.privacy?.groupMessages || "everyone",
    connection: connRow
      ? {
          _id: String(connRow._id),
          state: connRow.state,
          incoming: String(connRow.requester) !== req.user.id,
        }
      : null,
  });
});
userRouter.get("/connections", async (req, res) => {
  const rows = await Connection.find({ users: req.user.id })
    .sort({ updatedAt: -1 })
    .limit(300);
  res.json(
    (
      await Promise.all(
        rows.map(async (row) => ({
          _id: row.id,
          state: row.state,
          incoming: String(row.requester) !== req.user.id,
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
          user: await visibleUser(
            req.user.id,
            await User.findById(
              row.users.find((id) => String(id) !== req.user.id),
            ),
          ),
        })),
      )
    ).filter((row) => row.user),
  );
});
userRouter.post("/connections", async (req, res) => {
  const target = objectId.parse(req.body.user);
  if (!(await allowed(req.user.id, target, "requests")))
    fail(403, "Connection request unavailable");
  const key = pair(req.user.id, target);
  const result = await Connection.updateOne(
    { pair: key },
    {
      $setOnInsert: {
        pair: key,
        users: [req.user.id, target],
        requester: req.user.id,
        state: "pending",
      },
    },
    { upsert: true },
  );
  if (result.upsertedCount)
    await notify(
      target,
      "requests",
      `${req.user.name} sent a connection request`,
      "/app/connections",
    );
  res.json({ success: true });
});
userRouter.patch("/connections/:id", async (req, res) => {
  const row = await Connection.findOne({
    _id: objectId.parse(req.params.id),
    users: req.user.id,
    state: "pending",
  });
  if (!row || String(row.requester) === req.user.id)
    fail(403, "Request unavailable");
  const action = z.enum(["accept", "reject"]).parse(req.body.action);
  if (action === "reject") {
    await row.deleteOne();
    emitUser(row.requester, "connection", { id: row.id, action: "reject" });
  } else {
    if (await blocked(req.user.id, row.requester))
      fail(403, "Request unavailable");
    await Connection.updateOne(
      { _id: row.id, state: "pending" },
      { state: "accepted" },
    );
    await directConversation(req.user.id, row.requester);
    await notify(
      row.requester,
      "requests",
      `${req.user.name} accepted your request`,
      "/app/connections",
    );
    emitUser(row.requester, "connection", { id: row.id, action: "accept" });
  }
  emitUser(req.user.id, "connection", { id: row.id, action });
  res.json({ success: true });
});
userRouter.delete("/connections/:id", async (req, res) => {
  const existing = await Connection.findOne({
    _id: objectId.parse(req.params.id),
    users: req.user.id,
  });
  if (existing) {
    await existing.deleteOne();
    const other = existing.users.find((id) => String(id) !== req.user.id);
    if (other) emitUser(other, "connection", { id: existing.id, action: "delete" });
    emitUser(req.user.id, "connection", { id: existing.id, action: "delete" });
  }
  res.json({ success: true });
});
userRouter.get("/blocks", async (req, res) =>
  res.json(
    await Block.find({ owner: req.user.id }).populate(
      "target",
      "name username",
    ),
  ),
);
userRouter.post("/blocks", async (req, res) => {
  const target = objectId.parse(req.body.user);
  if (target === req.user.id || !(await User.exists({ _id: target })))
    fail(400, "Invalid user");
  const key = pair(req.user.id, target);
  const existing = await Connection.findOne({ pair: key });
  await Block.updateOne(
    { owner: req.user.id, target },
    {
      $setOnInsert: {
        owner: req.user.id,
        target,
        hadConnection: existing?.state === "accepted",
      },
    },
    { upsert: true },
  );
  await Connection.deleteOne({ pair: key });
  emitUser(req.user.id, "conversation", null);
  emitUser(target, "conversation", null);
  res.json({ success: true });
});
userRouter.delete("/blocks/:id", async (req, res) => {
  const target = objectId.parse(req.params.id);
  const removed = await Block.findOneAndDelete({
    owner: req.user.id,
    target,
  });
  if (removed?.hadConnection && !(await blocked(req.user.id, target))) {
    const key = pair(req.user.id, target);
    await Connection.updateOne(
      { pair: key },
      {
        $setOnInsert: {
          pair: key,
          users: [req.user.id, target],
          requester: req.user.id,
          state: "accepted",
        },
      },
      { upsert: true },
    );
  }
  emitUser(req.user.id, "conversation", null);
  emitUser(target, "conversation", null);
  res.json({ success: true });
});
function isLocalOrigin(raw = "") {
  try {
    const { hostname } = new URL(raw);
    return (
      hostname === "localhost" ||
      hostname === "127.0.0.1" ||
      hostname === "::1" ||
      hostname === "[::1]"
    );
  } catch {
    return true;
  }
}

function resolveInvitationOrigin(req) {
  const reqOrigin = req.get("origin") || "";
  if (reqOrigin && !isLocalOrigin(reqOrigin)) {
    return reqOrigin.replace(/\/+$/, "");
  }
  const forwardedHost = (req.get("x-forwarded-host") || req.get("host") || "")
    .split(",")[0]
    .trim();
  if (forwardedHost) {
    const proto = (req.get("x-forwarded-proto") || req.protocol || "https")
      .split(",")[0]
      .trim();
    const hostUrl = `${proto}://${forwardedHost}`;
    if (!isLocalOrigin(hostUrl)) return hostUrl.replace(/\/+$/, "");
  }
  return String(env.CLIENT_URL || "").replace(/\/+$/, "");
}

userRouter.post("/invitations", async (req, res) => {
  if ((await Setting.findOne({ key: "invitation" }))?.value === false)
    fail(503, "Invitations are currently unavailable");
  const conversation = objectId.optional().parse(req.body.conversation);
  if (conversation) await requireMember(req.user.id, conversation, "invite");
  const value = token();
  await Invitation.create({
    owner: req.user.id,
    conversation,
    digest: hash(value),
    expiresAt: new Date(Date.now() + 7 * 86400000),
  });
  res.json({ url: `${resolveInvitationOrigin(req)}/invite/${value}` });
});
userRouter.delete("/invitations", async (req, res) => {
  await Invitation.deleteMany({ owner: req.user.id });
  res.json({ success: true });
});
userRouter.get("/invitations/:token", async (req, res) => {
  const invitation = await Invitation.findOne({
    digest: hash(req.params.token),
    expiresAt: { $gt: new Date() },
  }).populate("owner", "name username");
  if (!invitation) fail(404, "Invitation expired");
  res.json({
    owner: invitation.owner,
    group: Boolean(invitation.conversation),
  });
});
userRouter.post("/invitations/:token", async (req, res) => {
  if ((await Setting.findOne({ key: "invitation" }))?.value === false)
    fail(503, "Invitations are currently unavailable");
  const invitation = await Invitation.findOne({
    digest: hash(req.params.token),
    expiresAt: { $gt: new Date() },
  });
  if (
    !invitation ||
    String(invitation.owner) === req.user.id ||
    (await blocked(req.user.id, invitation.owner))
  )
    fail(400, "Invitation unavailable");
  if (invitation.conversation) {
    await requireMember(invitation.owner, invitation.conversation, "invite");
    await Member.updateOne(
      { conversation: invitation.conversation, user: req.user.id },
      {
        $setOnInsert: {
          conversation: invitation.conversation,
          user: req.user.id,
        },
      },
      { upsert: true },
    );
  } else {
    await Connection.findOneAndUpdate(
      { pair: pair(invitation.owner, req.user.id) },
      {
        $set: { state: "accepted" },
        $setOnInsert: {
          users: [invitation.owner, req.user.id],
          requester: invitation.owner,
        },
      },
      { upsert: true },
    );
    await directConversation(req.user.id, invitation.owner);
  }
  await notify(
    invitation.owner,
    "requests",
    `${req.user.name} accepted your invitation`,
    "/app/connections",
  );
  res.json({ success: true });
});
userRouter.post("/reports", async (req, res) => {
  if ((await Setting.findOne({ key: "reporting" }))?.value === false)
    fail(503, "Reporting is currently unavailable");
  const data = z
    .object({
      target: objectId.optional(),
      conversation: objectId.optional(),
      message: objectId.optional(),
      reason: z.enum([
        "Spam",
        "Harassment",
        "Inappropriate content",
        "Impersonation",
        "Suspicious account",
        "Other",
      ]),
      detail: z.string().max(2000).default(""),
    })
    .parse(req.body);
  if (!data.target && !data.conversation) fail(400, "Report target required");
  if (data.conversation) await requireMember(req.user.id, data.conversation);
  let evidence;
  if (data.message) {
    const message = await Message.findOne({
      _id: data.message,
      conversation: data.conversation,
      deletedAt: null,
      hiddenBy: { $ne: req.user.id },
    });
    if (!message) fail(404, "Message unavailable");
    data.target = String(message.sender);
    evidence = message.text || "Attachment shared in this message";
  }
  await Report.create({ ...data, evidence, reporter: req.user.id });
  res.status(201).json({ success: true });
});
userRouter.get("/stream", async (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();
  res.write(": connected\n\n");
  const unregister = registerUserStream(req.user.id, req.session.id, res);
  let closed = false;
  let ping;
  const cleanup = () => {
    if (closed) return;
    closed = true;
    clearInterval(ping);
    unregister();
  };
  ping = setInterval(() => {
    try {
      if (closed || res.writableEnded || res.destroyed) {
        cleanup();
        return;
      }
      const ok = res.write(": ping\n\n");
      if (ok === false) {
        res.once("error", cleanup);
      }
    } catch {
      cleanup();
    }
  }, 25_000);
  ping.unref?.();
  try {
    if (!closed && !req.destroyed && !res.writableEnded) {
      await syncPendingDeliveriesForUser(req.user);
    }
    const activeIncoming = await findActiveIncomingCallForUser(req.user.id);
    if (!closed && activeIncoming && !res.writableEnded) {
      res.write(
        `event: call:incoming\ndata: ${JSON.stringify(activeIncoming)}\n\n`,
      );
    }
  } catch {}
  req.on("close", cleanup);
  res.on("error", cleanup);
});

userRouter.post("/delivered", async (req, res) => {
  const data = z
    .object({
      conversationId: objectId.optional(),
      messageId: objectId.optional(),
    })
    .parse(req.body || {});
  await markConversationDeliveredForUser(req.user, data);
  res.json({ success: true });
});

userRouter.get("/notifications", async (req, res) =>
  res.json(
    await Notification.find({ user: req.user.id })
      .sort({ createdAt: -1 })
      .limit(100),
  ),
);
userRouter.post("/notifications/read", async (req, res) => {
  await Notification.updateMany(
    { user: req.user.id, readAt: null },
    { readAt: new Date() },
  );
  res.json({ success: true });
});
userRouter.get("/push-key", (req, res) =>
  res.json({ key: env.VAPID_PUBLIC_KEY.trim() }),
);
userRouter.post("/push", async (req, res) => {
  const subscription = z
    .object({
      endpoint: z
        .string()
        .url()
        .refine((value) =>
          /^https:\/\/(fcm\.googleapis\.com|(?:updates\.)?push\.services\.mozilla\.com|[^/]+\.notify\.windows\.com|(?:[^/]+\.)?push\.apple\.com)\//.test(
            value,
          ),
        ),
      keys: z.object({
        p256dh: z.string().max(200),
        auth: z.string().max(100),
      }),
    })
    .parse(req.body);
  await PushSubscription.updateOne(
    { endpoint: subscription.endpoint },
    { ...subscription, user: req.user.id, session: req.session.id },
    { upsert: true },
  );
  res.json({ success: true });
});
userRouter.delete("/push", async (req, res) => {
  const endpoint = z.string().url().optional().parse(req.body?.endpoint);
  await PushSubscription.deleteMany({
    user: req.user.id,
    ...(endpoint ? { endpoint } : { session: req.session.id }),
  });
  res.json({ success: true });
});
