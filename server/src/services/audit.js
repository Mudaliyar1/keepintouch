import { Audit } from "../models.js";

export function getClientIp(req) {
  const cfIp = String(req?.headers?.["cf-connecting-ip"] || "").trim();
  const trueClientIp = String(req?.headers?.["true-client-ip"] || "").trim();
  const xRealIp = String(req?.headers?.["x-real-ip"] || "").trim();
  const forwarded = String(req?.headers?.["x-forwarded-for"] || "")
    .split(",")[0]
    .trim();
  const raw =
    cfIp ||
    trueClientIp ||
    xRealIp ||
    forwarded ||
    req?.ip ||
    req?.socket?.remoteAddress ||
    req?.connection?.remoteAddress ||
    "";
  let cleaned = raw.replace(/^::ffff:/i, "").trim();
  if (cleaned === "::1") cleaned = "127.0.0.1";
  return cleaned.slice(0, 64) || "unknown";
}

function inferAuditCategory(action = "") {
  const text = String(action).toLowerCase();
  if (
    /(login|logout|register|verified|session revoked)/.test(text)
  )
    return "auth";
  if (
    /(username changed|email changed|phone changed|password|profile updated|preferences updated|account deleted)/.test(
      text,
    )
  )
    return "account";
  if (
    /(suspended|banned|active|revoke|permanent delete|report|warning|restriction)/.test(
      text,
    )
  )
    return "moderation";
  if (/(configuration|brand)/.test(text)) return "settings";
  return "admin";
}

export async function recordAudit({
  req,
  actor,
  action,
  target = "",
  reason = "",
  category,
}) {
  try {
    const actorId = actor || req?.user?.id;
    if (!actorId) return null;
    return await Audit.create({
      actor: actorId,
      category: category || inferAuditCategory(action),
      action,
      target: String(target ?? ""),
      reason: String(reason ?? ""),
      ip: getClientIp(req),
    });
  } catch {
    return null;
  }
}
