import jwt from "jsonwebtoken";
import { Server } from "socket.io";
import { allowedOrigins, config } from "./config/env.js";
import { getAuthCookieNames } from "./auth/cookies.js";
import { getJwtSecret } from "./auth/jwt-secret.js";
import { Session } from "./models/session.model.js";
import { User } from "./models/user.model.js";

let realtimeServer;

function readCookies(value = "") {
  return Object.fromEntries(
    value.split(";").map((part) => {
      const separator = part.indexOf("=");
      if (separator < 0) return ["", ""];
      return [
        part.slice(0, separator).trim(),
        decodeURIComponent(part.slice(separator + 1).trim()),
      ];
    }).filter(([name]) => name),
  );
}

export function attachRealtime(httpServer) {
  const io = new Server(httpServer, {
    cors: {
      origin: allowedOrigins,
      credentials: true,
    },
  });

  io.use(async (socket, next) => {
    const origin = socket.handshake.headers.origin;
    if (!origin || !allowedOrigins.includes(origin)) {
      next(new Error("Realtime origin is not allowed"));
      return;
    }
    try {
      const cookieName = getAuthCookieNames(origin).access;
      const token = readCookies(socket.handshake.headers.cookie)[cookieName];
      if (!token) throw new Error("Authentication required");
      const payload = jwt.verify(token, getJwtSecret(), {
        issuer: "homix-api",
        audience: "homix-app",
      });
      const [user, session] = await Promise.all([
        User.findById(payload.sub),
        Session.findOne({
          _id: payload.sid,
          user: payload.sub,
          revokedAt: null,
          expiresAt: { $gt: new Date() },
        }),
      ]);
      if (!user || !session || ["suspended", "rejected"].includes(user.status)) {
        throw new Error("Authentication required");
      }
      socket.data.userId = user._id.toString();
      socket.data.sessionId = session._id.toString();
      socket.data.expiresAt = Math.min(payload.exp * 1000, session.expiresAt.getTime());
      next();
    } catch {
      next(new Error("Authentication required"));
    }
  });

  io.on("connection", (socket) => {
    socket.join(`user:${socket.data.userId}`);
    socket.join(`session:${socket.data.sessionId}`);
    const expiresIn = Math.max(0, socket.data.expiresAt - Date.now());
    const expiryTimer = setTimeout(() => socket.disconnect(true), expiresIn);
    expiryTimer.unref?.();
    socket.once("disconnect", () => clearTimeout(expiryTimer));
  });

  realtimeServer = io;
  return io;
}

export function emitToUser(userId, event, payload) {
  realtimeServer?.to(`user:${userId}`).emit(event, payload);
}

export function disconnectSessionSockets(sessionId) {
  realtimeServer?.in(`session:${sessionId}`).disconnectSockets(true);
}

export function disconnectUserSockets(userId) {
  realtimeServer?.in(`user:${userId}`).disconnectSockets(true);
}
