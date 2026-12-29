import express from "express";
import bcrypt from "bcrypt";
import crypto from "node:crypto";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { env } from "../config.js";
import {
  Challenge,
  Session,
  Setting,
  User,
  PushSubscription,
} from "../models.js";
import { recordAudit } from "../services/audit.js";
import {
  accessToken,
  auth,
  email,
  fail,
  hash,
  password,
  phone,
  pickUser,
  same,
  token,
  username,
} from "../security.js";
import { sendEmail } from "../services/email.js";

export const authRouter = express.Router();
const limiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 30,
  standardHeaders: "draft-7",
  legacyHeaders: false,
});
const otpLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 15,
  standardHeaders: "draft-7",
  legacyHeaders: false,
});
const accountLoginLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  keyGenerator: (req) =>
    typeof req.body?.identifier === "string"
      ? hash(req.body.identifier.trim().toLowerCase())
      : "invalid-identifier",
});
const crossSite =
  env.NODE_ENV === "production" &&
  new URL(env.CLIENT_URL).origin !== new URL(env.SERVER_URL).origin;
const cookie = {
  httpOnly: true,
  secure: env.NODE_ENV === "production",
  sameSite: crossSite ? "none" : "strict",
  path: "/api/auth",
};
const otp = z.string().regex(/^\d{6}$/);
const registration = z
  .object({
    name: z.string().trim().min(2).max(80),
    username,
    email,
    phone,
    password,
    confirmPassword: z.string(),
    terms: z.literal(true),
  })
  .refine(
    (value) => value.password === value.confirmPassword,
    "Passwords must match",
  );

export async function issueChallenge(user, purpose, address = user.email) {
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
  const now = new Date();
  const filter = {
    user: user.id,
    purpose,
    $or: [
      { sentAt: { $lte: new Date(Date.now() - 60_000) } },
      { sentAt: { $exists: false } },
    ],
  };
  let challenge;
  try {
    challenge = await Challenge.findOneAndUpdate(
      filter,
      {
        $set: {
          address,
          digest: hash(`${user.id}:${purpose}:${code}`, env.OTP_HASH_SECRET),
          attempts: 0,
          sentAt: now,
          expiresAt: new Date(Date.now() + 300_000),
        },
      },
      { upsert: true, returnDocument: "after" },
    );
  } catch (error) {
    if (error.code === 11000)
      fail(429, "Wait 60 seconds before requesting another code");
    throw error;
  }
  try {
    await sendEmail(
      address,
      "Your verification code",
      `Your code is ${code}. It expires in 5 minutes.`,
      purpose,
    );
  } catch (error) {
    await Challenge.deleteOne({ _id: challenge.id, sentAt: now });
    throw error;
  }
}

export async function consumeChallenge(user, purpose, code) {
  const record = await Challenge.findOneAndUpdate(
    {
      user: user.id,
      purpose,
      expiresAt: { $gt: new Date() },
      attempts: { $lt: 5 },
    },
    { $inc: { attempts: 1 } },
    { returnDocument: "after" },
  );
  if (
    !record ||
    !same(
      record.digest,
      hash(`${user.id}:${purpose}:${code}`, env.OTP_HASH_SECRET),
    )
  )
    fail(400, "Invalid or expired verification code");
  const consumed = await Challenge.findOneAndDelete({
    _id: record.id,
    digest: record.digest,
    sentAt: record.sentAt,
  });
  if (!consumed) fail(400, "Invalid or expired verification code");
  return consumed;
}

function refreshToken(sessionId) {
  const nonce = token();
  return `${nonce}.${hash(`${sessionId}:${nonce}`)}`;
}

async function newSession(user, req, res, remember = false, pwa = false, apk = false) {
  const isApk = Boolean(apk);
  const persistent = Boolean(pwa || isApk);
  const effectiveRemember = persistent || remember;
  const duration = persistent ? 3650 * 86400000 : (remember ? 30 : 1) * 86400000;
  const cookieMaxAge = persistent ? 400 * 86400000 : remember ? duration : undefined;
  const rawAgent = (req.get("user-agent") || "Unknown device").slice(0, 200);
  const deviceLabel = isApk
    ? /Android/i.test(rawAgent)
      ? "Keep in Touch Android App (Primary)"
      : `Keep in Touch Android App · ${rawAgent}`.slice(0, 250)
    : rawAgent;
  if (isApk) {
    await Session.updateMany(
      { user: user.id, revokedAt: null },
      { $set: { primary: false } },
    );
  }
  const session = new Session({
    user: user.id,
    remember: effectiveRemember,
    pwa: persistent,
    apk: isApk,
    primary: isApk,
    device: deviceLabel,
    authenticatedAt: new Date(),
    expiresAt: new Date(Date.now() + duration),
  });
  const refresh = refreshToken(session.id);
  session.digest = hash(refresh);
  await session.save();
  res.cookie("kit_refresh", `${session.id}.${refresh}`, {
    ...cookie,
    ...(cookieMaxAge ? { maxAge: cookieMaxAge } : {}),
  });
  return {
    user: pickUser(user),
    accessToken: accessToken(user, session),
    ...(persistent ? { refreshToken: `${session.id}.${refresh}` } : {}),
  };
}

authRouter.post("/register", limiter, async (req, res) => {
  if ((await Setting.findOne({ key: "registration" }))?.value === false)
    fail(503, "Registration is currently closed");
  const { confirmPassword, terms, ...data } = registration.parse(req.body);
  if (
    await User.exists({
      $or: [
        { email: data.email },
        { username: data.username },
        { phone: data.phone },
      ],
    })
  )
    fail(409, "Account details are already registered");
  const user = await User.create({
    ...data,
    password: await bcrypt.hash(data.password, 12),
    termsAcceptedAt: new Date(),
  });
  await issueChallenge(user, "registration");
  await recordAudit({
    req,
    actor: user.id,
    category: "auth",
    action: "user registered",
    target: user.id,
    reason: `email: ${user.email}, username: @${user.username}`,
  });
  res.status(201).json({ message: "Check your email for a verification code" });
});
authRouter.post("/verify", otpLimiter, async (req, res) => {
  const data = z
    .object({
      email,
      code: otp,
      pwa: z.boolean().default(false),
      apk: z.boolean().default(false),
    })
    .parse(req.body);
  const user = await User.findOne({
    email: data.email,
    emailVerified: false,
    status: "active",
  });
  if (!user) fail(400, "Invalid or expired verification code");
  await consumeChallenge(user, "registration", data.code);
  user.emailVerified = true;
  await user.save();
  await recordAudit({
    req,
    actor: user.id,
    category: "auth",
    action: "account verified",
    target: user.id,
    reason: `email verified (${user.email})`,
  });
  res.json(await newSession(user, req, res, data.pwa || data.apk, data.pwa || data.apk, data.apk));
});
authRouter.post("/resend", otpLimiter, async (req, res) => {
  const data = z
    .object({
      email,
      purpose: z.enum(["registration", "reset"]).default("registration"),
    })
    .parse(req.body);
  const user = await User.findOne({
    email: data.email,
    emailVerified: data.purpose === "reset",
    status: "active",
  });
  if (user) await issueChallenge(user, data.purpose);
  res.json({ message: "If eligible, a verification code has been sent" });
});
const dummyHash = await bcrypt.hash("Invalid-account-password-000!", 12);
authRouter.post("/login", limiter, accountLoginLimiter, async (req, res) => {
  const data = z
    .object({
      identifier: z.string().trim().min(1).max(254),
      password: z.string().max(72),
      remember: z.boolean().default(false),
      pwa: z.boolean().default(false),
      apk: z.boolean().default(false),
    })
    .parse(req.body);
  const identifier = data.identifier.toLowerCase();
  const user = await User.findOne({
    $or: [{ email: identifier }, { username: identifier }],
  }).select("+password");
  const valid = await bcrypt.compare(
    data.password,
    user?.password || dummyHash,
  );
  if (!user || !valid) fail(401, "Invalid login details");
  if (user.status !== "active") fail(403, "Account restricted");
  if (!user.emailVerified) fail(403, "Verify your email before signing in");
  const platform = data.apk ? "apk" : data.pwa ? "pwa" : "website";
  await recordAudit({
    req,
    actor: user.id,
    category: "auth",
    action: user.role === "admin" ? "admin login" : "user login",
    target: user.id,
    reason: `signed in via ${platform}`,
  });
  res.json(await newSession(user, req, res, data.remember, data.pwa, data.apk));
});
const refreshLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 120,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Too many refresh attempts, try again shortly" },
});

const PWA_ROTATION_GRACE_MS = 5 * 60_000;

authRouter.post("/refresh", refreshLimiter, async (req, res) => {
  const rawToken =
    (typeof req.body?.refreshToken === "string" && req.body.refreshToken) ||
    req.cookies.kit_refresh ||
    "";
  const [sid, nonce, signature] = rawToken.split(".");
  if (
    !sid ||
    !nonce ||
    !signature ||
    !/^[a-f0-9]{24}$/.test(sid) ||
    !same(signature, hash(`${sid}:${nonce}`))
  )
    fail(401, "Session expired");
  const refresh = `${nonce}.${signature}`;
  const digest = hash(refresh);
  const session = await Session.findOne({
    _id: sid,
    revokedAt: null,
    expiresAt: { $gt: new Date() },
  });
  if (!session) fail(401, "Session expired");
  const matchesCurrent = same(session.digest, digest);
  const matchesGrace =
    !matchesCurrent &&
    Boolean(session.pwa) &&
    Boolean(session.prevDigest) &&
    Boolean(session.rotatedAt) &&
    Date.now() - session.rotatedAt.getTime() < PWA_ROTATION_GRACE_MS &&
    same(session.prevDigest, digest);
  if (!matchesCurrent && !matchesGrace) {
    await Session.updateOne({ _id: sid }, { revokedAt: new Date() });
    await PushSubscription.deleteMany({ session: sid });
    fail(401, "Session expired");
  }
  const user = await User.findById(session.user);
  if (!user || user.status !== "active" || !user.emailVerified)
    fail(401, "Session expired");
  const next = refreshToken(sid);
  const isApk = Boolean(session.apk || req.body?.apk);
  const isPwa = Boolean(session.pwa || req.body?.pwa || isApk);
  const nextExpires = isPwa
    ? new Date(Date.now() + 3650 * 86400000)
    : session.expiresAt;
  const expectedDigest = matchesCurrent ? digest : session.digest;
  const rotated = await Session.findOneAndUpdate(
    { _id: sid, digest: expectedDigest, revokedAt: null },
    {
      digest: hash(next),
      ...(isPwa
        ? {
            prevDigest: expectedDigest,
            rotatedAt: new Date(),
            pwa: true,
            remember: true,
            ...(isApk ? { apk: true, primary: true } : {}),
            expiresAt: nextExpires,
          }
        : {}),
    },
    { returnDocument: "after" },
  );
  if (!rotated) fail(401, "Session expired");
  const cookieMaxAge = isPwa
    ? 400 * 86400000
    : rotated.remember
      ? Math.max(0, rotated.expiresAt.getTime() - Date.now())
      : undefined;
  res.cookie("kit_refresh", `${sid}.${next}`, {
    ...cookie,
    ...(cookieMaxAge ? { maxAge: cookieMaxAge } : {}),
  });
  res.json({
    user: pickUser(user),
    accessToken: accessToken(user, rotated),
    ...(isPwa ? { refreshToken: `${sid}.${next}` } : {}),
  });
});
authRouter.post("/forgot", otpLimiter, async (req, res) => {
  const address = email.parse(req.body.email);
  const user = await User.findOne({
    email: address,
    emailVerified: true,
    status: "active",
  });
  if (user) {
    try {
      await issueChallenge(user, "reset");
    } catch (error) {
      if (![429, 503].includes(error.status)) throw error;
    }
  }
  res.json({ message: "If eligible, a recovery code has been sent" });
});
authRouter.post("/reset", otpLimiter, async (req, res) => {
  const data = z.object({ email, code: otp, password }).parse(req.body);
  const user = await User.findOne({
    email: data.email,
    emailVerified: true,
    status: "active",
  });
  if (!user) fail(400, "Invalid or expired verification code");
  await consumeChallenge(user, "reset", data.code);
  await User.updateOne(
    { _id: user.id },
    { password: await bcrypt.hash(data.password, 12) },
  );
  await Session.updateMany(
    { user: user.id, revokedAt: null },
    { revokedAt: new Date() },
  );
  await PushSubscription.deleteMany({ user: user.id });
  await sendEmail(
    user.email,
    "Password changed",
    "Your Keep in Touch password was updated and existing sessions have been revoked.",
    "security",
  ).catch(() => {});
  await recordAudit({
    req,
    actor: user.id,
    category: "account",
    action: "password reset",
    target: user.id,
    reason: "password updated via recovery code",
  });
  res.json({ message: "Password updated. Sign in again." });
});
authRouter.post("/logout", auth, async (req, res) => {
  await Session.updateOne({ _id: req.session.id }, { revokedAt: new Date() });
  await PushSubscription.deleteMany({ session: req.session.id });
  await recordAudit({
    req,
    actor: req.user.id,
    category: "auth",
    action: req.user.role === "admin" ? "admin logout" : "user logout",
    target: req.user.id,
    reason: `signed out (session ${req.session.id})`,
  });
  res.clearCookie("kit_refresh", cookie).json({ success: true });
});
authRouter.post("/logout-all", auth, async (req, res) => {
  const filter = req.session.primary
    ? { user: req.user.id, revokedAt: null }
    : { user: req.user.id, revokedAt: null, primary: { $ne: true } };
  const targetIds = await Session.find(filter).distinct("_id");
  await Session.updateMany(filter, { revokedAt: new Date() });
  await PushSubscription.deleteMany(
    req.session.primary
      ? { user: req.user.id }
      : { user: req.user.id, session: { $in: targetIds } },
  );
  await recordAudit({
    req,
    actor: req.user.id,
    category: "auth",
    action: "logout all sessions",
    target: req.user.id,
    reason: `revoked ${targetIds.length} active session(s)`,
  });
  res.clearCookie("kit_refresh", cookie).json({ success: true });
});
authRouter.post("/reauthenticate", auth, limiter, async (req, res) => {
  const value = z.string().max(72).parse(req.body.password);
  const user = await User.findById(req.user.id).select("+password");
  if (!(await bcrypt.compare(value, user.password)))
    fail(401, "Invalid password");
  await Session.updateOne(
    { _id: req.session.id },
    { authenticatedAt: new Date() },
  );
  res.json({ success: true });
});
