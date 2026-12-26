import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { parsePhoneNumberFromString } from "libphonenumber-js/max";
import { env } from "./config.js";
import { Session, User } from "./models.js";

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export const fail = (status, message) => {
  throw new HttpError(status, message);
};
export const token = () => crypto.randomBytes(32).toString("base64url");
export const hash = (value, secret = env.JWT_REFRESH_SECRET) =>
  crypto.createHmac("sha256", secret).update(value).digest("hex");
export const same = (left, right) =>
  typeof left === "string" &&
  typeof right === "string" &&
  left.length === right.length &&
  crypto.timingSafeEqual(Buffer.from(left), Buffer.from(right));
export const objectId = z.string().regex(/^[a-f\d]{24}$/i);
export const email = z
  .string()
  .trim()
  .email()
  .max(254)
  .transform((value) => value.toLowerCase());
export const username = z
  .string()
  .trim()
  .min(3)
  .max(24)
  .regex(/^[a-zA-Z0-9_]+$/)
  .transform((value) => value.toLowerCase());
export const password = z
  .string()
  .min(8)
  .max(72)
  .regex(/[A-Z]/)
  .regex(/[a-z]/)
  .regex(/[0-9]/)
  .regex(/[^a-zA-Z0-9]/)
  .refine(
    (value) => Buffer.byteLength(value) <= 72,
    "Password must be at most 72 bytes",
  );
export const phone = z
  .string()
  .max(40)
  .transform((value, ctx) => {
    const parsed = parsePhoneNumberFromString(value);
    if (!parsed?.isValid()) {
      ctx.addIssue({
        code: "custom",
        message: "Enter a valid international phone number",
      });
      return z.NEVER;
    }
    return parsed.number;
  });
export const pickUser = (user) => ({
  _id: user.id,
  name: user.name,
  username: user.username,
  email: user.email,
  phone: user.phone,
  about: user.about,
  avatar: user.avatar,
  role: user.role,
  status: user.status,
  theme: user.theme,
  privacy: user.privacy,
  notifications: user.notifications,
  availability: user.availability,
  emailVerified: user.emailVerified,
  phoneVerified: user.phoneVerified,
});
export const publicUser = (user) => ({
  _id: user.id,
  name: user.name,
  username: user.username,
});
export const accessToken = (user, session) =>
  jwt.sign({ sid: session.id }, env.JWT_ACCESS_SECRET, {
    subject: user.id,
    expiresIn: session.pwa ? "12h" : "10m",
    algorithm: "HS256",
  });
export async function authenticate(value) {
  let payload;
  try {
    payload = jwt.verify(value, env.JWT_ACCESS_SECRET, {
      algorithms: ["HS256"],
    });
  } catch {
    fail(401, "Session expired");
  }
  const session = await Session.findOne({
    _id: payload.sid,
    user: payload.sub,
    revokedAt: null,
    expiresAt: { $gt: new Date() },
  });
  const user = session && (await User.findById(payload.sub));
  if (!user || !user.emailVerified) fail(401, "Session expired");
  if (user.status !== "active") fail(403, "Account restricted");
  return { user, session };
}
export async function auth(req, res, next) {
  Object.assign(
    req,
    await authenticate(req.get("authorization")?.replace(/^Bearer /, "")),
  );
  next();
}
export function admin(req, res, next) {
  if (req.user.role !== "admin") fail(403, "Access denied");
  next();
}
export function recent(req) {
  if (Date.now() - req.session.authenticatedAt.getTime() > 10 * 60_000)
    fail(403, "Reauthenticate to continue");
}
export const pair = (a, b) => [String(a), String(b)].sort().join(":");
export function allowedOrigin(origin, req) {
  if (!origin) return true;
  let parsed;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  for (const configured of [env.CLIENT_URL, env.SERVER_URL]) {
    try {
      if (configured && parsed.origin === new URL(configured).origin)
        return true;
    } catch {}
  }
  if (
    parsed.origin === "https://localhost" ||
    parsed.origin === "http://localhost" ||
    parsed.origin === "capacitor://localhost" ||
    parsed.origin === "ionic://localhost"
  ) {
    return true;
  }
  const host = req?.get?.("host") || req?.headers?.host;
  if (host && parsed.host === host) {
    if (env.NODE_ENV !== "production" || parsed.protocol === "https:")
      return true;
  }
  if (env.NODE_ENV === "development") {
    return (
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
    );
  }
  return false;
}
export function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);
  if (error instanceof z.ZodError)
    return res.status(400).json({
      error: error.issues
        .map((issue) => `${issue.path.join(".") || "Input"}: ${issue.message}`)
        .join("; "),
    });
  if (error.code === 11000)
    return res
      .status(409)
      .json({ error: "That information is already in use" });
  if (error.name === "CastError" || error.name === "ValidationError")
    return res.status(400).json({ error: "Invalid request" });
  if (error.code === "LIMIT_FILE_SIZE")
    return res.status(413).json({ error: "File too large" });
  res.status(error.status || 500).json({
    error: error.status
      ? error.message
      : "Something went wrong. Please try again.",
  });
}
