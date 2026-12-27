const DB_NAME = "kit-local-cache";
const STORE_NAME = "kv";
const DB_VERSION = 1;

const memoryCache = new Map();
let dbPromise = null;

function getDb() {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

const fullKey = (userId, key) => `u:${String(userId || "anon")}:${String(key)}`;

export async function readCachedValue(userId, key) {
  if (!userId || !key) return null;
  const fk = fullKey(userId, key);
  if (memoryCache.has(fk)) return memoryCache.get(fk);
  const db = await getDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(fk);
      req.onsuccess = () => {
        const val = req.result ?? null;
        if (val !== null) memoryCache.set(fk, val);
        resolve(val);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function writeCachedValue(userId, key, value) {
  if (!userId || !key || value === undefined) return;
  const fk = fullKey(userId, key);
  memoryCache.set(fk, value);
  if (memoryCache.size > 200) {
    const first = memoryCache.keys().next().value;
    if (first !== undefined) memoryCache.delete(first);
  }
  const db = await getDb();
  if (!db) return;
  try {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(value, fk);
  } catch {}
}

export async function clearUserCache(userId) {
  const prefix = `u:${String(userId || "anon")}:`;
  for (const k of memoryCache.keys()) {
    if (k.startsWith(prefix)) memoryCache.delete(k);
  }
  const db = await getDb();
  if (!db) return;
  try {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAllKeys();
    req.onsuccess = () => {
      for (const k of req.result || []) {
        if (typeof k === "string" && k.startsWith(prefix)) {
          store.delete(k);
        }
      }
    };
  } catch {}
}
