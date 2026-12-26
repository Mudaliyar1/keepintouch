import { Server } from "socket.io";
import mongoose from "mongoose";
import { z } from "zod";
import { env } from "../config.js";
import { allowedOrigin, authenticate, objectId } from "../security.js";
import { Member, User, Connection, Session } from "../models.js";
import { receipt, sendMessage, syncPendingDeliveries } from "../routes/chat.js";
import {
  callEvent,
  callStart,
  disconnectCalls,
  disconnectSessionCalls,
  notifyCallUnreachable,
  restoreIncomingCall,
} from "../routes/calls.js";
import {
  INSTANCE_ID,
  blocked,
  broadcastConversation,
  emitUser,
  isUserOnlineAnywhere,
  requireMember,
  sessionOnline,
  setRealtime,
} from "../services/social.js";

export function attachSockets(server) {
  const io = new Server(server, {
    cors: {
      origin: (origin, callback) => callback(null, allowedOrigin(origin)),
      credentials: true,
    },
    maxHttpBufferSize: 150000,
  });
  setRealtime(io);
  io.use(async (socket, next) => {
    try {
      socket.data.auth = await authenticate(socket.handshake.auth.token);
      if (
        socket.handshake.headers.origin &&
        !allowedOrigin(socket.handshake.headers.origin, socket.handshake)
      )
        throw new Error();
      next();
    } catch {
      next(new Error("Unauthorized"));
    }
  });
  io.on("connection", async (socket) => {
    const userId = socket.data.auth.user.id;
    const sessionId = socket.data.auth.session.id;
    await socket.join(`user:${userId}`);
    await socket.join(`session:${sessionId}`);
    if (env.NODE_ENV !== "test") {
      Session.updateOne(
        { _id: sessionId },
        { socketOnline: true, socketInstance: INSTANCE_ID, socketSeenAt: new Date() },
      ).catch(() => {});
    }
    const presence = async (online) => {
      const user = await User.findById(userId);
      if (!user || user.privacy.online === "nobody") return;
      const rows = await Connection.find({ users: userId, state: "accepted" });
      for (const row of rows) {
        const peer = row.users.find((id) => String(id) !== userId);
        if (await blocked(userId, peer)) continue;
        emitUser(peer, "presence", {
          user: userId,
          online,
          ...(user.privacy.lastSeen !== "nobody" && {
            lastSeen: user.lastSeen,
          }),
        });
      }
    };
    presence(true).catch(() => {});
    syncPendingDeliveries(socket.data.auth.user, socket).catch(() => {});
    let count = 0;
    let start = Date.now();
    const handler = (event, callback) =>
      socket.on(event, async (data, ack = () => {}) => {
        if (typeof ack !== "function") return;
        if (Date.now() - start > 10000) {
          count = 0;
          start = Date.now();
        }
        if (++count > 200) return ack({ error: "Too many events" });
        try {
          const { user } = await authenticate(socket.handshake.auth.token);
          ack({ data: await callback(user, data) });
        } catch (error) {
          ack({
            error: error.status ? error.message : "Invalid event",
            status: error.status || 400,
          });
          if (
            error.status === 401 ||
            (error.status === 403 && error.message === "Account restricted")
          )
            socket.disconnect(true);
        }
      });
    handler("message:send", sendMessage);
    handler("message:delivered", (user, data) => receipt(user, data.id));
    socket.on("auth:refresh", async (data, ack = () => {}) => {
      try {
        const nextToken = z.string().min(1).parse(data?.token);
        const auth = await authenticate(nextToken);
        if (auth.user.id !== userId) throw new Error();
        socket.handshake.auth.token = nextToken;
        socket.data.auth = auth;
        if (typeof ack === "function") ack({ data: { success: true } });
      } catch {
        if (typeof ack === "function")
          ack({ error: "Unauthorized", status: 401 });
      }
    });
    handler("typing", async (user, data) => {
      const input = z
        .object({ conversation: objectId, typing: z.boolean() })
        .parse(data);
      await requireMember(user.id, input.conversation, "send");
      await broadcastConversation(input.conversation, "typing", {
        ...input,
        user: user.id,
        name: user.name,
      });
    });
    handler("call:start", (user, data) => callStart(user, socket, data));
    for (const event of [
      "alerting",
      "media-state",
      "invite",
      "accept",
      "join",
      "reject",
      "end",
      "rejoin",
      "offer",
      "answer",
      "ice",
    ])
      handler(`call:${event}`, (user, data) =>
        callEvent(user, socket, event, data),
      );
    restoreIncomingCall(userId, socket).catch(() => {});
    const guard = setInterval(async () => {
      try {
        await authenticate(socket.handshake.auth.token);
        if (env.NODE_ENV !== "test" && mongoose.connection.readyState === 1) {
          Session.updateOne(
            { _id: sessionId },
            {
              socketOnline: true,
              socketInstance: INSTANCE_ID,
              socketSeenAt: new Date(),
            },
          ).catch(() => {});
        }
      } catch {
        socket.disconnect(true);
      }
    }, 15000);
    socket.on("disconnect", async () => {
      clearInterval(guard);
      if (mongoose.connection.readyState !== 1) return;
      try {
        if (env.NODE_ENV !== "test" && !sessionOnline(sessionId)) {
          await Session.updateOne(
            { _id: sessionId, socketInstance: INSTANCE_ID },
            { socketOnline: false },
          ).catch(() => {});
        }
        setTimeout(() => {
          if (mongoose.connection.readyState === 1 && !sessionOnline(sessionId))
            disconnectSessionCalls(userId, sessionId).catch(() => {});
        }, 25000).unref?.();
        if (await isUserOnlineAnywhere(userId)) return;
        setTimeout(() => {
          if (mongoose.connection.readyState === 1)
            notifyCallUnreachable(userId).catch(() => {});
        }, 750).unref?.();
        await User.updateOne({ _id: userId }, { lastSeen: new Date() }).catch(
          () => {},
        );
        await presence(false).catch(() => {});
        setTimeout(async () => {
          if (
            mongoose.connection.readyState === 1 &&
            !(await isUserOnlineAnywhere(userId))
          )
            disconnectCalls(userId, { ringingOnly: true }).catch(() => {});
        }, 12000).unref?.();
        setTimeout(async () => {
          if (
            mongoose.connection.readyState === 1 &&
            !(await isUserOnlineAnywhere(userId))
          )
            disconnectCalls(userId).catch(() => {});
        }, 30000).unref?.();
      } catch {}
    });
  });
  return io;
}
