import express from "express";
import crypto from "node:crypto";
import { z } from "zod";
import { Block, Call, Connection, Conversation, Member, Setting, User } from "../models.js";
import { env } from "../config.js";
import { fail, objectId, publicUser } from "../security.js";
import {
  allowed,
  blocked,
  broadcastConversation,
  emitOtherSessions,
  emitSession,
  emitUser,
  isSessionOnlineAnywhere,
  isUserOnlineAnywhere,
  notify,
  pushUser,
  requireMember,
  visibleUser,
} from "../services/social.js";
import {
  cacheWrap,
  callsCacheKey,
  invalidateUserCalls,
  invalidateUserConversations,
} from "../services/cache.js";

export const callRouter = express.Router();
const RING_MS = 40_000;
const RING_PUSH_MS = 7_000;
const MAX_CONFERENCE = 8;

const active = new Map();
const pendingSince = new Map();
const participants = new Map();
const timeouts = new Map();

function allParticipantIds(call) {
  return [
    ...new Set(
      [
        ...(call.participants || []).map(String),
        call.caller && String(call.caller),
        call.recipient && String(call.recipient),
      ].filter(Boolean),
    ),
  ];
}

function emitCall(call, event, data) {
  for (const id of allParticipantIds(call)) emitUser(id, event, data);
}

function clearUserRing(callId, userId) {
  const entry = participants.get(callId)?.ringTimers?.get(String(userId));
  if (!entry) return;
  clearTimeout(entry.timeout);
  clearInterval(entry.interval);
  participants.get(callId)?.ringTimers?.delete(String(userId));
}

function clearAllRings(callId) {
  const timers = participants.get(callId)?.ringTimers;
  if (!timers) return;
  for (const entry of timers.values()) {
    clearTimeout(entry.timeout);
    clearInterval(entry.interval);
  }
  timers.clear();
}

async function buildParticipantProfiles(ids) {
  if (!ids.length) return [];
  const users = await User.find({ _id: { $in: ids } })
    .select("name avatar")
    .lean();
  const byId = new Map(users.map((row) => [String(row._id), row]));
  return ids.map((id) => byId.get(String(id))).filter(Boolean);
}

function resolveCallState(call) {
  const callId = String(call._id || call.id);
  const localState = participants.get(callId);
  const members = new Map(
    (call.memberSessions || []).map((m) => [String(m.user), String(m.session)]),
  );
  if (localState) {
    for (const [uid, sid] of localState.members.entries()) {
      if (!members.has(uid)) members.set(uid, sid);
    }
  }
  const ringing = new Set([
    ...(call.ringing || []).map(String),
    ...(localState?.ringing || []),
  ]);
  const manualRings = new Set([
    ...(call.manualRings || []).map(String),
    ...(localState?.manualRings || []),
  ]);
  return {
    caller: call.callerSession || localState?.caller || null,
    recipient: call.recipientSession || localState?.recipient || null,
    members,
    ringing,
    manualRings,
    ringTimers: localState?.ringTimers || new Map(),
  };
}

async function decorateCall(call, extra = {}) {
  const obj = typeof call.toObject === "function" ? call.toObject() : { ...call };
  const ids = allParticipantIds(call);
  const state = resolveCallState(call);
  const ringing = [...state.ringing];
  const [participantProfiles, conv] = await Promise.all([
    buildParticipantProfiles(ids),
    call.group ? Conversation.findById(call.conversation).select("name").lean() : null,
  ]);
  return {
    ...obj,
    participants: ids,
    joined: (obj.joined || []).map(String),
    ringing,
    participantProfiles,
    ...(conv?.name ? { conversationName: conv.name } : {}),
    ...extra,
  };
}

async function scheduleUserRing(call, targetId, callerName, conversationId, { autoExpireInvite = false } = {}) {
  const key = String(targetId);
  const state = participants.get(call.id);
  if (!state) return;
  clearUserRing(call.id, key);
  const title = `Incoming ${call.type} call from ${callerName}`;
  const link = `/app/chats/${conversationId}`;
  const payload = {
    title,
    body: "Incoming call… Tap to answer",
    link,
    kind: "calls",
    callId: call.id,
    tag: `kit-call-${call.id}`,
  };
  await notify(key, "calls", title, link, "Tap to answer", {
    callId: call.id,
    tag: `kit-call-${call.id}`,
  }).catch(() => {});
  const targetUser = await User.findById(key).select("notifications status").lean();
  const allowPush = targetUser?.status === "active" && targetUser?.notifications?.calls !== false;
  const interval = allowPush
    ? setInterval(() => {
        const currentState = participants.get(call.id);
        if (!currentState || !currentState.ringing.has(key)) {
          clearUserRing(call.id, key);
          return;
        }
        pushUser(key, payload).catch(() => {});
      }, RING_PUSH_MS)
    : null;
  interval?.unref?.();
  const timeout = autoExpireInvite
    ? setTimeout(async () => {
        const currentState = participants.get(call.id);
        if (!currentState || !currentState.ringing.has(key)) return;
        await removeUserFromCall(call.id, key, "missed").catch(() => {});
      }, RING_MS)
    : null;
  timeout?.unref?.();
  state.ringTimers.set(key, { interval, timeout });
}

export async function getActiveGroupCalls(conversationIds) {
  const result = new Map();
  if (!conversationIds?.length) return result;
  const rows = await Call.find({
    conversation: { $in: conversationIds },
    group: true,
    status: { $in: ["ringing", "answered"] },
  });
  const now = Date.now();
  await Promise.all(
    rows.map(async (row) => {
      if (
        row.status === "ringing" &&
        now - row.createdAt.getTime() > RING_MS + 10_000
      ) {
        return;
      }
      const decorated = await decorateCall(row);
      result.set(String(row.conversation), decorated);
    }),
  );
  return result;
}

async function end(call, status) {
  const row = await Call.findOneAndUpdate(
    { _id: call.id, status: { $in: ["ringing", "answered"] } },
    { status, endedAt: new Date() },
    { returnDocument: "after" },
  );
  clearTimeout(timeouts.get(call.id));
  timeouts.delete(call.id);
  clearAllRings(call.id);
  const state = participants.get(call.id);
  const previouslyRinging = state ? [...state.ringing] : [];
  participants.delete(call.id);
  const cleanupRow = row || call;
  for (const id of allParticipantIds(cleanupRow))
    if (active.get(id) === call.id) active.delete(id);
  if (!row) return;
  emitCall(row, "call:end", row);
  emitCall(row, "call:history", row);
  const pids = allParticipantIds(row);
  invalidateUserCalls(pids).catch(() => {});
  invalidateUserConversations(pids).catch(() => {});
  if (row.group && row.conversation) {
    broadcastConversation(row.conversation, "conversation", row.conversation).catch(() => {});
  }
  if (status === "missed") {
    const missedIds = previouslyRinging.length
      ? previouslyRinging
      : row.recipient
        ? [String(row.recipient)]
        : [];
    await Promise.all(
      missedIds.map((id) =>
        notify(
          id,
          "calls",
          "Missed call",
          `/app/chats/${row.conversation}`,
          "",
          { callId: row.id, tag: `kit-call-${row.id}` },
        ).catch(() => {}),
      ),
    );
  }
}

async function removeUserFromCall(callId, userId, reason = "completed") {
  const key = String(userId);
  clearUserRing(callId, key);
  const state = participants.get(callId);
  if (state) {
    state.ringing.delete(key);
    state.manualRings?.delete(key);
    state.members.delete(key);
  }
  if (active.get(key) === callId) active.delete(key);

  const existing = await Call.findOne({
    _id: callId,
    status: { $in: ["ringing", "answered"] },
  });
  if (!existing) return;

  const updated = await Call.findByIdAndUpdate(
    callId,
    {
      $pull: {
        joined: key,
        ringing: key,
        manualRings: key,
        memberSessions: { user: key },
      },
    },
    { returnDocument: "after" },
  );
  if (!updated) return;

  const resolved = resolveCallState(updated);
  const remainingJoined = (updated.joined || []).map(String);
  const stillRinging = [...resolved.ringing].filter((pid) => pid !== key);
  const hasManualRing = stillRinging.some((pid) => resolved.manualRings.has(pid));
  const shouldKeepAlive =
    updated.group &&
    (remainingJoined.length >= 2 ||
      (remainingJoined.length >= 1 &&
        (updated.status === "ringing"
          ? stillRinging.length >= 1
          : hasManualRing)));

  if (!shouldKeepAlive) {
    const finalStatus =
      updated.status === "answered"
        ? "completed"
        : reason === "rejected"
          ? "rejected"
          : String(updated.caller) === key
            ? "cancelled"
            : "missed";
    await end(updated, finalStatus);
    return;
  }

  emitUser(key, "call:end", { ...updated.toObject(), status: reason });
  if (reason === "missed") {
    notify(key, "calls", "Missed call", `/app/chats/${updated.conversation}`, "", {
      callId: updated.id,
      tag: `kit-call-${updated.id}`,
    }).catch(() => {});
  }
  const payload = await decorateCall(updated, { id: updated.id, user: key });
  for (const activeUser of new Set([...remainingJoined, ...stillRinging])) {
    emitUser(activeUser, "call:participant-left", payload);
    emitUser(activeUser, "call:participants", payload);
  }
  if (updated.group && updated.conversation) {
    broadcastConversation(updated.conversation, "conversation", updated.conversation).catch(() => {});
  }
}

export async function findActiveIncomingCallForUser(userId) {
  const row = await Call.findOne({
    status: "ringing",
    ringing: userId,
    caller: { $ne: userId },
    createdAt: { $gt: new Date(Date.now() - RING_MS) },
  }).sort({ _id: -1 });
  if (!row) return null;
  const caller = await User.findById(row.caller).select("name avatar");
  return decorateCall(row, {
    ...(caller
      ? { peer: { _id: caller.id, name: caller.name, avatar: caller.avatar } }
      : {}),
  });
}

async function findUserActiveCall(userId) {
  const localId = active.get(userId);
  if (localId && localId !== "pending") {
    const row = await Call.findOne({
      _id: localId,
      status: { $in: ["ringing", "answered"] },
    });
    if (row) return row;
    active.delete(userId);
  }
  return Call.findOne({
    status: { $in: ["ringing", "answered"] },
    $or: [{ joined: userId }, { ringing: userId }],
  }).sort({ _id: -1 });
}

async function clearIfStale(userId, { requesterId = null, requesterSessionId = null } = {}) {
  const id = active.get(userId);
  if (id === "pending") {
    const startedAt = pendingSince.get(userId) || 0;
    if (Date.now() - startedAt > 5000) {
      active.delete(userId);
      pendingSince.delete(userId);
    }
    return;
  }
  const existing = id
    ? await Call.findById(id)
    : await Call.findOne({
        status: { $in: ["ringing", "answered"] },
        $or: [{ joined: userId }, { ringing: userId }],
      }).sort({ _id: -1 });
  if (!existing || !["ringing", "answered"].includes(existing.status)) {
    if (id) {
      clearTimeout(timeouts.get(id));
      timeouts.delete(id);
      clearAllRings(id);
      participants.delete(id);
    }
    active.delete(userId);
    pendingSince.delete(userId);
    return;
  }
  const state = resolveCallState(existing);
  if (existing.status === "ringing") {
    const callerDead =
      !(await isSessionOnlineAnywhere(state.caller)) &&
      Date.now() - existing.createdAt.getTime() > 3500;
    const sameCallerRestarting =
      requesterId &&
      (userId === requesterId || String(existing.caller) === requesterId);
    if (
      Date.now() - existing.createdAt.getTime() > RING_MS ||
      callerDead ||
      sameCallerRestarting
    ) {
      await end(
        existing,
        callerDead || String(existing.caller) === requesterId
          ? "cancelled"
          : "missed",
      );
    }
    return;
  }
  if (existing.status === "answered") {
    const checks = await Promise.all(
      allParticipantIds(existing).map(async (pid) => {
        const sid = state.members.get(pid);
        if (sid) return isSessionOnlineAnywhere(sid);
        return state.ringing.has(pid) && (await isUserOnlineAnywhere(pid));
      }),
    );
    if (!checks.some(Boolean)) {
      await end(existing, "completed");
      return;
    }
    const recordedSession = state.members.get(userId);
    const ownSessionStale =
      requesterId &&
      userId === requesterId &&
      Boolean(recordedSession) &&
      recordedSession !== requesterSessionId &&
      !(await isSessionOnlineAnywhere(recordedSession));
    if (ownSessionStale) {
      if (existing.group) {
        await removeUserFromCall(existing.id, userId, "completed");
      } else {
        await end(existing, "completed");
      }
      return;
    }
    if (!state.members.has(userId) && !state.ringing.has(userId)) {
      active.delete(userId);
    }
  }
}

callRouter.get("/ice", (req, res) => {
  const servers = env.STUN_URLS.split(",")
    .filter(Boolean)
    .map((urls) => ({ urls }));
  if (env.TURN_URLS) {
    const username = `${Math.floor(Date.now() / 1000) + 3600}:${req.user.id}`;
    servers.push({
      urls: env.TURN_URLS.split(",").filter(Boolean),
      username,
      credential: crypto
        .createHmac("sha1", env.TURN_SHARED_SECRET)
        .update(username)
        .digest("base64"),
    });
  }
  res.json(servers);
});

callRouter.get("/", async (req, res) => {
  const viewerId = req.user.id;
  const payload = await cacheWrap(callsCacheKey(viewerId), 20, async () => {
    const rows = await Call.find({
      $or: [
        { caller: viewerId },
        { recipient: viewerId },
        { participants: viewerId },
      ],
    })
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();
    if (!rows.length) return [];

    const allUserIds = new Set();
    const peerIds = new Set();
    const groupConvIds = new Set();
    const peerIdByCall = new Map();

    for (const row of rows) {
      const cid = String(row._id);
      for (const uid of allParticipantIds(row)) allUserIds.add(uid);
      if (row.group && row.conversation) groupConvIds.add(String(row.conversation));
      const peerId =
        String(row.caller) === viewerId
          ? row.recipient || row.participants?.find((id) => String(id) !== viewerId)
          : row.caller;
      if (peerId) {
        const pidStr = String(peerId);
        peerIds.add(pidStr);
        allUserIds.add(pidStr);
        peerIdByCall.set(cid, pidStr);
      }
    }

    const [usersLoaded, groupConvs, myBlocks, myConnections] = await Promise.all([
      allUserIds.size ? User.find({ _id: { $in: [...allUserIds] } }) : [],
      groupConvIds.size
        ? Conversation.find({ _id: { $in: [...groupConvIds] } }).select("name").lean()
        : [],
      Block.find({ $or: [{ owner: viewerId }, { target: viewerId }] }).lean(),
      Connection.find({ users: viewerId, state: "accepted" }).lean(),
    ]);

    const userById = new Map(usersLoaded.map((u) => [u.id, u]));
    const convNameById = new Map(groupConvs.map((c) => [String(c._id), c.name]));
    const blockedIds = new Set();
    for (const b of myBlocks) {
      if (String(b.owner) !== viewerId) blockedIds.add(String(b.owner));
      if (String(b.target) !== viewerId) blockedIds.add(String(b.target));
    }
    const connectedIds = new Set();
    for (const c of myConnections) {
      for (const uid of c.users || []) {
        if (String(uid) !== viewerId) connectedIds.add(String(uid));
      }
    }

    const peerById = new Map();
    const onlineSet = new Set();
    const onlineCandidates = [...peerIds].filter((pid) => {
      const target = userById.get(pid);
      if (!target || target.status !== "active" || !target.emailVerified || blockedIds.has(pid)) {
        return false;
      }
      const priv = target.privacy?.online || "connections";
      return priv === "everyone" || (priv === "connections" && connectedIds.has(pid)) || pid === viewerId;
    });
    await Promise.all(
      onlineCandidates.map(async (pid) => {
        if (await isUserOnlineAnywhere(pid)) onlineSet.add(pid);
      }),
    );

    for (const pid of peerIds) {
      const target = userById.get(pid);
      if (!target || target.status !== "active" || !target.emailVerified || blockedIds.has(pid)) {
        continue;
      }
      const isConn = connectedIds.has(pid) || pid === viewerId;
      const can = (key) =>
        target.privacy[key] === "everyone" ||
        (target.privacy[key] === "connections" && isConn) ||
        pid === viewerId;
      peerById.set(pid, {
        ...publicUser(target),
        ...(can("avatar") && { avatar: target.avatar }),
        ...(can("about") && { about: target.about }),
        ...(can("lastSeen") && { lastSeen: target.lastSeen }),
        ...(can("online")
          ? { availability: target.availability, online: onlineSet.has(pid) }
          : {}),
      });
    }

    return rows.map((row) => {
      const cid = String(row._id);
      const ids = allParticipantIds(row);
      const state = resolveCallState(row);
      const participantProfiles = ids
        .map((uid) => userById.get(uid))
        .filter(Boolean)
        .map((u) => ({ _id: u._id, name: u.name, avatar: u.avatar }));
      const convName = row.group && row.conversation ? convNameById.get(String(row.conversation)) : null;
      const pid = peerIdByCall.get(cid);
      return {
        ...row,
        participants: ids,
        joined: (row.joined || []).map(String),
        ringing: [...state.ringing],
        participantProfiles,
        ...(convName ? { conversationName: convName } : {}),
        direction: String(row.caller) === viewerId ? "outgoing" : "incoming",
        peer: pid ? peerById.get(pid) || null : null,
      };
    });
  });
  res.json(payload);
});

callRouter.get("/active", async (req, res) => {
  const incoming = await findActiveIncomingCallForUser(req.user.id);
  res.json(incoming);
});

callRouter.post("/:id/:action", async (req, res) => {
  const id = objectId.parse(req.params.id);
  const action = z.enum(["end", "reject"]).parse(req.params.action);
  const call = await Call.findOne({
    _id: id,
    $or: [
      { caller: req.user.id },
      { recipient: req.user.id },
      { participants: req.user.id },
    ],
    status: { $in: ["ringing", "answered"] },
  });
  if (call) {
    if (call.group) {
      await removeUserFromCall(
        call.id,
        req.user.id,
        action === "reject" ? "rejected" : "completed",
      );
    } else {
      const caller = String(call.caller) === req.user.id;
      const nextStatus =
        call.status === "answered"
          ? "completed"
          : caller
            ? "cancelled"
            : "rejected";
      if (action === "end" || call.status === "ringing")
        await end(call, nextStatus);
    }
  }
  res.json({ success: true });
});

export async function callStart(user, socket, input) {
  const data = z
    .object({ conversation: objectId, type: z.enum(["voice", "video"]) })
    .parse(input);
  if ((await Setting.findOne({ key: "calling" }))?.value === false)
    fail(503, "Calling is unavailable");
  const { conversation } = await requireMember(
    user.id,
    data.conversation,
    "send",
  );

  let invitees = [];
  let isGroup = conversation.type === "group";
  let directRecipient = null;

  const callerSession = socket.data.auth.session.id;

  if (!isGroup) {
    const other = await Member.findOne({
      conversation: conversation.id,
      user: { $ne: user.id },
    });
    directRecipient = String(other?.user);
    if (!(await allowed(user.id, directRecipient, "calls")))
      fail(403, "Calling unavailable");
    await Promise.all([
      clearIfStale(user.id, { requesterId: user.id, requesterSessionId: callerSession }),
      clearIfStale(directRecipient, { requesterId: user.id, requesterSessionId: callerSession }),
    ]);
    if (
      active.has(user.id) ||
      active.has(directRecipient) ||
      (await findUserActiveCall(user.id)) ||
      (await findUserActiveCall(directRecipient))
    )
      fail(409, "User is busy");
    invitees = [directRecipient];
  } else {
    const members = await Member.find({
      conversation: conversation.id,
      user: { $ne: user.id },
    }).select("user");
    const candidateIds = members.map((m) => String(m.user));
    await Promise.all([
      clearIfStale(user.id, { requesterId: user.id, requesterSessionId: callerSession }),
      ...candidateIds.map((pid) =>
        clearIfStale(pid, { requesterId: user.id, requesterSessionId: callerSession }),
      ),
    ]);
    const existingGroupCall = await Call.findOne({
      conversation: conversation.id,
      group: true,
      status: { $in: ["ringing", "answered"] },
    });
    if (existingGroupCall) {
      fail(409, "A group call is already in progress. Tap Join instead.");
    }
    if (active.has(user.id) || (await findUserActiveCall(user.id)))
      fail(409, "User is busy");
    for (const pid of candidateIds) {
      if (invitees.length >= MAX_CONFERENCE - 1) break;
      if (active.has(pid) || (await findUserActiveCall(pid))) continue;
      if (await blocked(user.id, pid)) continue;
      invitees.push(pid);
    }
    if (!invitees.length) fail(409, "No available group members to call");
  }

  const lockIds = [user.id, ...invitees];
  const lockNow = Date.now();
  for (const pid of lockIds) {
    active.set(pid, "pending");
    pendingSince.set(pid, lockNow);
  }

  let call;
  try {
    call = await Call.create({
      caller: user.id,
      ...(directRecipient ? { recipient: directRecipient } : {}),
      participants: lockIds,
      joined: [user.id],
      ringing: invitees,
      manualRings: [],
      callerSession,
      memberSessions: [{ user: user.id, session: callerSession }],
      group: isGroup,
      conversation: conversation.id,
      type: data.type,
    });
    await Member.updateMany(
      { conversation: conversation.id, deleted: true },
      { $set: { deleted: false } },
    ).catch(() => {});
  } catch (error) {
    for (const pid of lockIds) {
      active.delete(pid);
      pendingSince.delete(pid);
    }
    throw error;
  }

  for (const pid of lockIds) {
    active.set(pid, call.id);
    pendingSince.delete(pid);
  }
  participants.set(call.id, {
    caller: callerSession,
    recipient: null,
    members: new Map([[user.id, callerSession]]),
    ringing: new Set(invitees),
    manualRings: new Set(),
    ringTimers: new Map(),
  });

  const mainTimeout = setTimeout(() => end(call, "missed").catch(() => {}), RING_MS);
  mainTimeout?.unref?.();
  timeouts.set(call.id, mainTimeout);

  const row = await decorateCall(call, {
    peer: { _id: user.id, name: user.name, avatar: user.avatar },
  });
  for (const pid of invitees) {
    emitUser(pid, "call:incoming", row);
    scheduleUserRing(call, pid, user.name, conversation.id).catch(() => {});
  }
  emitCall(call, "call:history", row);
  if (isGroup) {
    broadcastConversation(conversation.id, "conversation", conversation.id).catch(() => {});
  }

  const reachChecks = await Promise.all(
    invitees.map((pid) => isUserOnlineAnywhere(pid)),
  );
  return {
    ...row,
    recipientReachable: reachChecks.some(Boolean),
  };
}

export async function callEvent(user, socket, event, input) {
  const data = z
    .object({
      id: objectId,
      target: objectId.optional(),
      user: objectId.optional(),
      camera: z.boolean().optional(),
      muted: z.boolean().optional(),
      screen: z.boolean().optional(),
      signal: z.unknown().optional(),
    })
    .parse(input);
  let call = await Call.findOne({
    _id: data.id,
    $or: [
      { caller: user.id },
      { recipient: user.id },
      { participants: user.id },
    ],
    status: { $in: ["ringing", "answered"] },
  });
  if (!call && (event === "join" || event === "accept")) {
    const groupCall = await Call.findOne({
      _id: data.id,
      group: true,
      status: { $in: ["ringing", "answered"] },
    });
    if (groupCall && (await Member.exists({ user: user.id, conversation: groupCall.conversation }))) {
      call = groupCall;
    }
  }
  if (!call) fail(404, "Call unavailable");
  const conv = await Conversation.findById(call.conversation).select("restricted");
  if (!conv || conv.restricted) fail(403, "Conversation unavailable");
  const isConvMember = await Member.exists({
    user: user.id,
    conversation: call.conversation,
  });
  if (isConvMember) {
    await requireMember(user.id, call.conversation, "send");
  } else if (
    !call.group ||
    !allParticipantIds(call).includes(user.id) ||
    (await blocked(call.caller, user.id))
  ) {
    fail(403, "Conversation unavailable");
  }
  const caller = String(call.caller) === user.id;
  const sessions = resolveCallState(call);
  const sessionId = socket.data.auth.session.id;
  const recordedSession = sessions.members.get(user.id);
  if (
    (caller && sessions.caller && sessions.caller !== sessionId) ||
    (!caller && recordedSession && recordedSession !== sessionId)
  )
    fail(403, "Call is active on another device");

  if (event === "alerting") {
    if (caller || call.status !== "ringing") fail(403, "Call unavailable");
    if (!call.group) {
      emitSession(sessions.caller, "call:availability", {
        id: call.id,
        reachable: true,
      });
    }
    return { success: true };
  }

  if (event === "media-state") {
    const payload = {
      id: call.id,
      from: user.id,
      ...(typeof data.camera === "boolean" ? { camera: data.camera } : {}),
      ...(typeof data.muted === "boolean" ? { muted: data.muted } : {}),
      ...(typeof data.screen === "boolean" ? { screen: data.screen } : {}),
    };
    for (const [memberId, memberSession] of sessions.members.entries()) {
      if (memberId !== user.id) emitSession(memberSession, "call:media-state", payload);
    }
    return { success: true };
  }

  if (event === "invite") {
    const targetId = data.target || data.user;
    if (!targetId) fail(400, "Select a contact to invite");
    if (!sessions.members.has(user.id)) fail(403, "Join the call first");
    if (!(await allowed(user.id, targetId, "calls")))
      fail(403, "Cannot invite this user");
    const currentlyJoined = (call.joined || []).map(String);
    if (currentlyJoined.includes(targetId) || sessions.ringing.has(targetId))
      fail(409, "User is already in this call");
    const activeCount = new Set([...currentlyJoined, ...sessions.ringing]).size;
    if (activeCount >= MAX_CONFERENCE)
      fail(400, `Conference calls support up to ${MAX_CONFERENCE} people`);
    await clearIfStale(targetId, { requesterId: user.id, requesterSessionId: sessionId });
    if (active.has(targetId) && active.get(targetId) !== call.id)
      fail(409, "User is busy");

    active.set(targetId, call.id);
    if (participants.has(call.id)) {
      const localState = participants.get(call.id);
      localState.ringing.add(targetId);
      localState.manualRings ||= new Set();
      localState.manualRings.add(targetId);
    }
    const currentParticipants = allParticipantIds(call);
    const updated = await Call.findByIdAndUpdate(
      call.id,
      {
        $set: { group: true },
        $addToSet: {
          participants: { $each: [...currentParticipants, targetId] },
          joined: { $each: currentlyJoined },
          ringing: targetId,
          manualRings: targetId,
        },
      },
      { returnDocument: "after" },
    );
    const decorated = await decorateCall(updated, {
      peer: { _id: user.id, name: user.name, avatar: user.avatar },
    });
    emitUser(targetId, "call:incoming", { ...decorated, status: "ringing" });
    scheduleUserRing(updated, targetId, user.name, updated.conversation, {
      autoExpireInvite: true,
    }).catch(() => {});
    for (const memberId of [...sessions.members.keys()]) {
      emitSession(
        sessions.members.get(memberId),
        "call:participants",
        decorated,
      );
    }
    if (updated.conversation) {
      broadcastConversation(updated.conversation, "conversation", updated.conversation).catch(() => {});
    }
    return decorated;
  }

  if (event === "accept" || event === "join") {
    const wasRinging = call.status === "ringing";
    if (!wasRinging && !call.group) {
      if (sessions.members.get(user.id) === sessionId) {
        return await decorateCall(call, { acceptedBy: user.id });
      }
      fail(403, "Call unavailable");
    }
    if (caller && wasRinging) fail(403, "Call unavailable");
    if (sessions.members.has(user.id) && !wasRinging) {
      if (sessions.members.get(user.id) === sessionId) {
        return await decorateCall(call, { acceptedBy: user.id });
      }
      fail(409, "Already in call");
    }
    if (event === "join") {
      if (active.has(user.id) && active.get(user.id) !== call.id) {
        await clearIfStale(user.id, { requesterId: user.id, requesterSessionId: sessionId });
      }
      if (active.has(user.id) && active.get(user.id) !== call.id) {
        fail(409, "User is busy");
      }
      active.set(user.id, call.id);
    }

    clearUserRing(call.id, user.id);
    if (participants.has(call.id)) {
      const localState = participants.get(call.id);
      localState.ringing.delete(user.id);
      localState.manualRings?.delete(user.id);
      if (!call.group) localState.recipient = sessionId;
      localState.members.set(user.id, sessionId);
    }

    await Call.updateOne(
      { _id: call.id },
      { $pull: { memberSessions: { user: user.id } } },
    );
    const accepted = await Call.findOneAndUpdate(
      { _id: call.id, status: { $in: ["ringing", "answered"] } },
      {
        ...(wasRinging ? { status: "answered", answeredAt: new Date() } : {}),
        ...(!call.group ? { recipientSession: sessionId } : {}),
        $pull: { ringing: user.id, manualRings: user.id },
        $addToSet: {
          joined: user.id,
          participants: user.id,
          memberSessions: { user: user.id, session: sessionId },
        },
      },
      { returnDocument: "after" },
    );
    if (!accepted) fail(409, "Call unavailable");

    if (!call.group) sessions.recipient = sessionId;
    sessions.members.set(user.id, sessionId);
    sessions.ringing.delete(user.id);
    sessions.manualRings?.delete(user.id);

    if (wasRinging) {
      clearTimeout(timeouts.get(call.id));
      timeouts.delete(call.id);
      const remainingRingMs = Math.max(
        2000,
        RING_MS - (Date.now() - call.createdAt.getTime()),
      );
      for (const pendingId of sessions.ringing) {
        const entry = sessions.ringTimers.get(pendingId);
        if (entry && !entry.timeout) {
          entry.timeout = setTimeout(async () => {
            const latest = await Call.findById(call.id).select("ringing status");
            if (latest && (latest.ringing || []).map(String).includes(pendingId)) {
              await removeUserFromCall(call.id, pendingId, "missed").catch(() => {});
            }
          }, remainingRingMs);
          entry.timeout.unref?.();
        }
      }
    }

    const callerUser = await User.findById(call.caller).select("name avatar");
    const joinerProfile = { _id: user.id, name: user.name, avatar: user.avatar };
    const decorated = await decorateCall(accepted, { acceptedBy: user.id });

    if (wasRinging) {
      emitSession(sessions.caller, "call:accepted", decorated);
    }
    emitSession(sessionId, "call:accepted", decorated);
    for (const [memberId, memberSession] of sessions.members.entries()) {
      if (memberId === user.id) continue;
      if (wasRinging && memberId === String(call.caller)) continue;
      emitSession(memberSession, "call:participant-joined", {
        ...decorated,
        user: user.id,
        peer: joinerProfile,
      });
    }
    for (const memberSession of sessions.members.values()) {
      emitSession(memberSession, "call:participants", decorated);
    }
    emitCall(accepted, "call:history", decorated);
    if (accepted.group && accepted.conversation) {
      broadcastConversation(accepted.conversation, "conversation", accepted.conversation).catch(() => {});
    }
    emitOtherSessions(user.id, sessionId, "call:other-device", {
      ...decorated,
      peer: callerUser
        ? { _id: callerUser.id, name: callerUser.name, avatar: callerUser.avatar }
        : undefined,
    });
    return decorated;
  }

  if (event === "rejoin") {
    if (call.status !== "answered") fail(403, "Call unavailable");
    if (data.target) {
      const targetSession = sessions.members.get(data.target);
      if (targetSession)
        emitSession(targetSession, "call:rejoin", { id: call.id, from: user.id });
    } else if (call.group) {
      for (const [mid, sid] of sessions.members.entries()) {
        if (mid !== user.id) emitSession(sid, "call:rejoin", { id: call.id, from: user.id });
      }
    } else if (!caller) {
      emitSession(sessions.caller, "call:rejoin", { id: call.id, from: user.id });
    }
    return { success: true };
  }

  if (event === "end" || event === "reject") {
    if (call.group) {
      await removeUserFromCall(
        call.id,
        user.id,
        event === "reject" ? "rejected" : "completed",
      );
    } else {
      await end(
        call,
        call.status === "answered"
          ? "completed"
          : caller
            ? "cancelled"
            : "rejected",
      );
    }
    return { success: true };
  }

  if (call.status !== "answered") fail(409, "Call has not been answered");

  const signal =
    event === "ice"
      ? z
          .object({
            candidate: z.string().max(4096),
            sdpMid: z.string().nullable().optional(),
            sdpMLineIndex: z.number().nullable().optional(),
            usernameFragment: z.string().nullable().optional(),
          })
          .parse(data.signal)
      : z
          .object({ type: z.literal(event), sdp: z.string().max(100000) })
          .parse(data.signal);

  const targetSession = data.target
    ? sessions.members.get(data.target)
    : !call.group
      ? caller
        ? sessions.recipient
        : sessions.caller
      : [...sessions.members.entries()].find(([mid]) => mid !== user.id)?.[1];
  if (!targetSession) fail(404, "Target participant unavailable");

  emitSession(targetSession, `call:${event}`, {
    id: call.id,
    from: user.id,
    ...(data.target ? { target: data.target } : {}),
    signal,
  });
  return { success: true };
}

export async function disconnectSessionCalls(user, sessionId) {
  const call = await findUserActiveCall(user);
  if (!call || !["ringing", "answered"].includes(call.status)) {
    active.delete(user);
    return;
  }
  const sessions = resolveCallState(call);
  const recordedSession = sessions.members.get(user);
  if (recordedSession !== sessionId && sessions.caller !== sessionId) return;
  if (await isSessionOnlineAnywhere(sessionId)) return;
  if (call.status === "ringing" && String(call.caller) !== user) return;
  if (call.group) {
    await removeUserFromCall(
      call.id,
      user,
      call.status === "answered" ? "completed" : "cancelled",
    );
  } else {
    await end(call, call.status === "answered" ? "completed" : "cancelled");
  }
}

export async function disconnectCalls(user, { ringingOnly = false } = {}) {
  const call = await findUserActiveCall(user);
  if (!call || !["ringing", "answered"].includes(call.status)) {
    active.delete(user);
    return;
  }
  if (call.status === "ringing" && String(call.caller) !== user) return;
  if (ringingOnly && call.status === "answered") return;
  if (call.group) {
    await removeUserFromCall(call.id, user, call.status === "answered" ? "completed" : "cancelled");
  } else {
    await end(call, call.status === "answered" ? "completed" : "cancelled");
  }
}

export async function restoreIncomingCall(user, socket) {
  if (!socket.connected) return;
  const call = await findUserActiveCall(user);
  if (!call || !socket.connected) return;
  active.set(user, call.id);
  const isCaller = String(call.caller) === user;
  const otherId = isCaller
    ? call.recipient || call.participants?.find((pid) => String(pid) !== user)
    : call.caller;
  const other = otherId
    ? await User.findById(otherId).select("name avatar")
    : null;
  const peer = other
    ? { _id: other.id, name: other.name, avatar: other.avatar }
    : undefined;
  const sessions = resolveCallState(call);
  const sessionId = socket.data.auth.session.id;
  const decorated = await decorateCall(call, { peer });

  if (call.status === "ringing" || sessions.ringing.has(user)) {
    if (!isCaller) {
      socket.emit("call:incoming", { ...decorated, status: "ringing" });
    } else if (sessions.caller === sessionId) {
      const reachChecks = await Promise.all(
        allParticipantIds(call)
          .filter((pid) => pid !== user)
          .map((pid) => isUserOnlineAnywhere(pid)),
      );
      socket.emit("call:restore", {
        ...decorated,
        direction: "outgoing",
        recipientReachable: reachChecks.some(Boolean),
      });
    }
    return;
  }

  const recorded = sessions.members.get(user);
  const activeOnThisDevice = isCaller
    ? sessions.caller === sessionId
    : !recorded || recorded === sessionId;
  if (activeOnThisDevice) {
    socket.emit("call:restore", {
      ...decorated,
      direction: isCaller ? "outgoing" : "incoming",
      activeOnThisDevice: true,
    });
  } else if (!isCaller) {
    socket.emit("call:other-device", decorated);
  }
}

export async function notifyCallUnreachable(user) {
  if (await isUserOnlineAnywhere(user)) return;
  const call = await findUserActiveCall(user);
  if (!call || call.status !== "ringing") return;
  const sessions = resolveCallState(call);
  if (!call.group && sessions.caller)
    emitSession(sessions.caller, "call:availability", {
      id: call.id,
      reachable: false,
    });
}
