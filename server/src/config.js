import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { z } from "zod";

const configDir = path.dirname(fileURLToPath(import.meta.url));
const serverEnvPath = path.resolve(configDir, "../.env");
const rootEnvPath = path.resolve(configDir, "../../.env");
const envFiles = [serverEnvPath, rootEnvPath].filter((filePath) =>
  fs.existsSync(filePath),
);
for (const filePath of envFiles) {
  dotenv.config({ path: filePath, override: false });
}

const required = z.string().min(1);
const secret = z.string().min(32);
const schema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  MONGODB_URI: required,
  CLIENT_URL: z.string().url(),
  SERVER_URL: z.string().url(),
  JWT_ACCESS_SECRET: secret,
  JWT_REFRESH_SECRET: secret,
  OTP_HASH_SECRET: secret,
  CLOUDINARY_CLOUD_NAME: required,
  CLOUDINARY_API_KEY: required,
  CLOUDINARY_API_SECRET: required,
  BREVO_API_KEY: required,
  BREVO_SENDER_EMAIL: z.string().email(),
  BREVO_SENDER_NAME: z.string().default("Keep in Touch"),
  STUN_URLS: z.string().default(""),
  TURN_URLS: z.string().default(""),
  TURN_SHARED_SECRET: z.string().default(""),
  VAPID_PUBLIC_KEY: z.string().default(""),
  VAPID_PRIVATE_KEY: z.string().default(""),
  VAPID_SUBJECT: z.string().default(""),
  MAX_UPLOAD_MB: z.coerce.number().int().positive().max(100).default(50),
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  REDIS_URL: z.string().default(""),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  const details = parsed.error.issues
    .map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`)
    .join("; ");
  const hint =
    envFiles.length === 0
      ? `No .env file found. Copy server/.env.example to ${serverEnvPath} and fill in your credentials.`
      : `Loaded ${envFiles.join(", ")} but required variables are missing or invalid.`;
  throw new Error(`Invalid environment configuration (${hint}) -> ${details}`);
}

export const env = parsed.data;

if (
  new Set([env.JWT_ACCESS_SECRET, env.JWT_REFRESH_SECRET, env.OTP_HASH_SECRET])
    .size !== 3
)
  throw new Error("Use distinct authentication secrets");
if (env.TURN_URLS && !env.TURN_SHARED_SECRET)
  throw new Error("TURN_SHARED_SECRET is required with TURN_URLS");
if (env.NODE_ENV === "production" && !env.CLIENT_URL.startsWith("https://"))
  throw new Error("Production requires HTTPS");
