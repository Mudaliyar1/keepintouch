export const nameOf = (conversation) =>
  conversation?.peer?.name || conversation?.name || "Conversation";

export function firstNameOf(user) {
  return (user?.name || "there").trim().split(/\s+/)[0] || "there";
}

export function newClientId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function")
    return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export const timeOf = (value) =>
  value
    ? new Date(value).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";

export function datePillLabel(value) {
  if (!value) return "";
  const date = new Date(value);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const target = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const diffDays = Math.round((today - target) / 86400000);
  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  return date.toLocaleDateString([], {
    month: "short",
    day: "numeric",
    ...(date.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}),
  });
}

export function mergeMessage(previous, next) {
  const receipts = new Map();
  for (const receipt of [
    ...(previous?.receipts || []),
    ...(next.receipts || []),
  ]) {
    const uid = String(receipt.user);
    const old = receipts.get(uid);
    receipts.set(uid, {
      ...old,
      ...receipt,
      deliveredAt: receipt.deliveredAt || old?.deliveredAt,
      readAt: receipt.readAt || old?.readAt,
    });
  }
  const recipientCount =
    typeof next.recipientCount === "number"
      ? next.recipientCount
      : previous?.recipientCount;
  const recipientIds = Array.isArray(next.recipientIds)
    ? next.recipientIds
    : previous?.recipientIds;
  return {
    ...previous,
    ...next,
    ...(typeof recipientCount === "number" ? { recipientCount } : {}),
    ...(Array.isArray(recipientIds) ? { recipientIds } : {}),
    receipts: [...receipts.values()],
  };
}

export function mergeMessages(previous, incoming) {
  const rows = new Map(previous.map((row) => [row.clientId || row._id, row]));
  for (const row of incoming) {
    const key = row.clientId || row._id;
    rows.set(key, mergeMessage(rows.get(key), { ...row, state: undefined }));
  }
  return [...rows.values()].sort(
    (a, b) =>
      new Date(a.createdAt) - new Date(b.createdAt) ||
      String(a._id).localeCompare(String(b._id)),
  );
}

export function callSummary(call, userId) {
  const own = call.caller === userId;
  const seconds =
    call.answeredAt && call.endedAt
      ? Math.max(
          0,
          Math.floor(
            (new Date(call.endedAt) - new Date(call.answeredAt)) / 1000,
          ),
        )
      : 0;
  const duration =
    seconds >= 60
      ? `${Math.floor(seconds / 60)} min ${seconds % 60} sec`
      : `${seconds} sec`;
  const name = call.type === "video" ? "Video call" : "Voice call";
  const status =
    {
      ringing: own ? "Calling…" : "Incoming call",
      answered: "Call in progress",
      completed: duration,
      missed: own ? "No answer" : "Missed call",
      rejected: own ? "Declined" : "Call declined",
      cancelled: own ? "Cancelled" : "Call cancelled",
    }[call.status] || call.status;
  return { name, status, own };
}

export function avatarToneClass(seed = "") {
  let hash = 0;
  const str = String(seed);
  for (let i = 0; i < str.length; i += 1) {
    hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
  }
  return `avatar-tone-${hash % 5}`;
}

export const QUICK_EMOJIS = [
  "😊",
  "❤️",
  "😂",
  "👍",
  "🎉",
  "🙌",
  "✨",
  "👋",
  "😢",
  "😍",
  "🙏",
  "🔥",
];

export function formatMediaDuration(sec) {
  const safe = Number.isFinite(sec) && sec > 0 ? sec : 0;
  const mins = Math.floor(safe / 60);
  const rem = Math.floor(safe % 60);
  return `${mins}:${String(rem).padStart(2, "0")}`;
}

export function isVoiceMedia(media) {
  if (!media) return false;
  return (
    media.isVoiceNote === true ||
    media.kind === "audio" ||
    media.resourceType === "audio" ||
    media.category === "voice" ||
    Boolean(media.mime?.startsWith("audio/")) ||
    Boolean(media.mimeType?.startsWith("audio/")) ||
    /^(voice|audio)[-_]/i.test(media.filename || "")
  );
}

export function formatMessagePreview(message) {
  if (!message) return { text: "", kind: "empty" };
  if (message.deletedAt) return { text: "Message deleted", kind: "deleted" };
  if (message.text) return { text: message.text, kind: "text" };
  const media = message.media;
  if (media) {
    if (isVoiceMedia(media)) {
      return { text: "Sent a voice note", kind: "voice" };
    }
    if (media.mime?.startsWith("video/")) {
      return { text: "Sent a video", kind: "video" };
    }
    if (media.mime?.startsWith("image/")) {
      return { text: "Sent a photo", kind: "image" };
    }
    return { text: "Sent a document", kind: "file" };
  }
  return { text: "Attachment", kind: "file" };
}

export function isPdfMedia(media) {
  if (!media) return false;
  return (
    Boolean(media.mime?.toLowerCase().includes("pdf")) ||
    media.format?.toLowerCase() === "pdf" ||
    /\.pdf$/i.test(media.filename || "")
  );
}

export function isDocumentMedia(media) {
  if (!media) return false;
  if (isVoiceMedia(media)) return false;
  if (media.mime?.startsWith("image/")) return false;
  if (media.mime?.startsWith("video/")) return false;
  return true;
}

export function fileExtLabel(media) {
  if (isPdfMedia(media)) return "PDF";
  const fromName = (media?.filename || "").split(".").pop();
  if (fromName && fromName !== media?.filename && fromName.length <= 6) {
    return fromName.toUpperCase();
  }
  if (media?.format && media.format.length <= 6) {
    return media.format.toUpperCase();
  }
  return "FILE";
}

export function formatFileSize(bytes) {
  const safe = Number(bytes);
  if (!Number.isFinite(safe) || safe <= 0) return "";
  if (safe < 1024) return `${safe} B`;
  if (safe < 1024 * 1024) return `${(safe / 1024).toFixed(0)} KB`;
  if (safe < 1024 * 1024 * 1024) return `${(safe / (1024 * 1024)).toFixed(1)} MB`;
  return `${(safe / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

const MUTE_STORAGE_KEY = "kit_muted_until";
const unmutingInFlight = new Set();

export function readMuteMap() {
  try {
    const raw = localStorage.getItem(MUTE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function setConversationMuteUntil(convoId, value) {
  if (!convoId) return;
  try {
    const map = readMuteMap();
    if (value === null || value === undefined) delete map[convoId];
    else map[convoId] = value === "always" ? "always" : Number(value);
    localStorage.setItem(MUTE_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function getConversationMuteUntil(convoId) {
  if (!convoId) return null;
  const map = readMuteMap();
  return map[convoId] ?? null;
}

export function isConversationMutedById(convoId, serverMuted = false) {
  if (!convoId) return Boolean(serverMuted);
  const stored = getConversationMuteUntil(convoId);
  if (stored === "always") return true;
  if (stored !== null && stored !== undefined) {
    const ts = Number(stored);
    if (Number.isFinite(ts)) {
      if (Date.now() < ts) return true;
      // Expired: signal syncExpiredMutes asynchronously WITHOUT deleting before server PATCH completes
      if (typeof window !== "undefined") {
        setTimeout(() => {
          window.dispatchEvent(
            new CustomEvent("kit:mute-expired", { detail: { id: convoId } }),
          );
        }, 0);
      }
      return false;
    }
  }
  return Boolean(serverMuted);
}

export function isConversationMuted(conv) {
  return isConversationMutedById(conv?._id, conv?.settings?.muted);
}

export function formatMuteTooltip(convoId, serverMuted = false) {
  if (!isConversationMutedById(convoId, serverMuted)) return "";
  const stored = getConversationMuteUntil(convoId);
  const ts = stored !== "always" && stored !== null ? Number(stored) : NaN;
  if (Number.isFinite(ts) && Date.now() < ts) {
    const time = new Date(ts).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
    return `Muted until ${time}`;
  }
  return "Muted";
}

export function findExpiredMuteIds(conversations = []) {
  const map = readMuteMap();
  const now = Date.now();
  const expired = new Set();
  for (const [convoId, value] of Object.entries(map)) {
    if (value === "always") continue;
    const ts = Number(value);
    if (Number.isFinite(ts) && now >= ts) expired.add(convoId);
  }
  for (const conv of conversations) {
    if (!conv?._id) continue;
    const value = map[conv._id];
    if (value === "always" || value === undefined || value === null) continue;
    const ts = Number(value);
    if (Number.isFinite(ts) && now >= ts) expired.add(conv._id);
  }
  return [...expired];
}

export async function syncExpiredMutes({
  conversations = [],
  patchSetting,
  onUnmuted,
} = {}) {
  const expired = findExpiredMuteIds(conversations).filter(
    (id) => !unmutingInFlight.has(id),
  );
  if (!expired.length) return [];

  for (const convoId of expired) {
    unmutingInFlight.add(convoId);
    setConversationMuteUntil(convoId, null);
  }

  onUnmuted?.(expired);

  if (typeof patchSetting === "function") {
    await Promise.allSettled(
      expired.map((convoId) => patchSetting(convoId)),
    );
  }

  for (const convoId of expired) unmutingInFlight.delete(convoId);
  return expired;
}

export const REACTION_EMOJIS = ["❤️", "👍", "😂", "🎉", "😢"];
