import express from "express";
import helmet from "helmet";
import cors from "cors";
import cookieParser from "cookie-parser";
import { rateLimit } from "express-rate-limit";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { env } from "./config.js";
import { auth, admin, allowedOrigin, errorHandler, fail } from "./security.js";
import { authRouter } from "./routes/auth.js";
import { userRouter } from "./routes/users.js";
import { chatRouter } from "./routes/chat.js";
import { mediaRouter } from "./routes/media.js";
import { callRouter } from "./routes/calls.js";
import {
  adminRouter,
  buildDynamicManifest,
  publicRouter,
} from "./routes/admin.js";
import { Setting } from "./models.js";
import mongoose from "mongoose";

const app = express();
app.set("trust proxy", env.TRUST_PROXY);
app.disable("x-powered-by");
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: [
          "'self'",
          "data:",
          "blob:",
          "https:",
          "https://res.cloudinary.com",
          "https://api.cloudinary.com",
        ],
        mediaSrc: [
          "'self'",
          "blob:",
          "https://res.cloudinary.com",
          "https://api.cloudinary.com",
        ],
        connectSrc: [
          "'self'",
          "wss:",
          "https://api.cloudinary.com",
          "https://res.cloudinary.com",
        ],
        upgradeInsecureRequests: env.NODE_ENV === "production" ? [] : null,
      },
    },
  }),
);
app.use((_req, res, next) => {
  res.setHeader(
    "Permissions-Policy",
    "display-capture=(self), camera=(self), microphone=(self)",
  );
  next();
});
app.use(
  cors((req, callback) =>
    callback(null, {
      origin: allowedOrigin(req.get("origin"), req),
      credentials: true,
    }),
  ),
);
app.use(express.json({ limit: "128kb" }), cookieParser());
app.use(
  "/api",
  rateLimit({
    windowMs: 60_000,
    limit: 180,
    standardHeaders: "draft-7",
    legacyHeaders: false,
  }),
);
app.use("/api", (req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (
    !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
    req.get("origin") &&
    !allowedOrigin(req.get("origin"), req)
  )
    fail(403, "Origin denied");
  next();
});
app.get("/api/health", (req, res) =>
  res.status(mongoose.connection.readyState === 1 ? 200 : 503).json({
    database:
      mongoose.connection.readyState === 1 ? "connected" : "unavailable",
  }),
);
app.get("/sitemap.xml", (req, res) => {
  const origin = new URL(env.CLIENT_URL).origin;
  const pages = [
    "/",
    "/features",
    "/about",
    "/security",
    "/contact",
    "/help",
    "/status",
    "/install",
    "/privacy",
    "/terms",
    "/guidelines",
    "/cookies",
    "/deletion",
  ];
  res
    .type("application/xml")
    .send(
      `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${pages.map((path) => `<url><loc>${origin}${path}</loc></url>`).join("")}</urlset>`,
    );
});
app.use(
  "/api/public",
  rateLimit({ windowMs: 60_000, limit: 180 }),
  publicRouter,
);
app.use("/api/auth", authRouter);
app.use("/api/admin", auth, admin, adminRouter);
app.use("/api", auth, async (req, res, next) => {
  if (
    req.user.role !== "admin" &&
    (await Setting.findOne({ key: "maintenance" }))?.value?.enabled
  )
    fail(503, "Maintenance in progress");
  next();
});
app.use("/api/users", userRouter);
app.use("/api/chat", chatRouter);
app.use("/api/media", mediaRouter);
app.use("/api/calls", callRouter);
app.use("/api", (req, res) =>
  res.status(404).json({ error: "Endpoint not found" }),
);
app.get("/manifest.webmanifest", async (_req, res) => {
  const manifest = await buildDynamicManifest();
  res.set("Content-Type", "application/manifest+json; charset=utf-8");
  res.set("Cache-Control", "no-cache");
  res.json(manifest);
});
if (env.NODE_ENV !== "test") {
  const dist = fileURLToPath(new URL("../../client/dist", import.meta.url));
  if (fs.existsSync(path.join(dist, "index.html"))) {
    app.use(express.static(dist));
    app.get(/.*/, (req, res) => {
      if (
        /^\/(app|admin|login|register|verify|forgot|reset|invite)(\/|$)/.test(
          req.path,
        )
      )
        res.set("X-Robots-Tag", "noindex, nofollow");
      res.sendFile(path.join(dist, "index.html"));
    });
  } else if (env.NODE_ENV === "production") {
    console.warn("client/dist/index.html not found; run npm run build");
  }
}
app.use(errorHandler);
export default app;
