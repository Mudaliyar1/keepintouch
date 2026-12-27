import "dotenv/config";
import { z } from "zod";

const required = z.string().min(1);
const secret = z.string().min(32);
export const env = z
  .object({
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
  })
  .parse(process.env);

if (
  new Set([env.JWT_ACCESS_SECRET, env.JWT_REFRESH_SECRET, env.OTP_HASH_SECRET])
    .size !== 3
)
  throw new Error("Use distinct authentication secrets");
if (env.TURN_URLS && !env.TURN_SHARED_SECRET)
  throw new Error("TURN_SHARED_SECRET is required with TURN_URLS");
if (env.NODE_ENV === "production" && !env.CLIENT_URL.startsWith("https://"))
  throw new Error("Production requires HTTPS");
