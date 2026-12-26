import { api } from "./store";

const STORAGE_KEY = "kit-pfp-cache-v1";
const MAX_ENTRIES = 80;
const EXPIRY_MARGIN_MS = 120_000;

/**
 * In-memory LRU-backed store of avatar media entries:
 * { url?: string, expiresAt?: number, thumb?: string, usedAt: number }
 */
const cache = new Map();
const inflight = new Map();
const warming = new Set();

function hydrateFromStorage() {
  if (typeof localStorage === "undefined") return;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return;
    const now = Date.now();
    for (const [id, entry] of Object.entries(parsed)) {
      if (!entry || typeof entry !== "object") continue;
      const validThumb = typeof entry.thumb === "string" && entry.thumb.startsWith("data:image/");
      const validUrl =
        typeof entry.url === "string" &&
        (!entry.expiresAt || entry.expiresAt > now + EXPIRY_MARGIN_MS);
      if (validThumb || validUrl) {
        cache.set(id, {
          ...(validUrl ? { url: entry.url, expiresAt: entry.expiresAt } : {}),
          ...(validThumb ? { thumb: entry.thumb } : {}),
          usedAt: Number(entry.usedAt) || now,
        });
      }
    }
  } catch {}
}

let persistTimer = null;
function schedulePersist() {
  if (typeof localStorage === "undefined") return;
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    try {
      const sorted = [...cache.entries()]
        .sort((a, b) => (b[1].usedAt || 0) - (a[1].usedAt || 0))
        .slice(0, MAX_ENTRIES);
      if (cache.size > MAX_ENTRIES) {
        const keep = new Set(sorted.map(([k]) => k));
        for (const key of cache.keys()) {
          if (!keep.has(key)) cache.delete(key);
        }
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(sorted)));
    } catch {
      // If storage quota is tight, strip thumbnails down to half and retry once
      try {
        const trimmed = [...cache.entries()]
          .sort((a, b) => (b[1].usedAt || 0) - (a[1].usedAt || 0))
          .slice(0, Math.floor(MAX_ENTRIES / 2));
        localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(trimmed)));
      } catch {}
    }
  }, 180);
}

hydrateFromStorage();

function hasValidUrl(entry) {
  return Boolean(
    entry?.url &&
      (!entry.expiresAt || entry.expiresAt > Date.now() + EXPIRY_MARGIN_MS),
  );
}

export function getCachedAvatarSync(mediaId) {
  if (!mediaId) return "";
  const entry = cache.get(String(mediaId));
  if (!entry) return "";
  entry.usedAt = Date.now();
  if (entry.thumb) return entry.thumb;
  if (hasValidUrl(entry)) return entry.url;
  return "";
}

export function getCachedFullUrlSync(mediaId) {
  if (!mediaId) return "";
  const entry = cache.get(String(mediaId));
  if (!entry) return "";
  entry.usedAt = Date.now();
  return hasValidUrl(entry) ? entry.url : "";
}

function storeEntry(mediaId, patch) {
  const key = String(mediaId);
  const prev = cache.get(key) || {};
  const next = { ...prev, ...patch, usedAt: Date.now() };
  cache.set(key, next);
  schedulePersist();
  return next;
}

async function blobToThumbDataUrl(blob) {
  const maxDim = 160;
  let bitmap;
  try {
    bitmap = await createImageBitmap(blob);
  } catch {
    const objectUrl = URL.createObjectURL(blob);
    try {
      bitmap = await new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = objectUrl;
      });
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }
  const srcW = bitmap.width || 160;
  const srcH = bitmap.height || 160;
  const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
  const w = Math.max(1, Math.round(srcW * scale));
  const h = Math.max(1, Math.round(srcH * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";
  ctx.drawImage(bitmap, 0, 0, w, h);
  if (typeof bitmap.close === "function") bitmap.close();
  const webp = canvas.toDataURL("image/webp", 0.82);
  if (webp.startsWith("data:image/webp")) return webp;
  return canvas.toDataURL("image/jpeg", 0.82);
}

function warmAvatar(mediaId, url) {
  const key = String(mediaId);
  const entry = cache.get(key);
  if (!url || entry?.thumb || warming.has(key)) return;
  warming.add(key);
  // Pre-decode image into browser cache and try persisting a tiny offline thumbnail
  if (typeof Image !== "undefined") {
    const pre = new Image();
    pre.decoding = "async";
    pre.src = url;
  }
  fetch(url, { mode: "cors", credentials: "omit" })
    .then((res) => (res.ok ? res.blob() : null))
    .then((blob) => (blob && blob.type.startsWith("image/") ? blobToThumbDataUrl(blob) : ""))
    .then((thumb) => {
      if (thumb) storeEntry(key, { thumb });
    })
    .catch(() => {})
    .finally(() => warming.delete(key));
}

export async function resolveAvatarUrl(mediaId, { force = false, full = false } = {}) {
  if (!mediaId) return "";
  const key = String(mediaId);
  if (!force) {
    const cached = full ? getCachedFullUrlSync(key) : getCachedAvatarSync(key);
    if (cached) return cached;
  }
  if (!force && inflight.has(key)) {
    const result = await inflight.get(key);
    return full ? result.url : result.thumb || result.url;
  }
  const promise = api
    .get(`/media/${key}`)
    .then(({ data }) => {
      const entry = storeEntry(key, {
        url: data.url,
        expiresAt: data.expiresAt || Date.now() + 110_000,
      });
      warmAvatar(key, data.url);
      return entry;
    })
    .finally(() => {
      inflight.delete(key);
    });
  inflight.set(key, promise);
  const result = await promise;
  return full ? result.url : result.thumb || result.url;
}

export async function prefetchAvatars(mediaIds) {
  const missing = [];
  const seen = new Set();
  for (const id of mediaIds || []) {
    const key = id ? String(id) : "";
    if (!key || seen.has(key)) continue;
    seen.add(key);
    if (inflight.has(key)) continue;
    const entry = cache.get(key);
    if (entry?.thumb || hasValidUrl(entry)) {
      if (entry?.url && !entry?.thumb) warmAvatar(key, entry.url);
      continue;
    }
    missing.push(key);
  }
  if (!missing.length) return;
  for (let i = 0; i < missing.length; i += 60) {
    const batch = missing.slice(i, i + 60);
    try {
      const { data } = await api.post("/media/avatars", { ids: batch });
      const items = data?.items || {};
      for (const [id, info] of Object.entries(items)) {
        if (info?.url) {
          storeEntry(id, {
            url: info.url,
            expiresAt: info.expiresAt || Date.now() + 86_400_000,
          });
          warmAvatar(id, info.url);
        }
      }
    } catch {}
  }
}

export function invalidateAvatar(mediaId) {
  if (!mediaId) return;
  const key = String(mediaId);
  const prev = cache.get(key);
  if (prev?.thumb) {
    // Drop only url if url errored, or drop both if thumb errored
    cache.delete(key);
  } else {
    cache.delete(key);
  }
  schedulePersist();
}

export function clearAvatarCache() {
  cache.clear();
  inflight.clear();
  warming.clear();
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {}
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("kit-clear-avatar-cache", clearAvatarCache);
}
