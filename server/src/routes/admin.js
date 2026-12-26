import express from "express";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import multer from "multer";
import { v2 as cloudinary } from "cloudinary";
import { fileTypeFromBuffer } from "file-type";
import { z } from "zod";
import mongoose from "mongoose";
import { env } from "../config.js";
import {
  Article,
  Audit,
  Block,
  Call,
  Challenge,
  Connection,
  Conversation,
  EmailLog,
  Incident,
  Inquiry,
  Invitation,
  Media,
  Member,
  Message,
  Notification,
  Policy,
  Report,
  Session,
  PushSubscription,
  Setting,
  User,
  UploadLog,
} from "../models.js";
import { fail, objectId, token, username } from "../security.js";
import { deleteAccount } from "./users.js";
import { sendEmail } from "../services/email.js";
import { cleanupMedia } from "./media.js";
import { emitUser, realtimeReady } from "../services/social.js";

export const adminRouter = express.Router();
export const publicRouter = express.Router();
const text = z.string().trim().min(1).max(10000);
const audit = (req, action, target, reason = "") =>
  Audit.create({ actor: req.user.id, action, target: String(target), reason });
const safeUser =
  "name username email phone emailVerified phoneVerified status role lastSeen createdAt updatedAt";
const publicSettings = [
  "brand",
  "home",
  "features",
  "about",
  "footer",
  "faq",
  "announcement",
  "maintenance",
  "metadata",
  "registration",
];
const publicImage = z
  .string()
  .trim()
  .refine(
    (value) =>
      value === "" ||
      value === "/mark.svg" ||
      /^https:\/\/res\.cloudinary\.com\//.test(value) ||
      /^https:\/\//.test(value),
    "Enter a valid HTTPS image URL",
  );
const brandUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 1 },
});
const contentSchemas = {
  brand: z.object({
    name: z.string().min(1).max(80),
    tagline: z.string().max(180),
    support: z.string().email().or(z.literal("")),
    logo: publicImage.optional(),
    favicon: publicImage.optional(),
  }),
  home: z.object({
    headline: z.string().max(150),
    description: z.string().max(500),
    callToAction: z.string().max(200).optional(),
  }),
  features: z.object({
    title: z.string().max(120),
    description: z.string().max(500),
  }),
  about: z.object({
    description: z.string().max(1000),
    mission: z.string().max(1000),
    vision: z.string().max(1000),
    future: z.string().max(1000).optional(),
  }),
  footer: z.string().max(500),
  faq: z
    .array(
      z.object({ question: z.string().max(250), answer: z.string().max(1500) }),
    )
    .max(30),
  announcement: z.string().max(500),
  metadata: z.object({
    description: z.string().max(300),
    title: z.string().max(100).optional(),
  }),
};
publicRouter.get("/settings", async (req, res) =>
  res.json(
    Object.fromEntries(
      (await Setting.find({ key: { $in: publicSettings } })).map((row) => [
        row.key,
        row.value,
      ]),
    ),
  ),
);
publicRouter.get("/status", async (req, res) =>
  res.json({
    application: "operational",
    database:
      mongoose.connection.readyState === 1 ? "operational" : "unavailable",
    messaging:
      realtimeReady() && mongoose.connection.readyState === 1
        ? "operational"
        : "unavailable",
    signaling: realtimeReady() ? "operational" : "unavailable",
    media: "not independently monitored",
    email: "not independently monitored",
    incidents: await Incident.find().sort({ createdAt: -1 }).limit(30),
  }),
);
publicRouter.get("/articles", async (req, res) =>
  res.json(
    await Article.find({ published: true })
      .sort({ order: 1, createdAt: -1 })
      .limit(200),
  ),
);
publicRouter.get("/profile/:username", async (req, res) => {
  const user = await User.findOne({
    username: username.parse(req.params.username),
    emailVerified: true,
    status: "active",
  });
  if (!user) fail(404, "Profile unavailable");
  res.json({
    _id: user.id,
    username: user.username,
    name: user.name,
    ...(user.privacy.about === "everyone" && { about: user.about }),
  });
});
publicRouter.get("/policy/:slug", async (req, res) =>
  res.json(
    await Policy.findOne({
      slug: z
        .enum(["privacy", "terms", "guidelines", "cookies"])
        .parse(req.params.slug),
    }).sort({ version: -1 }),
  ),
);
const DEFAULT_APK_URL =
  "https://github.com/Mudaliyar1/keepintouch/releases/latest/download/KeepInTouch.apk";
const GITHUB_LATEST_RELEASE_URL =
  "https://api.github.com/repos/Mudaliyar1/keepintouch/releases/latest";
let apkMetaCache = { at: 0, data: null };

async function getApkReleaseMeta() {
  if (Date.now() - apkMetaCache.at < 60_000 && apkMetaCache.data) {
    return apkMetaCache.data;
  }
  const configured = (await Setting.findOne({ key: "apkUrl" }))?.value;
  const sourceUrl =
    typeof configured === "string" && configured.startsWith("https://")
      ? configured
      : DEFAULT_APK_URL;
  let versionCode = 0;
  let versionName = "";
  let updatedAt = null;
  let size = 0;
  let releaseReady = false;
  let resolvedUrl = sourceUrl;

  if (sourceUrl === DEFAULT_APK_URL) {
    const relRes = await fetch(GITHUB_LATEST_RELEASE_URL, {
      headers: { Accept: "application/vnd.github+json" },
    }).catch(() => null);
    if (relRes?.ok) {
      const rel = await relRes.json().catch(() => null);
      const asset = rel?.assets?.find(
        (a) => a?.name?.toLowerCase() === "keepintouch.apk",
      );
      if (asset?.browser_download_url) {
        releaseReady = true;
        resolvedUrl = asset.browser_download_url;
        updatedAt = asset.updated_at || rel.published_at || null;
        size = Number(asset.size || 0);
        const bodyMatch = String(rel?.body || "").match(
          /VersionCode:\s*(\d+)/i,
        );
        const verMatch = String(rel?.body || "").match(
          /VersionName:\s*([0-9A-Za-z._-]+)/i,
        );
        if (bodyMatch) versionCode = Number(bodyMatch[1]);
        if (verMatch) versionName = verMatch[1];
      }
    }
  }
  if (!releaseReady) {
    const upstream = await fetch(sourceUrl, {
      method: "HEAD",
      redirect: "follow",
    }).catch(() => null);
    releaseReady = Boolean(upstream && upstream.ok);
    if (upstream?.url) resolvedUrl = upstream.url;
  }
  const data = {
    ready: releaseReady,
    versionCode,
    versionName,
    updatedAt,
    size,
    downloadUrl: resolvedUrl,
  };
  apkMetaCache = { at: Date.now(), data };
  return data;
}

publicRouter.get("/apk", async (req, res) => {
  const meta = await getApkReleaseMeta();
  if (req.query.check === "1" || req.query.meta === "1") {
    return res.json(meta);
  }
  if (!meta.ready) {
    return res.status(404).json({
      error: "Android APK release is not published yet. Try again shortly.",
    });
  }
  res.redirect(302, meta.downloadUrl);
});

const CLIENT_DIST_DIR = fileURLToPath(
  new URL("../../../client/dist", import.meta.url),
);
let clientManifestCache = { at: 0, version: "", files: [] };

function collectDistFiles(baseDir, currentDir = baseDir, acc = []) {
  for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
    const full = path.join(currentDir, entry.name);
    const rel = path.relative(baseDir, full).replace(/\\/g, "/");
    if (entry.isDirectory()) {
      collectDistFiles(baseDir, full, acc);
    } else if (
      entry.isFile() &&
      !rel.endsWith(".map") &&
      !/^(sw\.js|sw\.mjs|workbox-.*\.js)$/.test(rel)
    ) {
      const stat = fs.statSync(full);
      acc.push({ path: rel, size: stat.size, mtimeMs: Math.trunc(stat.mtimeMs) });
    }
  }
  return acc;
}

publicRouter.get("/client-manifest", (_req, res) => {
  if (
    env.NODE_ENV === "test" ||
    !fs.existsSync(path.join(CLIENT_DIST_DIR, "index.html"))
  ) {
    return res.json({ available: false, version: "", files: [] });
  }
  if (Date.now() - clientManifestCache.at < 15_000 && clientManifestCache.version) {
    return res.json({
      available: true,
      version: clientManifestCache.version,
      files: clientManifestCache.files,
    });
  }
  try {
    const entries = collectDistFiles(CLIENT_DIST_DIR).sort((a, b) =>
      a.path.localeCompare(b.path),
    );
    const hashInput = entries
      .map((f) => `${f.path}:${f.size}:${f.mtimeMs}`)
      .join("\n");
    const version = crypto
      .createHash("sha256")
      .update(hashInput)
      .digest("hex")
      .slice(0, 16);
    const files = entries.map(({ path: p, size }) => ({ path: p, size }));
    clientManifestCache = { at: Date.now(), version, files };
    return res.json({ available: true, version, files });
  } catch {
    return res.json({ available: false, version: "", files: [] });
  }
});
publicRouter.post("/contact", async (req, res) => {
  const data = z
    .object({
      name: z.string().trim().min(2).max(80),
      email: z.string().email().max(254),
      subject: z.string().trim().min(3).max(150),
      category: z.enum([
        "General inquiry",
        "Technical support",
        "Account issue",
        "Privacy and security",
        "Bug report",
        "Feature suggestion",
        "Other",
      ]),
      message: z.string().trim().min(10).max(5000),
      website: z.literal("").optional(),
    })
    .parse(req.body);
  const row = await Inquiry.create(data);
  let confirmationSent = true;
  try {
    await sendEmail(
      row.email,
      "We received your inquiry",
      `Thank you for contacting Keep in Touch. Your reference is ${row.id}.`,
      "contact",
    );
  } catch {
    confirmationSent = false;
  }
  res.status(201).json({ reference: row.id, confirmationSent });
});
adminRouter.get("/overview", async (req, res) => {
  const today = new Date(Date.now() - 7 * 86400000);
  const counts = {
    users: User.countDocuments(),
    verified: User.countDocuments({ emailVerified: true }),
    pendingVerification: User.countDocuments({ emailVerified: false }),
    active: User.countDocuments({
      status: "active",
      lastSeen: { $gte: today },
    }),
    suspended: User.countDocuments({ status: "suspended" }),
    banned: User.countDocuments({ status: "banned" }),
    conversations: Conversation.countDocuments(),
    groups: Conversation.countDocuments({ type: "group" }),
    messages: Message.countDocuments(),
    voice: Call.countDocuments({ type: "voice" }),
    video: Call.countDocuments({ type: "video" }),
    reports: Report.countDocuments(),
    pendingReports: Report.countDocuments({ status: "pending" }),
    files: Media.countDocuments(),
    failedUploads: UploadLog.countDocuments({ outcome: "failed" }),
  };
  const entries = await Promise.all(
    Object.entries(counts).map(async ([key, value]) => [key, await value]),
  );
  const daily = (model, field = "createdAt") =>
    model.aggregate([
      { $match: { [field]: { $gte: today } } },
      {
        $group: {
          _id: { $dateToString: { format: "%Y-%m-%d", date: `$${field}` } },
          count: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    ]);
  const [registrations, activity, messages, calls, storage] = await Promise.all(
    [
      daily(User),
      daily(User, "lastSeen"),
      daily(Message),
      daily(Call),
      Media.aggregate([
        {
          $group: {
            _id: "$resourceType",
            bytes: { $sum: "$bytes" },
            count: { $sum: 1 },
          },
        },
      ]),
    ],
  );
  res.json({
    ...Object.fromEntries(entries),
    bytes: storage.reduce((sum, row) => sum + row.bytes, 0),
    registrations,
    activity,
    messageActivity: messages,
    callActivity: calls,
    storage,
  });
});
adminRouter.get("/users", async (req, res) => {
  const q = z.string().max(100).optional().parse(req.query.q);
  const status = z
    .enum(["active", "suspended", "banned", "deleted"])
    .optional()
    .parse(req.query.status);
  const verified = z
    .enum(["true", "false"])
    .optional()
    .parse(req.query.verified);
  const filter = {
    ...(status && { status }),
    ...(verified && { emailVerified: verified === "true" }),
  };
  if (q) {
    const pattern = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    filter.$or = ["name", "email", "username"].map((key) => ({
      [key]: { $regex: pattern, $options: "i" },
    }));
  }
  res.json(
    await User.find(filter).select(safeUser).sort({ createdAt: -1 }).limit(200),
  );
});
adminRouter.get("/users/:id", async (req, res) => {
  const user = await User.findById(objectId.parse(req.params.id)).select(
    safeUser,
  );
  if (!user) fail(404, "User unavailable");
  res.json({
    user,
    messages: await Message.countDocuments({ sender: user.id }),
    calls: await Call.countDocuments({
      $or: [{ caller: user.id }, { recipient: user.id }],
    }),
  });
});
adminRouter.patch("/users/:id", async (req, res) => {
  const data = z
    .object({
      action: z.enum(["suspended", "banned", "active", "revoke", "delete"]),
      reason: z.string().trim().min(3).max(500),
    })
    .parse(req.body);
  const user = await User.findById(objectId.parse(req.params.id));
  if (!user || user.role === "admin") fail(403, "Account cannot be modified");
  if (data.action === "delete") await deleteAccount(user);
  else if (data.action !== "revoke") {
    user.status = data.action;
    await user.save();
  }
  if (data.action !== "active") {
    await Session.updateMany({ user: user.id }, { revokedAt: new Date() });
    await PushSubscription.deleteMany({ user: user.id });
    emitUser(user.id, "session:revoked", {});
  }
  await audit(req, data.action, user.id, data.reason);
  if (["suspended", "banned", "active"].includes(data.action))
    await sendEmail(
      user.email,
      "Account status updated",
      `Your Keep in Touch account status is ${data.action}. Reason: ${data.reason}`,
      "account-restriction",
    ).catch(() => {});
  res.json({ success: true });
});
adminRouter.delete("/users/:id", async (req, res) => {
  const user = await User.findById(objectId.parse(req.params.id));
  if (!user || user.role === "admin") fail(403, "Account cannot be deleted");
  const reason = z
    .string()
    .trim()
    .min(1)
    .max(500)
    .default("Removed by administrator")
    .parse(req.body?.reason || "Removed by administrator");
  const userId = user.id;
  await Promise.all([
    Session.updateMany({ user: userId }, { revokedAt: new Date() }),
    PushSubscription.deleteMany({ user: userId }),
    Challenge.deleteMany({ user: userId }),
    Invitation.deleteMany({ owner: userId }),
    Connection.deleteMany({ users: userId }),
    Block.deleteMany({ $or: [{ owner: userId }, { target: userId }] }),
    Notification.deleteMany({ user: userId }),
    Member.deleteMany({ user: userId }),
    User.deleteOne({ _id: userId }),
  ]);
  emitUser(userId, "session:revoked", {});
  await audit(req, "permanent delete", userId, reason);
  res.json({ success: true });
});
const collections = {
  groups: Conversation,
  reports: Report,
  media: Media,
  emails: EmailLog,
  audit: Audit,
  inquiries: Inquiry,
  articles: Article,
  policies: Policy,
  incidents: Incident,
  settings: Setting,
};
adminRouter.get("/list/:collection", async (req, res) => {
  const key = z.enum(Object.keys(collections)).parse(req.params.collection);
  const filter = key === "groups" ? { type: "group" } : {};
  const rows = await collections[key]
    .find(filter)
    .sort({ createdAt: -1 })
    .limit(200);
  if (key === "groups")
    return res.json(
      await Promise.all(
        rows.map(async (row) => ({
          ...row.toObject(),
          members: await Member.countDocuments({ conversation: row.id }),
          reports: await Report.countDocuments({ conversation: row.id }),
        })),
      ),
    );
  res.json(rows);
});
adminRouter.patch("/reports/:id", async (req, res) => {
  const data = z
    .object({
      status: z.enum(["pending", "reviewed", "resolved", "dismissed"]),
      note: z.string().max(1000).default(""),
      warning: z.string().max(1000).optional(),
    })
    .parse(req.body);
  const { warning, ...changes } = data;
  const report = await Report.findByIdAndUpdate(
    objectId.parse(req.params.id),
    changes,
    { returnDocument: "after" },
  );
  if (!report) fail(404, "Report unavailable");
  if (warning?.trim() && report.target) {
    const notice = await Notification.create({
      user: report.target,
      kind: "announcement",
      title: "Account warning",
      body: warning,
      link: "/app/chats",
    });
    emitUser(report.target, "notification", notice);
    await audit(req, "account warning", report.target, warning);
  }
  await audit(req, "report resolution", req.params.id, data.note);
  res.json({ success: true });
});
adminRouter.patch("/groups/:id", async (req, res) => {
  const data = z
    .object({
      restricted: z.boolean(),
      reason: z.string().trim().min(3).max(500),
    })
    .parse(req.body);
  await Conversation.updateOne(
    { _id: objectId.parse(req.params.id), type: "group" },
    { restricted: data.restricted },
  );
  await audit(req, "group restriction", req.params.id, data.reason);
  res.json({ success: true });
});
adminRouter.post("/media/cleanup", async (req, res) => {
  await cleanupMedia();
  await audit(req, "orphan media cleanup", "media");
  res.json({ success: true });
});
adminRouter.patch("/inquiries/:id", async (req, res) => {
  const data = z
    .object({
      status: z.enum(["pending", "in progress", "resolved", "archived"]),
      reply: z.string().max(5000).optional(),
    })
    .parse(req.body);
  const inquiry = await Inquiry.findById(objectId.parse(req.params.id));
  if (!inquiry) fail(404, "Inquiry unavailable");
  inquiry.status = data.status;
  if (data.reply?.trim()) {
    await sendEmail(
      inquiry.email,
      `Re: ${inquiry.subject}`,
      data.reply,
      "contact-reply",
    );
    inquiry.replies.push({
      text: data.reply,
      sentAt: new Date(),
      actor: req.user.id,
    });
  }
  await inquiry.save();
  await audit(req, "inquiry updated", inquiry.id);
  res.json(inquiry);
});
adminRouter.post("/articles", async (req, res) => {
  const data = z
    .object({
      id: objectId.optional(),
      title: text,
      category: text,
      body: text,
      published: z.boolean(),
      order: z.number().int().default(0),
    })
    .parse(req.body);
  const { id, ...fields } = data;
  const row = id
    ? await Article.findByIdAndUpdate(id, fields, { returnDocument: "after" })
    : await Article.create(fields);
  await audit(req, "article updated", row.id);
  res.json(row);
});
adminRouter.delete("/articles/:id", async (req, res) => {
  await Article.deleteOne({ _id: objectId.parse(req.params.id) });
  await audit(req, "article deleted", req.params.id);
  res.json({ success: true });
});
adminRouter.post("/policies", async (req, res) => {
  const data = z
    .object({
      slug: z.enum(["privacy", "terms", "guidelines", "cookies"]),
      title: text,
      body: text,
      effectiveAt: z.coerce.date(),
    })
    .parse(req.body);
  const last = await Policy.findOne({ slug: data.slug }).sort({ version: -1 });
  const row = await Policy.create({
    ...data,
    version: (last?.version || 0) + 1,
  });
  await audit(req, "policy version published", row.id);
  res.json(row);
});
adminRouter.post("/incidents", async (req, res) => {
  const { id, ...data } = z
    .object({
      id: objectId.optional(),
      service: text,
      title: text,
      detail: text,
      status: z.enum([
        "investigating",
        "maintenance",
        "monitoring",
        "resolved",
      ]),
    })
    .parse(req.body);
  const row = id
    ? await Incident.findByIdAndUpdate(
        id,
        {
          ...data,
          $push: { updates: { detail: data.detail, at: new Date() } },
        },
        { returnDocument: "after" },
      )
    : await Incident.create(data);
  await audit(req, "incident updated", row.id);
  res.json(row);
});
adminRouter.get("/settings", async (req, res) =>
  res.json(
    Object.fromEntries(
      (await Setting.find()).map((row) => [row.key, row.value]),
    ),
  ),
);
adminRouter.post(
  "/brand/asset",
  brandUpload.single("file"),
  async (req, res) => {
    if (!req.file) fail(400, "Select an image file");
    const kind = z.enum(["logo", "favicon"]).default("logo").parse(req.body?.kind);
    const detected = await fileTypeFromBuffer(req.file.buffer).catch(
      () => null,
    );
    if (
      !detected ||
      !["image/png", "image/jpeg", "image/webp", "image/gif"].includes(
        detected.mime,
      )
    )
      fail(415, "Select a PNG, JPG, WebP, or GIF image");
    cloudinary.config({
      cloud_name: env.CLOUDINARY_CLOUD_NAME,
      api_key: env.CLOUDINARY_API_KEY,
      api_secret: env.CLOUDINARY_API_SECRET,
      secure: true,
    });
    const publicId = `keep-in-touch/brand-${kind}-${token()}`;
    const result = await new Promise((resolve, reject) => {
      cloudinary.uploader
        .upload_stream(
          {
            public_id: publicId,
            type: "upload",
            resource_type: "image",
            overwrite: false,
          },
          (error, value) => (error ? reject(error) : resolve(value)),
        )
        .end(req.file.buffer);
    });
    const current = (await Setting.findOne({ key: "brand" }))?.value || {
      name: "Keep in Touch",
      tagline: "Stay close, no matter the distance.",
      support: "",
    };
    const nextBrand = { ...current, [kind]: result.secure_url };
    await Setting.updateOne(
      { key: "brand" },
      { value: nextBrand },
      { upsert: true },
    );
    await audit(req, `brand ${kind} updated`, "brand");
    res.json({ url: result.secure_url, brand: nextBrand });
  },
);
adminRouter.put("/settings/:key", async (req, res) => {
  const key = z
    .enum([...publicSettings, "uploads", "calling", "reporting", "invitation"])
    .parse(req.params.key);
  const parser = [
    "registration",
    "calling",
    "reporting",
    "invitation",
  ].includes(key)
    ? z.boolean()
    : key === "maintenance"
      ? z.object({ enabled: z.boolean(), message: z.string().max(500) })
      : key === "uploads"
        ? z.object({
            maxMB: z.number().positive().max(100),
            types: z.array(z.string().max(10)).max(25),
          })
        : contentSchemas[key];
  const value = parser.parse(req.body.value);
  await Setting.updateOne({ key }, { value }, { upsert: true });
  if (key === "announcement" && value.trim()) {
    const users = User.find({ emailVerified: true, status: "active" })
      .select("_id")
      .cursor();
    for await (const user of users) {
      const notice = await Notification.create({
        user: user.id,
        kind: "announcement",
        title: "Keep in Touch announcement",
        body: value,
        link: "/app/chats",
      });
      emitUser(user.id, "notification", notice);
    }
  }
  await audit(req, "configuration changed", key);
  res.json({ success: true });
});
