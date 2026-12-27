import { env } from "../config.js";

const MAX_MEMORY_KEYS = 2000;
const memoryStore = new Map();

let redisClient = null;
let redisReady = false;
let redisInitPromise = null;

async function getRedis() {
  if (!env.REDIS_URL || env.NODE_ENV === "test") return null;
  if (redisReady && redisClient) return redisClient;
  if (redisInitPromise) return redisInitPromise;
  redisInitPromise = (async () => {
    try {
      const { createClient } = await import("redis");
      const client = createClient({
        url: env.REDIS_URL,
        socket: {
          reconnectStrategy: (retries) => Math.min(retries * 250, 5000),
          connectTimeout: 4000,
        },
      });
      client.on("ready", () => {
        redisReady = true;
      });
      client.on("error", () => {
        redisReady = false;
      });
      client.on("end", () => {
        redisReady = false;
      });
      await client.connect();
      redisClient = client;
      redisReady = true;
      return client;
    } catch {
      redisReady = false;
      return null;
    } finally {
      redisInitPromise = null;
    }
  })();
  return redisInitPromise;
}

if (env.REDIS_URL && env.NODE_ENV !== "test") {
  getRedis().catch(() => {});
}

function pruneMemoryIfNeeded() {
  if (memoryStore.size < MAX_MEMORY_KEYS) return;
  const oldestKey = memoryStore.keys().next().value;
  if (oldestKey !== undefined) memoryStore.delete(oldestKey);
}

export async function cacheGet(key) {
  if (env.NODE_ENV === "test") return null;
  try {
    const client = await getRedis();
    if (client && redisReady) {
      const raw = await client.get(key);
      return raw ? JSON.parse(raw) : null;
    }
  } catch {}
  const entry = memoryStore.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    memoryStore.delete(key);
    return null;
  }
  return entry.value;
}

export async function cacheSet(key, value, ttlSeconds = 20) {
  if (env.NODE_ENV === "test") return;
  const ttl = Math.max(1, Number(ttlSeconds) || 20);
  pruneMemoryIfNeeded();
  memoryStore.set(key, {
    value,
    expiresAt: Date.now() + ttl * 1000,
  });
  try {
    const client = await getRedis();
    if (client && redisReady) {
      await client.set(key, JSON.stringify(value), { EX: ttl });
    }
  } catch {}
}

export async function cacheDel(...keys) {
  const flat = keys.flat().filter(Boolean);
  if (!flat.length) return;
  for (const key of flat) memoryStore.delete(key);
  if (env.NODE_ENV === "test") return;
  try {
    const client = await getRedis();
    if (client && redisReady) {
      await client.del(flat);
    }
  } catch {}
}

export async function cacheWrap(key, ttlSeconds, loader) {
  const hit = await cacheGet(key);
  if (hit !== null && hit !== undefined) return hit;
  const fresh = await loader();
  if (fresh !== undefined) {
    await cacheSet(key, fresh, ttlSeconds);
  }
  return fresh;
}

export const convsCacheKey = (userId) => `kit:convs:${String(userId)}`;
export const callsCacheKey = (userId) => `kit:calls:${String(userId)}`;

export function invalidateUserConversations(userIds = []) {
  return cacheDel(userIds.filter(Boolean).map(convsCacheKey));
}

export function invalidateUserCalls(userIds = []) {
  return cacheDel(userIds.filter(Boolean).map(callsCacheKey));
}

export async function invalidateConversationCaches(MemberModel, conversationId) {
  if (!conversationId) return;
  try {
    const userIds = await MemberModel.find({
      conversation: conversationId,
      deleted: { $ne: true },
    }).distinct("user");
    await invalidateUserConversations(userIds);
  } catch {}
}
