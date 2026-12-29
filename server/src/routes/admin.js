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
import { getClientIp, recordAudit } from "../services/audit.js";

export const adminRouter = express.Router();
export const publicRouter = express.Router();
const text = z.string().trim().min(1).max(50000);
const audit = (req, action, target, reason = "", category) =>
  recordAudit({ req, action, target, reason, category });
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
      value.startsWith("/") ||
      /^https?:\/\//i.test(value) ||
      /^data:image\/(?:png|jpeg|jpg|webp|gif|svg\+xml|x-icon);base64,[A-Za-z0-9+/=]+$/i.test(
        value,
      ),
    "Enter a valid image URL or uploaded image",
  );
const brandUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 1 },
});
const policySlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    "Slug can only contain lowercase letters, numbers, and hyphens",
  )
  .min(2)
  .max(60);

const DEFAULT_HELP_ARTICLES = [
  {
    category: "Account and registration",
    title: "I haven't received my verification code",
    body: "Check your spam folder and the address you entered. Wait 60 seconds before resending. Codes expire after five minutes.",
    published: true,
    order: 1,
  },
  {
    category: "Messaging",
    title: "How do I edit or delete a message?",
    body: "Open the message actions menu to edit your own text, remove a message for yourself or delete your own message for everyone.",
    published: true,
    order: 2,
  },
  {
    category: "Voice and video calls",
    title: "Why can't I connect a call?",
    body: "Check microphone and camera permissions, network connectivity, and whether your connection is available. Some networks require TURN relay connectivity.",
    published: true,
    order: 3,
  },
  {
    category: "Media sharing",
    title: "Which files can I share?",
    body: "Use the attachment button to share supported pictures, videos, audio and PDF, text or modern Office documents. Upload limits depend on platform configuration.",
    published: true,
    order: 4,
  },
  {
    category: "Connections and invitations",
    title: "How do I invite a friend?",
    body: "Open Connections and select Invite a friend. Copy or share the invitation link. Your friend reviews the invitation after verifying their account.",
    published: true,
    order: 5,
  },
  {
    category: "Groups",
    title: "How do I manage a group?",
    body: "Open the conversation details panel to view members and group settings. Administrators can manage members and permissions.",
    published: true,
    order: 6,
  },
  {
    category: "Privacy and security",
    title: "How can I revoke an active device?",
    body: "In Settings, open Sessions to review your login sessions and revoke devices you no longer use.",
    published: true,
    order: 7,
  },
  {
    category: "PWA installation",
    title: "Where can I install the application?",
    body: "Use Install app where supported, or consult the device-specific instructions on the installation page.",
    published: true,
    order: 8,
  },
  {
    category: "Troubleshooting",
    title: "What can I do when I am offline?",
    body: "Reconnect to the internet to send messages and make calls. The installed app can load its saved interface while offline.",
    published: true,
    order: 9,
  },
];

const DEFAULT_LEGAL_POLICIES = [
  {
    slug: "privacy",
    title: "Privacy Policy",
    body: "## Information We Collect\n\nWe collect account information, session data, communications, and files you choose to share.\n\n- **Phone numbers** are private by default.\n- **Message data** is stored to make messaging available across your devices.\n- **Profile settings** control what other users can see.\n- Authorized administrators may review submitted reports and evidence.\n\nYou may permanently delete your account at any time through security settings.",
    effectiveAt: new Date("2026-01-01"),
    version: 1,
    published: true,
  },
  {
    slug: "terms",
    title: "Terms and Conditions",
    body: "## Acceptable Use\n\nYou must use Keep in Touch lawfully and respect other users.\n\n1. Keep your login credentials secure.\n2. Do not attempt to abuse, scrape, or disrupt service availability.\n3. Account access may be restricted or suspended for violations of platform guidelines.",
    effectiveAt: new Date("2026-01-01"),
    version: 1,
    published: true,
  },
  {
    slug: "guidelines",
    title: "Community Guidelines",
    body: "## Keeping Conversations Safe\n\nTreat others respectfully. Do not engage in:\n\n- Harassment or hate speech\n- Spam or unsolicited bulk invitations\n- Impersonation or deceptive behavior\n- Sharing unlawful material\n\nReport abuse using the built-in reporting tools.",
    effectiveAt: new Date("2026-01-01"),
    version: 1,
    published: true,
  },
  {
    slug: "cookies",
    title: "Cookie Policy",
    body: "## Cookies & Local Storage\n\n- **Refresh session cookie**: Supports secure authentication across visits.\n- **Local storage**: Remembers appearance preferences and offline workspace cache.\n- **Service worker**: Stores application shell resources for faster loading and offline support.",
    effectiveAt: new Date("2026-01-01"),
    version: 1,
    published: true,
  },
];

async function ensureHelpArticlesSeeded() {
  if (env.NODE_ENV === "test") return;
  const seeded = await Setting.findOne({ key: "seeded:help_articles_v1" });
  if (seeded) return;
  if ((await Article.countDocuments()) === 0) {
    await Article.insertMany(DEFAULT_HELP_ARTICLES);
  }
  await Setting.findOneAndUpdate(
    { key: "seeded:help_articles_v1" },
    { key: "seeded:help_articles_v1", value: true },
    { upsert: true },
  );
}

async function ensureLegalPoliciesSeeded() {
  if (env.NODE_ENV === "test") return;
  const seeded = await Setting.findOne({ key: "seeded:legal_policies_v1" });
  if (seeded) return;
  if ((await Policy.countDocuments()) === 0) {
    await Policy.insertMany(DEFAULT_LEGAL_POLICIES);
  }
  await Setting.findOneAndUpdate(
    { key: "seeded:legal_policies_v1" },
    { key: "seeded:legal_policies_v1", value: true },
    { upsert: true },
  );
}

async function getPublishedLegalLinks() {
  await ensureLegalPoliciesSeeded();
  const rows = await Policy.find({ published: { $ne: false } }).sort({
    slug: 1,
    version: -1,
    createdAt: -1,
  });
  const seen = new Set();
  const latest = [];
  for (const row of rows) {
    if (seen.has(row.slug)) continue;
    seen.add(row.slug);
    latest.push({
      _id: row.id,
      slug: row.slug,
      title: row.title,
      effectiveAt: row.effectiveAt,
      version: row.version,
    });
  }
  const order = new Map([
    ["privacy", 0],
    ["terms", 1],
    ["guidelines", 2],
    ["cookies", 3],
  ]);
  latest.sort((a, b) => {
    const ao = order.has(a.slug) ? order.get(a.slug) : 100;
    const bo = order.has(b.slug) ? order.get(b.slug) : 100;
    return ao - bo || a.title.localeCompare(b.title);
  });
  return latest;
}

async function buildPublicSettingsPayload() {
  const rows = await Setting.find({ key: { $in: publicSettings } });
  const payload = Object.fromEntries(rows.map((row) => [row.key, row.value]));
  if (env.NODE_ENV !== "test") {
    payload.policies = await getPublishedLegalLinks();
  }
  return payload;
}

async function createUniqueInquiryReference() {
  const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  for (let attempt = 0; attempt < 10; attempt++) {
    let code = "";
    const bytes = crypto.randomBytes(6);
    for (let i = 0; i < 6; i++) {
      code += alphabet[bytes[i] % alphabet.length];
    }
    const candidate = `KIT-${code}`;
    if (!(await Inquiry.exists({ reference: candidate }))) return candidate;
  }
  return `KIT-${Date.now().toString(36).toUpperCase().slice(-6)}`;
}

const contentSchemas = {
  brand: z.object({
    name: z.string().trim().max(80).default(""),
    tagline: z.string().max(180),
    support: z.string().trim().email().or(z.literal("")).default(""),
    logo: publicImage.optional().default(""),
    favicon: publicImage.optional().default(""),
    logoWidth: z.coerce.number().int().min(16).max(240).default(34),
    logoHeight: z.coerce.number().int().min(16).max(160).default(34),
    logoOffsetX: z.coerce.number().int().min(-120).max(120).default(0),
    logoOffsetY: z.coerce.number().int().min(-80).max(80).default(0),
    logoPosition: z
      .enum(["left", "center", "right", "top", "bottom"])
      .default("left"),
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
publicRouter.get("/settings", async (_req, res) =>
  res.json(await buildPublicSettingsPayload()),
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
publicRouter.get("/articles", async (req, res) => {
  await ensureHelpArticlesSeeded();
  res.json(
    await Article.find({ published: true })
      .sort({ order: 1, createdAt: -1 })
      .limit(200),
  );
});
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
publicRouter.get("/policies", async (_req, res) =>
  res.json(await getPublishedLegalLinks()),
);

function buildCloudinarySizedIconUrl(
  rawUrl,
  size,
  pad = false,
  favicon = false,
) {
  const clean = String(rawUrl || "").trim();
  const match =
    /^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(.*)$/i.exec(
      clean,
    );
  if (!match) return "";
  const prefix = match[1];
  const rest = match[2];
  if (favicon) {
    const inner = Math.max(16, Math.round(size * 0.78));
    const radius = Math.max(4, Math.round(size * 0.22));
    return `${prefix}w_${inner},h_${inner},c_contain/w_${size},h_${size},c_lpad,b_transparent,r_${radius},f_png/${rest}`;
  }
  const inner = pad ? Math.max(16, Math.round(size * 0.68)) : size;
  const transform = pad
    ? `w_${inner},h_${inner},c_contain/w_${size},h_${size},c_lpad,b_transparent,f_png`
    : `w_${size},h_${size},c_pad,b_transparent,f_png`;
  return `${prefix}${transform}/${rest}`;
}

function readFallbackIconPng(size) {
  const fileName = size >= 256 ? "icon-512.png" : "icon-192.png";
  const candidates = [
    path.join(CLIENT_DIST_DIR, fileName),
    path.resolve(CLIENT_DIST_DIR, "../public", fileName),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return fs.readFileSync(candidate);
  }
  return null;
}

function buildSvgFavicon(imageHref) {
  const safeHref = String(imageHref || "")
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="#110b09"/><image href="${safeHref}" x="8" y="8" width="48" height="48" preserveAspectRatio="xMidYMid meet"/></svg>`;
}

publicRouter.get("/brand-icon/:size", async (req, res) => {
  const size = z.coerce
    .number()
    .int()
    .min(16)
    .max(1024)
    .default(192)
    .parse(req.params.size);
  const pad = req.query.pad === "1" || req.query.pad === "true";
  const favicon = req.query.favicon === "1" || req.query.favicon === "true";
  const brand =
    env.NODE_ENV === "test"
      ? null
      : (await Setting.findOne({ key: "brand" }))?.value;
  const rawLogo = String(brand?.logo || "").trim();

  if (rawLogo && rawLogo !== "/mark.svg") {
    const cloudUrl = buildCloudinarySizedIconUrl(rawLogo, size, pad, favicon);
    if (cloudUrl) {
      const upstream = await fetch(cloudUrl, {
        signal: AbortSignal.timeout(10_000),
      }).catch(() => null);
      if (upstream?.ok) {
        const buf = Buffer.from(await upstream.arrayBuffer());
        res.set("Content-Type", "image/png");
        res.set("Cache-Control", "public, max-age=300");
        return res.send(buf);
      }
    }
    if (favicon) {
      res.set("Content-Type", "image/svg+xml; charset=utf-8");
      res.set("Cache-Control", "public, max-age=300");
      return res.send(buildSvgFavicon(rawLogo));
    }
    const pngMatch = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/i.exec(rawLogo);
    if (pngMatch) {
      const buf = Buffer.from(pngMatch[1], "base64");
      res.set("Content-Type", "image/png");
      res.set("Cache-Control", "public, max-age=300");
      return res.send(buf);
    }
    if (/^https?:\/\//i.test(rawLogo)) {
      const upstream = await fetch(rawLogo, {
        signal: AbortSignal.timeout(10_000),
      }).catch(() => null);
      const ct = upstream?.headers?.get("content-type") || "";
      if (upstream?.ok && ct.includes("image/png")) {
        const buf = Buffer.from(await upstream.arrayBuffer());
        res.set("Content-Type", "image/png");
        res.set("Cache-Control", "public, max-age=300");
        return res.send(buf);
      }
    }
  }

  const fallback = readFallbackIconPng(size);
  if (!fallback) fail(404, "Icon unavailable");
  res.set("Content-Type", "image/png");
  res.set("Cache-Control", "public, max-age=300");
  return res.send(fallback);
});

export async function buildDynamicManifest() {
  const brand =
    env.NODE_ENV === "test"
      ? null
      : (await Setting.findOne({ key: "brand" }))?.value;
  const appName = brand?.name?.trim() || "Kit";
  const hasCustomLogo = Boolean(brand?.logo && brand.logo !== "/mark.svg");
  const ver = crypto
    .createHash("sha1")
    .update(
      JSON.stringify({
        name: appName,
        tagline: brand?.tagline || "",
        logo: brand?.logo || "",
      }),
    )
    .digest("hex")
    .slice(0, 8);
  const icons = hasCustomLogo
    ? [
        {
          src: `/api/public/brand-icon/192?v=${ver}`,
          sizes: "192x192",
          type: "image/png",
        },
        {
          src: `/api/public/brand-icon/512?v=${ver}`,
          sizes: "512x512",
          type: "image/png",
          purpose: "any maskable",
        },
      ]
    : [
        { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
        {
          src: "/icon-512.png",
          sizes: "512x512",
          type: "image/png",
          purpose: "any maskable",
        },
      ];
  return {
    name: appName,
    short_name: appName.slice(0, 12) || "Kit",
    description: brand?.tagline || "Stay close, no matter the distance.",
    theme_color: "#110b09",
    background_color: "#110b09",
    display: "standalone",
    id: "/",
    start_url: "/app/chats",
    scope: "/",
    icons,
  };
}
publicRouter.get("/policy/:slug", async (req, res) => {
  await ensureLegalPoliciesSeeded();
  const slug = policySlugSchema.parse(req.params.slug);
  const policy = await Policy.findOne({
    slug,
    published: { $ne: false },
  }).sort({ version: -1 });
  if (!policy) fail(404, "Legal page unavailable");
  res.json(policy);
});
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
  const reference = await createUniqueInquiryReference();
  const row = await Inquiry.create({ ...data, reference });
  let confirmationSent = true;
  try {
    await sendEmail(
      row.email,
      `We received your inquiry (${row.reference})`,
      `Thank you for contacting Keep in Touch.\n\nReference number: ${row.reference}\nSubject: ${row.subject}\n\nYour message:\n${row.message}`,
      "contact",
    );
  } catch {
    confirmationSent = false;
  }
  res.status(201).json({ reference: row.reference, confirmationSent });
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
const escapeRegex = (value) =>
  String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function buildDateRange(from, to) {
  const range = {};
  if (from) {
    const start = new Date(from);
    if (!Number.isNaN(start.getTime())) range.$gte = start;
  }
  if (to) {
    const end = new Date(to);
    if (!Number.isNaN(end.getTime())) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(String(to).trim())) {
        end.setHours(23, 59, 59, 999);
      }
      range.$lte = end;
    }
  }
  return Object.keys(range).length ? range : null;
}

function parsePaging(query) {
  const page = z.coerce.number().int().min(1).default(1).parse(query.page);
  const limit = z.coerce
    .number()
    .int()
    .min(1)
    .max(100)
    .default(20)
    .parse(query.limit);
  return { page, limit, skip: (page - 1) * limit };
}

function pagedResult(items, total, page, limit, extra = {}) {
  const pages = Math.max(1, Math.ceil(total / limit));
  return { items, total, page: Math.min(page, pages), limit, pages, ...extra };
}

function configureCloudinary() {
  cloudinary.config({
    cloud_name: env.CLOUDINARY_CLOUD_NAME,
    api_key: env.CLOUDINARY_API_KEY,
    api_secret: env.CLOUDINARY_API_SECRET,
    secure: true,
  });
}

async function deleteMediaRecords(docs) {
  if (!docs.length) return 0;
  configureCloudinary();
  await Promise.allSettled(
    docs.map((media) =>
      cloudinary.uploader.destroy(media.publicId, {
        resource_type: media.resourceType,
        type: media.deliveryType,
      }),
    ),
  );
  const ids = docs.map((d) => d._id);
  await Promise.all([
    User.updateMany({ avatar: { $in: ids } }, { $unset: { avatar: 1 } }),
    Conversation.updateMany(
      { avatar: { $in: ids } },
      { $unset: { avatar: 1 } },
    ),
    Message.updateMany({ media: { $in: ids } }, { $unset: { media: 1 } }),
    Media.deleteMany({ _id: { $in: ids } }),
  ]);
  return ids.length;
}

const mediaTypeExpr = {
  $switch: {
    branches: [
      {
        case: {
          $or: [
            { $eq: ["$category", "voice"] },
            {
              $regexMatch: {
                input: { $ifNull: ["$mime", ""] },
                regex: "^audio/",
                options: "i",
              },
            },
          ],
        },
        then: "voice",
      },
      {
        case: {
          $or: [
            { $eq: ["$resourceType", "image"] },
            {
              $regexMatch: {
                input: { $ifNull: ["$mime", ""] },
                regex: "^image/",
                options: "i",
              },
            },
          ],
        },
        then: "photos",
      },
      {
        case: {
          $or: [
            { $eq: ["$resourceType", "video"] },
            {
              $regexMatch: {
                input: { $ifNull: ["$mime", ""] },
                regex: "^video/",
                options: "i",
              },
            },
          ],
        },
        then: "videos",
      },
    ],
    default: "docs",
  },
};

adminRouter.get("/users", async (req, res) => {
  const { page, limit, skip } = parsePaging(req.query);
  const q = z.string().max(100).optional().parse(req.query.q)?.trim();
  const status = z
    .enum(["active", "suspended", "banned", "deleted"])
    .optional()
    .parse(req.query.status || undefined);
  const verified = z
    .enum(["true", "false"])
    .optional()
    .parse(req.query.verified || undefined);
  const phoneVerified = z
    .enum(["true", "false"])
    .optional()
    .parse(req.query.phoneVerified || undefined);
  const role = z
    .enum(["user", "admin"])
    .optional()
    .parse(req.query.role || undefined);
  const activity = z
    .enum(["7d", "30d", "never"])
    .optional()
    .parse(req.query.activity || undefined);
  const sortKey = z
    .enum(["newest", "oldest", "name", "lastSeen"])
    .default("newest")
    .parse(req.query.sort);
  const dateRange = buildDateRange(req.query.from, req.query.to);

  const filter = {
    ...(status && { status }),
    ...(verified && { emailVerified: verified === "true" }),
    ...(phoneVerified && { phoneVerified: phoneVerified === "true" }),
    ...(role && { role }),
    ...(dateRange && { createdAt: dateRange }),
  };
  if (activity === "7d") {
    filter.lastSeen = { $gte: new Date(Date.now() - 7 * 86400000) };
  } else if (activity === "30d") {
    filter.lastSeen = { $gte: new Date(Date.now() - 30 * 86400000) };
  } else if (activity === "never") {
    filter.lastSeen = null;
  }
  if (q) {
    const pattern = escapeRegex(q);
    filter.$or = ["name", "email", "username", "phone"].map((key) => ({
      [key]: { $regex: pattern, $options: "i" },
    }));
  }
  const sortMap = {
    newest: { createdAt: -1 },
    oldest: { createdAt: 1 },
    name: { name: 1, createdAt: -1 },
    lastSeen: { lastSeen: -1, createdAt: -1 },
  };
  const total = await User.countDocuments(filter);
  const pages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(page, pages);
  const safeSkip = (safePage - 1) * limit;
  const items = await User.find(filter)
    .select(safeUser)
    .sort(sortMap[sortKey])
    .skip(safeSkip)
    .limit(limit);
  res.json(pagedResult(items, total, safePage, limit));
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
  const { page, limit } = parsePaging(req.query);
  const q = z.string().max(120).optional().parse(req.query.q)?.trim();
  const dateRange = buildDateRange(req.query.from, req.query.to);

  if (key === "groups") {
    const hasReports = z
      .enum(["yes", "no"])
      .optional()
      .parse(req.query.hasReports || undefined);
    const size = z
      .enum(["small", "medium", "large"])
      .optional()
      .parse(req.query.size || undefined);
    const addPerm = z
      .enum(["admins", "members"])
      .optional()
      .parse(req.query.addPerm || undefined);
    const sortKey = z
      .enum(["newest", "oldest", "members", "reports", "name"])
      .default("newest")
      .parse(req.query.sort);
    const baseMatch = {
      type: "group",
      ...(addPerm && { "permissions.add": addPerm }),
      ...(dateRange && { createdAt: dateRange }),
    };
    const postMatch = {};
    if (q) {
      const rx = new RegExp(escapeRegex(q), "i");
      postMatch.$or = [
        { name: rx },
        { description: rx },
        { creatorLabel: rx },
      ];
    }
    if (hasReports === "yes") postMatch.reports = { $gt: 0 };
    if (hasReports === "no") postMatch.reports = 0;
    if (size === "small") postMatch.members = { $lte: 5 };
    if (size === "medium") postMatch.members = { $gte: 6, $lte: 20 };
    if (size === "large") postMatch.members = { $gt: 20 };

    const sortMap = {
      newest: { createdAt: -1 },
      oldest: { createdAt: 1 },
      members: { members: -1, createdAt: -1 },
      reports: { reports: -1, createdAt: -1 },
      name: { name: 1, createdAt: -1 },
    };
    const pipeline = [
      { $match: baseMatch },
      {
        $lookup: {
          from: "users",
          localField: "creator",
          foreignField: "_id",
          pipeline: [{ $project: { name: 1, username: 1 } }],
          as: "creatorDocs",
        },
      },
      {
        $lookup: {
          from: "members",
          let: { cid: "$_id" },
          pipeline: [
            { $match: { $expr: { $eq: ["$conversation", "$$cid"] } } },
            { $count: "count" },
          ],
          as: "memberCounts",
        },
      },
      {
        $lookup: {
          from: "reports",
          let: { cid: "$_id" },
          pipeline: [
            { $match: { $expr: { $eq: ["$conversation", "$$cid"] } } },
            { $count: "count" },
          ],
          as: "reportCounts",
        },
      },
      {
        $addFields: {
          creatorInfo: { $arrayElemAt: ["$creatorDocs", 0] },
          members: {
            $ifNull: [{ $arrayElemAt: ["$memberCounts.count", 0] }, 0],
          },
          reports: {
            $ifNull: [{ $arrayElemAt: ["$reportCounts.count", 0] }, 0],
          },
        },
      },
      {
        $addFields: {
          creatorLabel: {
            $cond: [
              { $ifNull: ["$creatorInfo.username", false] },
              {
                $concat: [
                  { $ifNull: ["$creatorInfo.name", ""] },
                  " (@",
                  "$creatorInfo.username",
                  ")",
                ],
              },
              { $toString: "$creator" },
            ],
          },
        },
      },
      ...(Object.keys(postMatch).length ? [{ $match: postMatch }] : []),
      {
        $facet: {
          meta: [{ $count: "total" }],
          items: [
            { $sort: sortMap[sortKey] },
            { $skip: (page - 1) * limit },
            { $limit: limit },
            {
              $project: {
                creatorDocs: 0,
                memberCounts: 0,
                reportCounts: 0,
                creatorInfo: 0,
              },
            },
          ],
        },
      },
    ];
    const [result] = await Conversation.aggregate(pipeline);
    const total = result?.meta?.[0]?.total || 0;
    const pages = Math.max(1, Math.ceil(total / limit));
    let items = result?.items || [];
    if (page > pages && total > 0) {
      pipeline[pipeline.length - 1].$facet.items[1].$skip =
        (pages - 1) * limit;
      const [retry] = await Conversation.aggregate(pipeline);
      items = retry?.items || [];
    }
    return res.json(pagedResult(items, total, Math.min(page, pages), limit));
  }

  if (key === "reports") {
    const status = z
      .enum(["pending", "reviewed", "resolved", "dismissed"])
      .optional()
      .parse(req.query.status || undefined);
    const targetType = z
      .enum(["user", "group", "message"])
      .optional()
      .parse(req.query.targetType || undefined);
    const sortKey = z
      .enum(["newest", "oldest", "status"])
      .default("newest")
      .parse(req.query.sort);
    const baseMatch = {
      ...(status && { status }),
      ...(dateRange && { createdAt: dateRange }),
    };
    if (targetType === "group") baseMatch.conversation = { $ne: null };
    if (targetType === "message") baseMatch.message = { $ne: null };
    if (targetType === "user") {
      baseMatch.target = { $ne: null };
      baseMatch.conversation = null;
      baseMatch.message = null;
    }
    const postMatch = {};
    if (q) {
      const rx = new RegExp(escapeRegex(q), "i");
      postMatch.$or = [
        { reason: rx },
        { detail: rx },
        { note: rx },
        { reporterLabel: rx },
        { targetLabel: rx },
      ];
    }
    const sortMap = {
      newest: { createdAt: -1 },
      oldest: { createdAt: 1 },
      status: { status: 1, createdAt: -1 },
    };
    const buildPipeline = (skipVal) => [
      { $match: baseMatch },
      {
        $lookup: {
          from: "users",
          localField: "reporter",
          foreignField: "_id",
          pipeline: [{ $project: { name: 1, username: 1 } }],
          as: "reporterDocs",
        },
      },
      {
        $lookup: {
          from: "users",
          localField: "target",
          foreignField: "_id",
          pipeline: [{ $project: { name: 1, username: 1 } }],
          as: "targetDocs",
        },
      },
      {
        $lookup: {
          from: "conversations",
          localField: "conversation",
          foreignField: "_id",
          pipeline: [{ $project: { name: 1, type: 1 } }],
          as: "convDocs",
        },
      },
      {
        $addFields: {
          reporterInfo: { $arrayElemAt: ["$reporterDocs", 0] },
          targetInfo: { $arrayElemAt: ["$targetDocs", 0] },
          convInfo: { $arrayElemAt: ["$convDocs", 0] },
        },
      },
      {
        $addFields: {
          reporterLabel: {
            $cond: [
              { $ifNull: ["$reporterInfo.username", false] },
              {
                $concat: [
                  { $ifNull: ["$reporterInfo.name", ""] },
                  " (@",
                  "$reporterInfo.username",
                  ")",
                ],
              },
              { $ifNull: [{ $toString: "$reporter" }, "—"] },
            ],
          },
          targetLabel: {
            $cond: [
              { $ifNull: ["$targetInfo.username", false] },
              {
                $concat: [
                  { $ifNull: ["$targetInfo.name", ""] },
                  " (@",
                  "$targetInfo.username",
                  ")",
                ],
              },
              {
                $cond: [
                  { $ifNull: ["$convInfo.name", false] },
                  { $concat: ["Group: ", "$convInfo.name"] },
                  { $ifNull: [{ $toString: "$target" }, "—"] },
                ],
              },
            ],
          },
        },
      },
      ...(Object.keys(postMatch).length ? [{ $match: postMatch }] : []),
      {
        $facet: {
          meta: [{ $count: "total" }],
          items: [
            { $sort: sortMap[sortKey] },
            { $skip: skipVal },
            { $limit: limit },
            {
              $project: {
                reporterDocs: 0,
                targetDocs: 0,
                convDocs: 0,
                reporterInfo: 0,
                targetInfo: 0,
                convInfo: 0,
              },
            },
          ],
        },
      },
    ];
    const [result] = await Report.aggregate(buildPipeline((page - 1) * limit));
    const total = result?.meta?.[0]?.total || 0;
    const pages = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(page, pages);
    const items =
      page > pages && total > 0
        ? (await Report.aggregate(buildPipeline((safePage - 1) * limit)))[0]
            ?.items || []
        : result?.items || [];
    return res.json(pagedResult(items, total, safePage, limit));
  }

  if (key === "media") {
    const mediaType = z
      .enum(["photos", "videos", "docs", "voice"])
      .optional()
      .parse(req.query.mediaType || undefined);
    const purpose = z
      .enum(["attachment", "avatar", "group-avatar", "voice"])
      .optional()
      .parse(req.query.purpose || undefined);
    const sizeRange = z
      .enum(["small", "medium", "large"])
      .optional()
      .parse(req.query.sizeRange || undefined);
    const sortKey = z
      .enum(["newest", "oldest", "largest", "smallest", "name"])
      .default("newest")
      .parse(req.query.sort);
    const baseMatch = {
      ...(purpose && { category: purpose }),
      ...(dateRange && { createdAt: dateRange }),
    };
    if (sizeRange === "small") baseMatch.bytes = { $lt: 1048576 };
    if (sizeRange === "medium")
      baseMatch.bytes = { $gte: 1048576, $lte: 10 * 1048576 };
    if (sizeRange === "large") baseMatch.bytes = { $gt: 10 * 1048576 };

    const postMatch = {
      ...(mediaType && { mediaKind: mediaType }),
    };
    if (q) {
      const rx = new RegExp(escapeRegex(q), "i");
      postMatch.$or = [
        { filename: rx },
        { mime: rx },
        { format: rx },
        { category: rx },
        { uploaderLabel: rx },
      ];
    }
    const sortMap = {
      newest: { createdAt: -1 },
      oldest: { createdAt: 1 },
      largest: { bytes: -1, createdAt: -1 },
      smallest: { bytes: 1, createdAt: -1 },
      name: { filename: 1, createdAt: -1 },
    };
    const buildPipeline = (skipVal) => [
      { $match: baseMatch },
      { $addFields: { mediaKind: mediaTypeExpr } },
      {
        $lookup: {
          from: "users",
          localField: "uploader",
          foreignField: "_id",
          pipeline: [{ $project: { name: 1, username: 1 } }],
          as: "uploaderDocs",
        },
      },
      {
        $addFields: {
          uploaderInfo: { $arrayElemAt: ["$uploaderDocs", 0] },
        },
      },
      {
        $addFields: {
          uploaderLabel: {
            $cond: [
              { $ifNull: ["$uploaderInfo.username", false] },
              {
                $concat: [
                  { $ifNull: ["$uploaderInfo.name", ""] },
                  " (@",
                  "$uploaderInfo.username",
                  ")",
                ],
              },
              { $ifNull: [{ $toString: "$uploader" }, "—"] },
            ],
          },
        },
      },
      ...(Object.keys(postMatch).length ? [{ $match: postMatch }] : []),
      {
        $facet: {
          meta: [{ $count: "total" }],
          items: [
            { $sort: sortMap[sortKey] },
            { $skip: skipVal },
            { $limit: limit },
            { $project: { uploaderDocs: 0, uploaderInfo: 0 } },
          ],
        },
      },
    ];
    const [summaryRows, aggRes] = await Promise.all([
      Media.aggregate([
        { $addFields: { mediaKind: mediaTypeExpr } },
        {
          $group: {
            _id: "$mediaKind",
            count: { $sum: 1 },
            bytes: { $sum: { $ifNull: ["$bytes", 0] } },
          },
        },
      ]),
      Media.aggregate(buildPipeline((page - 1) * limit)),
    ]);
    const summary = {
      photos: { count: 0, bytes: 0 },
      videos: { count: 0, bytes: 0 },
      docs: { count: 0, bytes: 0 },
      voice: { count: 0, bytes: 0 },
      totalCount: 0,
      totalBytes: 0,
    };
    for (const row of summaryRows) {
      if (summary[row._id]) {
        summary[row._id] = { count: row.count, bytes: row.bytes };
      }
      summary.totalCount += row.count;
      summary.totalBytes += row.bytes;
    }
    const result = aggRes[0];
    const total = result?.meta?.[0]?.total || 0;
    const pages = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(page, pages);
    const items =
      page > pages && total > 0
        ? (await Media.aggregate(buildPipeline((safePage - 1) * limit)))[0]
            ?.items || []
        : result?.items || [];
    return res.json(pagedResult(items, total, safePage, limit, { summary }));
  }

  if (key === "emails") {
    const status = z
      .enum(["submitted", "failed"])
      .optional()
      .parse(req.query.status || undefined);
    const emailType = z
      .string()
      .max(60)
      .optional()
      .parse(req.query.emailType || undefined);
    const sortKey = z
      .enum(["newest", "oldest"])
      .default("newest")
      .parse(req.query.sort);
    const filter = {
      ...(status && { status }),
      ...(emailType && { type: emailType }),
      ...(dateRange && { createdAt: dateRange }),
    };
    if (q) {
      const rx = new RegExp(escapeRegex(q), "i");
      filter.$or = [{ recipient: rx }, { type: rx }, { providerId: rx }];
    }
    const [total, emailTypes] = await Promise.all([
      EmailLog.countDocuments(filter),
      EmailLog.distinct("type"),
    ]);
    const pages = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(page, pages);
    const items = await EmailLog.find(filter)
      .sort({ createdAt: sortKey === "oldest" ? 1 : -1 })
      .skip((safePage - 1) * limit)
      .limit(limit);
    return res.json(
      pagedResult(items, total, safePage, limit, {
        emailTypes: emailTypes.filter(Boolean).sort(),
      }),
    );
  }

  if (key === "audit") {
    const auditCategory = z
      .string()
      .max(60)
      .optional()
      .parse(req.query.auditCategory || undefined);
    const auditAction = z
      .string()
      .max(120)
      .optional()
      .parse(req.query.auditAction || undefined);
    const ip = z.string().max(64).optional().parse(req.query.ip || undefined);
    const sortKey = z
      .enum(["newest", "oldest", "action"])
      .default("newest")
      .parse(req.query.sort);
    const baseMatch = {
      ...(auditAction && { action: auditAction }),
      ...(ip && { ip: new RegExp(escapeRegex(ip.trim()), "i") }),
      ...(dateRange && { createdAt: dateRange }),
    };
    const postMatch = {
      ...(auditCategory && { category: auditCategory }),
    };
    if (q) {
      const cleanedQ = q.replace(/^@/, "");
      const rx = new RegExp(escapeRegex(q), "i");
      const rxClean = new RegExp(escapeRegex(cleanedQ), "i");
      postMatch.$or = [
        { action: rx },
        { category: rx },
        { target: rx },
        { reason: rx },
        { ip: rx },
        { actorLabel: rx },
        { actorUsername: rxClean },
        { actorEmail: rx },
        { actorPhone: rx },
        { actorIdStr: rx },
      ];
    }
    const sortMap = {
      newest: { createdAt: -1 },
      oldest: { createdAt: 1 },
      action: { action: 1, createdAt: -1 },
    };
    const buildPipeline = (skipVal) => [
      { $match: baseMatch },
      {
        $lookup: {
          from: "users",
          localField: "actor",
          foreignField: "_id",
          pipeline: [{ $project: { name: 1, username: 1, email: 1, phone: 1 } }],
          as: "actorDocs",
        },
      },
      {
        $addFields: {
          actorInfo: { $arrayElemAt: ["$actorDocs", 0] },
        },
      },
      {
        $addFields: {
          category: {
            $cond: [
              { $in: ["$category", ["", null]] },
              "admin",
              "$category",
            ],
          },
          actorIdStr: { $ifNull: [{ $toString: "$actor" }, ""] },
          actorUsername: { $ifNull: ["$actorInfo.username", ""] },
          actorEmail: { $ifNull: ["$actorInfo.email", ""] },
          actorPhone: { $ifNull: ["$actorInfo.phone", ""] },
          actorLabel: {
            $cond: [
              { $ifNull: ["$actorInfo.username", false] },
              {
                $concat: [
                  { $ifNull: ["$actorInfo.name", ""] },
                  " (@",
                  "$actorInfo.username",
                  ")",
                ],
              },
              { $ifNull: [{ $toString: "$actor" }, "—"] },
            ],
          },
          ip: {
            $cond: [{ $in: ["$ip", ["", null]] }, "—", "$ip"],
          },
        },
      },
      ...(Object.keys(postMatch).length ? [{ $match: postMatch }] : []),
      {
        $facet: {
          meta: [{ $count: "total" }],
          items: [
            { $sort: sortMap[sortKey] },
            { $skip: skipVal },
            { $limit: limit },
            { $project: { actorDocs: 0, actorInfo: 0, actorIdStr: 0 } },
          ],
        },
      },
    ];
    const [actions, categories, aggRes] = await Promise.all([
      Audit.distinct("action"),
      Audit.distinct("category"),
      Audit.aggregate(buildPipeline((page - 1) * limit)),
    ]);
    const result = aggRes[0];
    const total = result?.meta?.[0]?.total || 0;
    const pages = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(page, pages);
    const items =
      page > pages && total > 0
        ? (await Audit.aggregate(buildPipeline((safePage - 1) * limit)))[0]
            ?.items || []
        : result?.items || [];
    const mergedCategories = Array.from(
      new Set(["auth", "account", "moderation", "settings", "admin", ...categories.filter(Boolean)]),
    ).sort();
    return res.json(
      pagedResult(items, total, safePage, limit, {
        actions: actions.filter(Boolean).sort(),
        categories: mergedCategories,
      }),
    );
  }

  if (key === "articles") await ensureHelpArticlesSeeded();
  if (key === "policies") await ensureLegalPoliciesSeeded();

  const filter = {
    ...(dateRange && { createdAt: dateRange }),
  };
  if (key === "inquiries") {
    const status = z
      .enum(["pending", "in progress", "resolved", "archived"])
      .optional()
      .parse(req.query.status || undefined);
    const category = z
      .string()
      .max(80)
      .optional()
      .parse(req.query.category || undefined);
    const reference = z
      .string()
      .max(60)
      .optional()
      .parse(req.query.reference || undefined)
      ?.trim();
    if (status) filter.status = status;
    if (category) filter.category = category;
    if (reference) {
      const rx = new RegExp(escapeRegex(reference), "i");
      filter.$and = filter.$and || [];
      filter.$and.push({
        $or: [
          { reference: rx },
          ...(objectId.safeParse(reference).success
            ? [{ _id: reference }]
            : []),
        ],
      });
    }
  }
  if (key === "incidents") {
    const status = z
      .enum(["investigating", "maintenance", "monitoring", "resolved"])
      .optional()
      .parse(req.query.status || undefined);
    if (status) filter.status = status;
  }
  if (key === "articles") {
    const published = z
      .enum(["true", "false"])
      .optional()
      .parse(req.query.published || undefined);
    const category = z
      .string()
      .max(80)
      .optional()
      .parse(req.query.category || undefined);
    if (published) filter.published = published === "true";
    if (category) filter.category = category;
  }
  if (key === "policies") {
    const slug = policySlugSchema
      .optional()
      .parse(req.query.slug || undefined);
    const published = z
      .enum(["true", "false"])
      .optional()
      .parse(req.query.published || undefined);
    if (slug) filter.slug = slug;
    if (published === "true") filter.published = { $ne: false };
    if (published === "false") filter.published = false;
  }
  if (q) {
    const rx = new RegExp(escapeRegex(q), "i");
    const searchMap = {
      inquiries: [
        "reference",
        "name",
        "email",
        "subject",
        "category",
        "message",
        "status",
      ],
      articles: ["title", "category", "body"],
      policies: ["title", "slug", "body"],
      incidents: ["service", "title", "detail", "status"],
      settings: ["key"],
    };
    const fieldsToSearch = searchMap[key];
    if (fieldsToSearch) {
      filter.$and = filter.$and || [];
      filter.$and.push({
        $or: fieldsToSearch.map((field) => ({ [field]: rx })),
      });
    }
  }
  const sortOrder = req.query.sort === "oldest" ? 1 : -1;
  const sort =
    key === "settings"
      ? { key: 1 }
      : key === "articles" && !req.query.sort
        ? { order: 1, createdAt: -1 }
        : { createdAt: sortOrder };
  const total = await collections[key].countDocuments(filter);
  const pages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(page, pages);
  const docs = await collections[key]
    .find(filter)
    .sort(sort)
    .skip((safePage - 1) * limit)
    .limit(limit);
  const items =
    key === "inquiries"
      ? docs.map((row) => ({
          ...row.toObject(),
          reference: row.reference || row.id.slice(-6).toUpperCase(),
        }))
      : key === "policies"
        ? docs.map((row) => ({
            ...row.toObject(),
            published: row.published !== false,
          }))
        : docs;
  const extra = {};
  if (key === "articles") {
    extra.categories = (await Article.distinct("category")).filter(Boolean).sort();
  }
  if (key === "policies") {
    extra.slugs = (await Policy.distinct("slug")).filter(Boolean).sort();
  }
  if (key === "inquiries") {
    extra.categories = (await Inquiry.distinct("category")).filter(Boolean).sort();
  }
  res.json(pagedResult(items, total, safePage, limit, extra));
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
adminRouter.delete("/reports/:id", async (req, res) => {
  const deleted = await Report.findByIdAndDelete(
    objectId.parse(req.params.id),
  );
  if (!deleted) fail(404, "Report unavailable");
  await audit(req, "report deleted", req.params.id);
  res.json({ success: true });
});
adminRouter.post("/reports/bulk-delete", async (req, res) => {
  const { ids } = z
    .object({ ids: z.array(objectId).min(1).max(200) })
    .parse(req.body);
  const result = await Report.deleteMany({ _id: { $in: ids } });
  await audit(req, "reports bulk deleted", `${result.deletedCount} reports`);
  res.json({ deletedCount: result.deletedCount });
});
adminRouter.delete("/reports", async (req, res) => {
  const status = z
    .enum(["pending", "reviewed", "resolved", "dismissed"])
    .optional()
    .parse(req.query.status || undefined);
  const filter = status ? { status } : {};
  const result = await Report.deleteMany(filter);
  await audit(
    req,
    "report history cleared",
    status || "all",
    `${result.deletedCount} deleted`,
  );
  res.json({ deletedCount: result.deletedCount });
});
adminRouter.patch("/groups/:id", (_req, res) => {
  res
    .status(403)
    .json({ error: "Group status cannot be modified by administrators" });
});
adminRouter.delete("/media/:id", async (req, res) => {
  const doc = await Media.findById(objectId.parse(req.params.id));
  if (!doc) fail(404, "Media unavailable");
  await deleteMediaRecords([doc]);
  await audit(req, "media deleted", req.params.id, doc.filename || "");
  res.json({ success: true });
});
adminRouter.post("/media/bulk-delete", async (req, res) => {
  const { ids } = z
    .object({ ids: z.array(objectId).min(1).max(100) })
    .parse(req.body);
  const docs = await Media.find({ _id: { $in: ids } });
  const deletedCount = await deleteMediaRecords(docs);
  await audit(req, "media bulk deleted", `${deletedCount} files`);
  res.json({ deletedCount });
});
adminRouter.post("/media/cleanup", async (req, res) => {
  await cleanupMedia();
  await audit(req, "orphan media cleanup", "media");
  res.json({ success: true });
});
adminRouter.delete("/emails", async (req, res) => {
  const status = z
    .enum(["submitted", "failed"])
    .optional()
    .parse(req.query.status || undefined);
  const emailType = z
    .string()
    .max(60)
    .optional()
    .parse(req.query.emailType || undefined);
  const filter = {
    ...(status && { status }),
    ...(emailType && { type: emailType }),
  };
  const result = await EmailLog.deleteMany(filter);
  await audit(
    req,
    "email history cleared",
    status || emailType || "all",
    `${result.deletedCount} deleted`,
  );
  res.json({ deletedCount: result.deletedCount });
});
adminRouter.delete("/emails/:id", async (req, res) => {
  const deleted = await EmailLog.findByIdAndDelete(
    objectId.parse(req.params.id),
  );
  if (!deleted) fail(404, "Email record unavailable");
  await audit(req, "email log deleted", req.params.id);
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
    const refLabel = inquiry.reference || inquiry.id.slice(-6).toUpperCase();
    const replyBody = [
      data.reply.trim(),
      "",
      `--- Replying to your inquiry (${refLabel}) ---`,
      `Subject: ${inquiry.subject}`,
      `Category: ${inquiry.category || "General inquiry"}`,
      `Message:\n${inquiry.message}`,
    ].join("\n");
    await sendEmail(
      inquiry.email,
      `Re: ${inquiry.subject} [${refLabel}]`,
      replyBody,
      "contact-reply",
    );
    inquiry.replies.push({
      text: data.reply,
      sentAt: new Date(),
      actor: req.user.id,
    });
  }
  await inquiry.save();
  await audit(req, "inquiry updated", inquiry.reference || inquiry.id);
  res.json(inquiry);
});
adminRouter.delete("/inquiries/:id", async (req, res) => {
  const deleted = await Inquiry.findByIdAndDelete(
    objectId.parse(req.params.id),
  );
  if (!deleted) fail(404, "Inquiry unavailable");
  await audit(req, "inquiry deleted", deleted.reference || req.params.id);
  res.json({ success: true });
});
adminRouter.post("/inquiries/bulk-delete", async (req, res) => {
  const { ids } = z
    .object({ ids: z.array(objectId).min(1).max(200) })
    .parse(req.body);
  const result = await Inquiry.deleteMany({ _id: { $in: ids } });
  await audit(req, "inquiries bulk deleted", `${result.deletedCount} items`);
  res.json({ deletedCount: result.deletedCount });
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
adminRouter.post("/articles/bulk-delete", async (req, res) => {
  const { ids } = z
    .object({ ids: z.array(objectId).min(1).max(200) })
    .parse(req.body);
  const result = await Article.deleteMany({ _id: { $in: ids } });
  await audit(req, "articles bulk deleted", `${result.deletedCount} articles`);
  res.json({ deletedCount: result.deletedCount });
});
adminRouter.post("/policies", async (req, res) => {
  const data = z
    .object({
      id: objectId.optional(),
      slug: policySlugSchema,
      title: text,
      body: text,
      effectiveAt: z.coerce.date(),
      published: z.boolean().default(true),
    })
    .parse(req.body);
  const { id, ...fields } = data;
  let row;
  if (id) {
    row = await Policy.findByIdAndUpdate(id, fields, {
      returnDocument: "after",
    });
    if (!row) fail(404, "Legal page unavailable");
    await audit(req, "policy updated", `${row.slug} v${row.version}`);
  } else {
    const last = await Policy.findOne({ slug: fields.slug }).sort({
      version: -1,
    });
    row = await Policy.create({
      ...fields,
      version: (last?.version || 0) + 1,
    });
    await audit(
      req,
      fields.published ? "policy published" : "policy draft created",
      `${row.slug} v${row.version}`,
    );
  }
  res.json({
    row,
    publicSettings: await buildPublicSettingsPayload(),
  });
});
adminRouter.patch("/policies/:id", async (req, res) => {
  const data = z
    .object({ published: z.boolean() })
    .parse(req.body);
  const row = await Policy.findByIdAndUpdate(
    objectId.parse(req.params.id),
    { published: data.published },
    { returnDocument: "after" },
  );
  if (!row) fail(404, "Legal page unavailable");
  await audit(
    req,
    data.published ? "policy published" : "policy set to draft",
    `${row.slug} v${row.version}`,
  );
  res.json({
    row,
    publicSettings: await buildPublicSettingsPayload(),
  });
});
adminRouter.delete("/policies/:id", async (req, res) => {
  const deleted = await Policy.findByIdAndDelete(
    objectId.parse(req.params.id),
  );
  if (!deleted) fail(404, "Legal page unavailable");
  await audit(req, "policy deleted", `${deleted.slug} v${deleted.version}`);
  res.json({
    success: true,
    publicSettings: await buildPublicSettingsPayload(),
  });
});
adminRouter.post("/policies/bulk-delete", async (req, res) => {
  const { ids } = z
    .object({ ids: z.array(objectId).min(1).max(200) })
    .parse(req.body);
  const result = await Policy.deleteMany({ _id: { $in: ids } });
  await audit(req, "policies bulk deleted", `${result.deletedCount} pages`);
  res.json({
    deletedCount: result.deletedCount,
    publicSettings: await buildPublicSettingsPayload(),
  });
});
adminRouter.delete("/audit/:id", async (req, res) => {
  const deleted = await Audit.findByIdAndDelete(objectId.parse(req.params.id));
  if (!deleted) fail(404, "Audit log unavailable");
  res.json({ success: true });
});
adminRouter.post("/audit/bulk-delete", async (req, res) => {
  const { ids } = z
    .object({ ids: z.array(objectId).min(1).max(200) })
    .parse(req.body);
  const result = await Audit.deleteMany({ _id: { $in: ids } });
  res.json({ deletedCount: result.deletedCount });
});
adminRouter.delete("/audit", async (req, res) => {
  const actionName = z
    .string()
    .max(120)
    .optional()
    .parse(req.query.auditAction || undefined);
  const filter = actionName ? { action: actionName } : {};
  const result = await Audit.deleteMany(filter);
  res.json({ deletedCount: result.deletedCount });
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
adminRouter.delete("/incidents/:id", async (req, res) => {
  const deleted = await Incident.findByIdAndDelete(
    objectId.parse(req.params.id),
  );
  if (!deleted) fail(404, "Incident unavailable");
  await audit(req, "incident deleted", deleted.title || req.params.id);
  res.json({ success: true });
});
adminRouter.post("/incidents/bulk-delete", async (req, res) => {
  const { ids } = z
    .object({ ids: z.array(objectId).min(1).max(200) })
    .parse(req.body);
  const result = await Incident.deleteMany({ _id: { $in: ids } });
  await audit(req, "incidents bulk deleted", `${result.deletedCount} items`);
  res.json({ deletedCount: result.deletedCount });
});
adminRouter.get("/settings", async (req, res) =>
  res.json(
    Object.fromEntries(
      (await Setting.find()).map((row) => [row.key, row.value]),
    ),
  ),
);
function detectBrandMime(file) {
  const buf = file.buffer;
  const header4 = buf.subarray(0, 4);
  if (
    header4.length === 4 &&
    header4[0] === 0 &&
    header4[1] === 0 &&
    header4[2] === 1 &&
    header4[3] === 0
  ) {
    return { mime: "image/x-icon", buffer: buf };
  }
  const headText = buf.subarray(0, 512).toString("utf8").trimStart();
  if (
    (file.mimetype === "image/svg+xml" ||
      path.extname(file.originalname || "").toLowerCase() === ".svg") &&
    (/<svg[\s>]/i.test(headText) || /^<\?xml[\s\S]*<svg[\s>]/i.test(headText))
  ) {
    const cleaned = buf
      .toString("utf8")
      .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "")
      .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
    return { mime: "image/svg+xml", buffer: Buffer.from(cleaned, "utf8") };
  }
  return null;
}
adminRouter.post(
  "/brand/asset",
  brandUpload.single("file"),
  async (req, res) => {
    if (!req.file) fail(400, "Select an image file");
    const kind = z.enum(["logo", "favicon"]).default("logo").parse(req.body?.kind);
    const detected = await fileTypeFromBuffer(req.file.buffer).catch(
      () => null,
    );
    const allowedRaster = ["image/png", "image/jpeg", "image/webp", "image/gif"];
    let finalMime =
      detected && allowedRaster.includes(detected.mime) ? detected.mime : "";
    let finalBuffer = req.file.buffer;
    if (!finalMime) {
      const special = detectBrandMime(req.file);
      if (!special) {
        fail(415, "Select a PNG, JPG, WebP, GIF, SVG, or ICO image");
      }
      finalMime = special.mime;
      finalBuffer = special.buffer;
    }
    let assetUrl = "";
    const hasCloudinary =
      env.CLOUDINARY_CLOUD_NAME &&
      env.CLOUDINARY_API_KEY &&
      env.CLOUDINARY_API_SECRET &&
      !["test", "demo", "changeme"].includes(env.CLOUDINARY_CLOUD_NAME);
    if (hasCloudinary && finalMime !== "image/x-icon") {
      try {
        configureCloudinary();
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
            .end(finalBuffer);
        });
        assetUrl = result.secure_url;
      } catch {
        assetUrl = "";
      }
    }
    if (!assetUrl) {
      if (finalBuffer.length > 512 * 1024) {
        fail(
          502,
          "Image upload failed and file exceeds 512 KB inline fallback limit",
        );
      }
      assetUrl = `data:${finalMime};base64,${finalBuffer.toString("base64")}`;
    }
    if (req.query.preview === "1" || req.body?.preview === "1") {
      return res.json({ url: assetUrl });
    }
    const existing = (await Setting.findOne({ key: "brand" }))?.value || {};
    const nextBrand = {
      name: existing.name ?? "Keep in Touch",
      tagline: existing.tagline || "Stay close, no matter the distance.",
      support: existing.support || "",
      logo: existing.logo || "",
      favicon: existing.favicon || "",
      logoWidth: existing.logoWidth || 34,
      logoHeight: existing.logoHeight || 34,
      logoOffsetX: existing.logoOffsetX || 0,
      logoOffsetY: existing.logoOffsetY || 0,
      logoPosition: existing.logoPosition || "left",
      [kind]: assetUrl,
      ...(kind === "logo" ? { favicon: assetUrl } : {}),
    };
    await Setting.updateOne(
      { key: "brand" },
      { value: nextBrand },
      { upsert: true },
    );
    await audit(req, `brand ${kind} updated`, "brand");
    res.json({
      url: assetUrl,
      brand: nextBrand,
      publicSettings: await buildPublicSettingsPayload(),
    });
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
  let value = parser.parse(req.body.value);
  if (key === "brand" && value && typeof value === "object") {
    value = {
      ...value,
      favicon: value.logo || "",
    };
  }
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
  res.json({
    success: true,
    value,
    publicSettings: await buildPublicSettingsPayload(),
  });
});
