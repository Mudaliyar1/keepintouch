import { configureStore, createSlice } from "@reduxjs/toolkit";
import { Capacitor } from "@capacitor/core";
import axios from "axios";
import { io } from "socket.io-client";
import { clearUserCache } from "./services/localCache";

const PWA_USER_KEY = "kit-pwa-user";
const PWA_REFRESH_KEY = "kit-pwa-refresh";
const SERVER_ORIGIN_KEY = "kit-server-origin";

export function isNativeAndroidApp() {
  if (typeof window === "undefined") return false;
  try {
    return Boolean(
      Capacitor?.isNativePlatform?.() ||
        window.Capacitor?.isNativePlatform?.(),
    );
  } catch {
    return Boolean(window.Capacitor?.isNativePlatform?.());
  }
}

export function isPwaStandalone() {
  if (typeof window === "undefined") return false;
  return (
    isNativeAndroidApp() ||
    window.matchMedia?.("(display-mode: standalone)")?.matches ||
    window.navigator.standalone === true
  );
}

export function readCachedPwaUser() {
  if (!isPwaStandalone()) return null;
  try {
    const raw = localStorage.getItem(PWA_USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeCachedPwaUser(user) {
  try {
    if (user && isPwaStandalone()) {
      localStorage.setItem(PWA_USER_KEY, JSON.stringify(user));
    } else if (!user) {
      localStorage.removeItem(PWA_USER_KEY);
    }
  } catch {}
}

function readCachedPwaRefresh() {
  if (!isPwaStandalone()) return "";
  try {
    return localStorage.getItem(PWA_REFRESH_KEY) || "";
  } catch {
    return "";
  }
}

function writeCachedPwaRefresh(refreshToken) {
  try {
    if (refreshToken && isPwaStandalone()) {
      localStorage.setItem(PWA_REFRESH_KEY, refreshToken);
    } else if (!refreshToken) {
      localStorage.removeItem(PWA_REFRESH_KEY);
    }
  } catch {}
}

function normalizeOrigin(raw = "") {
  const trimmed = String(raw || "").trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export function getApiOrigin() {
  try {
    const stored = normalizeOrigin(localStorage.getItem(SERVER_ORIGIN_KEY) || "");
    if (stored) return stored;
  } catch {}
  return normalizeOrigin(
    import.meta.env.VITE_SERVER_ORIGIN || import.meta.env.VITE_API_URL || "",
  );
}

function syncNativeAuthStore(accessToken, refreshToken, userObj, explicitOrigin) {
  if (!isNativeAndroidApp()) return;
  const originToSave = normalizeOrigin(explicitOrigin || getApiOrigin());
  try {
    window.Capacitor?.Plugins?.CallBridge?.saveAuth?.({
      ...(accessToken ? { accessToken } : {}),
      ...(refreshToken ? { refreshToken } : {}),
      ...(userObj ? { userJson: JSON.stringify(userObj) } : {}),
      ...(originToSave ? { serverOrigin: originToSave } : {}),
    }).catch(() => {});
  } catch {}
}

export async function restoreNativeAuthIfNeeded() {
  if (!isNativeAndroidApp()) return false;
  try {
    const saved =
      await window.Capacitor?.Plugins?.CallBridge?.loadAuth?.();
    if (saved?.serverOrigin) {
      const normalized = normalizeOrigin(saved.serverOrigin);
      if (normalized && !localStorage.getItem(SERVER_ORIGIN_KEY)) {
        applyRuntimeServerOrigin(normalized, false);
      }
    }
    if (!saved?.refreshToken) return false;
    let parsedUser = null;
    if (saved.userJson) {
      try {
        parsedUser = JSON.parse(saved.userJson);
      } catch {}
    }
    const localRt = readCachedPwaRefresh();
    if (!localRt || localRt !== saved.refreshToken) {
      writeCachedPwaRefresh(saved.refreshToken);
    }
    if (parsedUser && !readCachedPwaUser()) {
      writeCachedPwaUser(parsedUser);
    }
    if (!store.getState().user && parsedUser) {
      store.dispatch(offlineReady(parsedUser));
    }
    return true;
  } catch {
    return false;
  }
}

const initialCachedRefresh = readCachedPwaRefresh();
const initialCachedUser = initialCachedRefresh ? readCachedPwaUser() : null;

const slice = createSlice({
  name: "app",
  initialState: {
    user: initialCachedUser,
    token: null,
    ready: Boolean(initialCachedUser),
    theme: localStorage.getItem("kit-theme") || "system",
    toast: "",
    settings: {},
    localNotifications: [],
  },
  reducers: {
    session(state, action) {
      state.user = action.payload?.user || null;
      state.token = action.payload?.accessToken || null;
      state.ready = true;
      if (state.user) {
        state.theme = state.user.theme || "system";
        writeCachedPwaUser(state.user);
        if (action.payload?.refreshToken)
          writeCachedPwaRefresh(action.payload.refreshToken);
        syncNativeAuthStore(
          state.token,
          action.payload?.refreshToken || readCachedPwaRefresh(),
          state.user,
        );
      } else {
        writeCachedPwaUser(null);
        writeCachedPwaRefresh(null);
        if (isNativeAndroidApp()) {
          window.Capacitor?.Plugins?.CallBridge?.clearAuth?.().catch(() => {});
        }
      }
    },
    offlineReady(state, action) {
      if (!state.user && action.payload) state.user = action.payload;
      if (state.user) state.theme = state.user.theme || "system";
      state.ready = true;
    },
    profile(state, action) {
      state.user = action.payload;
      state.theme = action.payload.theme || "system";
      writeCachedPwaUser(action.payload);
    },
    theme(state, action) {
      state.theme = action.payload;
    },
    toast(state, action) {
      state.toast = action.payload
        ? typeof action.payload === "string"
          ? { title: action.payload }
          : action.payload
        : null;
    },
    settings(state, action) {
      state.settings = action.payload;
    },
    addLocalNotification(state, action) {
      const item = action.payload;
      if (!item?._id) return;
      if (state.localNotifications.some((row) => row._id === item._id)) return;
      state.localNotifications = [item, ...state.localNotifications].slice(
        0,
        30,
      );
    },
    markLocalNotificationsRead(state) {
      const now = new Date().toISOString();
      state.localNotifications = state.localNotifications.map((row) =>
        row.readAt ? row : { ...row, readAt: now },
      );
    },
    clearLocalNotifications(state) {
      state.localNotifications = [];
    },
    removeLocalNotification(state, action) {
      const targetId = action.payload;
      state.localNotifications = state.localNotifications.filter(
        (row) => row._id !== targetId,
      );
    },
  },
});

export const {
  session,
  offlineReady,
  profile,
  theme,
  toast,
  settings,
  addLocalNotification,
  markLocalNotificationsRead,
  clearLocalNotifications,
  removeLocalNotification,
} = slice.actions;
export const store = configureStore({ reducer: slice.reducer });
export const API_ORIGIN = getApiOrigin();
const SOCKET_ORIGIN = normalizeOrigin(
  import.meta.env.VITE_SOCKET_URL || API_ORIGIN,
);
export const api = axios.create({
  baseURL: `${API_ORIGIN}/api`,
  withCredentials: true,
});
export const socket = io(SOCKET_ORIGIN || undefined, {
  autoConnect: false,
  transports: ["websocket", "polling"],
  auth: (cb) => cb({ token: store.getState().token }),
});

function applyRuntimeServerOrigin(nextOrigin, persist = true) {
  const normalized = normalizeOrigin(nextOrigin);
  if (persist) {
    try {
      if (normalized) localStorage.setItem(SERVER_ORIGIN_KEY, normalized);
      else localStorage.removeItem(SERVER_ORIGIN_KEY);
    } catch {}
  }
  const effective = normalized || normalizeOrigin(import.meta.env.VITE_SERVER_ORIGIN || import.meta.env.VITE_API_URL || "");
  api.defaults.baseURL = `${effective}/api`;
  const socketTarget = effective || (typeof window !== "undefined" ? window.location.origin : "");
  if (socket.io && socketTarget && socket.io.uri !== socketTarget) {
    const wasConnected = socket.connected;
    socket.disconnect();
    socket.io.uri = socketTarget;
    if (wasConnected && store.getState().token) socket.connect();
  }
  if (isNativeAndroidApp() && effective) {
    window.Capacitor?.Plugins?.CallBridge?.setServerOrigin?.({
      origin: effective,
    }).catch(() => {});
  }
  return effective;
}

export function setServerOrigin(nextOrigin) {
  return applyRuntimeServerOrigin(nextOrigin, true);
}

let refreshPromise;
let lastRefreshed = 0;
export const lastRefreshAt = () => lastRefreshed;

export async function refresh() {
  const requestRefresh = () => {
    const pwa = isPwaStandalone();
    const apk = isNativeAndroidApp();
    const cachedRefresh = pwa ? readCachedPwaRefresh() : "";
    return api.post(
      "/auth/refresh",
      { pwa, apk, ...(cachedRefresh ? { refreshToken: cachedRefresh } : {}) },
      { skipRefresh: true, timeout: 45000 },
    );
  };
  if (!refreshPromise)
    refreshPromise = (
      navigator.locks
        ? navigator.locks.request("kit-refresh", requestRefresh)
        : requestRefresh()
    )
      .then(({ data }) => {
        lastRefreshed = Date.now();
        store.dispatch(session(data));
        return data;
      })
      .catch((error) => {
        const status = error?.response?.status;
        if (status === 401 || status === 403) {
          store.dispatch(session(null));
        } else if (!store.getState().ready) {
          store.dispatch(offlineReady(readCachedPwaUser()));
        }
        throw error;
      })
      .finally(() => {
        refreshPromise = null;
      });
  return refreshPromise;
}

api.interceptors.request.use((config) => {
  if (config.method === "get" && !config.timeout) config.timeout = 20000;
  const value = store.getState().token;
  if (value) config.headers.Authorization = `Bearer ${value}`;
  return config;
});
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const config = error.config;
    if (
      config &&
      navigator.onLine &&
      error.response?.status === 503 &&
      /starting/i.test(error.response?.data?.error || "") &&
      (config._startupRetries || 0) < 6
    ) {
      config._startupRetries = (config._startupRetries || 0) + 1;
      await new Promise((resolve) => setTimeout(resolve, 750));
      return api(config);
    }
    if (
      error.response?.status === 401 &&
      config &&
      !config.skipRefresh &&
      !config.retried &&
      !config.url.startsWith("/auth/")
    ) {
      config.retried = true;
      await refresh();
      return api(config);
    }
    throw error;
  },
);
export const errorText = (error) =>
  error?.response?.data?.error || error?.message || "Something went wrong";
export function showError(error) {
  store.dispatch(toast(errorText(error)));
}
export async function request(method, url, data, config) {
  return (await api({ method, url, data, ...config })).data;
}
export function emit(event, data) {
  if (!socket.connected)
    return Promise.reject(new Error("Connection unavailable"));
  return new Promise((resolve, reject) => {
    socket.timeout(12000).emit(event, data, (error, result) => {
      if (error || result?.error)
        reject(new Error(result?.error || "Connection unavailable"));
      else resolve(result?.data);
    });
  });
}
export function clearSession() {
  const prevUid = store.getState().user?._id;
  socket.disconnect();
  sessionStorage.removeItem("kit-invite");
  writeCachedPwaUser(null);
  writeCachedPwaRefresh(null);
  if (prevUid) clearUserCache(prevUid).catch(() => {});
  if (isNativeAndroidApp()) {
    window.Capacitor?.Plugins?.CallBridge?.clearAuth?.().catch(() => {});
  }
  window.dispatchEvent(new Event("kit-clear-avatar-cache"));
  store.dispatch(session(null));
}
