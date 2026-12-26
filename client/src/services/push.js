import { isNativeAndroidApp, request } from "../store";

const DISABLED_KEY = "kit-push-disabled";
const NATIVE_GRANTED_KEY = "kit-native-notif-granted";

let nativeGrantedCache = (() => {
  try {
    return localStorage.getItem(NATIVE_GRANTED_KEY) === "1";
  } catch {
    return false;
  }
})();

export function pushSupported() {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

export function notificationSupported() {
  if (isNativeAndroidApp()) return true;
  return typeof window !== "undefined" && "Notification" in window;
}

export async function refreshNativeNotificationStatus() {
  if (!isNativeAndroidApp()) {
    return {
      supported: notificationSupported(),
      granted:
        typeof window !== "undefined" &&
        "Notification" in window &&
        Notification.permission === "granted",
      enabled: isBrowserNotificationsEnabled(),
    };
  }
  try {
    const status =
      await window.Capacitor?.Plugins?.CallBridge?.getNotificationStatus?.();
    if (status && typeof status.granted === "boolean") {
      nativeGrantedCache = status.granted;
      try {
        localStorage.setItem(NATIVE_GRANTED_KEY, status.granted ? "1" : "0");
      } catch {}
      return {
        ...status,
        enabled:
          Boolean(status.enabled ?? status.granted) &&
          localStorage.getItem(DISABLED_KEY) !== "1",
      };
    }
  } catch {}
  return {
    supported: true,
    granted: nativeGrantedCache,
    enabled: nativeGrantedCache && localStorage.getItem(DISABLED_KEY) !== "1",
  };
}

export function isBrowserNotificationsEnabled() {
  try {
    if (localStorage.getItem(DISABLED_KEY) === "1") return false;
  } catch {}
  if (isNativeAndroidApp()) return nativeGrantedCache;
  return notificationSupported() && Notification.permission === "granted";
}

let activePushSubscription = null;

export function hasActivePushSubscription() {
  return Boolean(activePushSubscription) && isBrowserNotificationsEnabled();
}

export async function showLocalNotification(title, options = {}) {
  if (!isBrowserNotificationsEnabled()) return;
  try {
    if (isNativeAndroidApp()) {
      await window.Capacitor?.Plugins?.CallBridge?.showNotification?.({
        title: title || "Keep in Touch",
        body: options.body || "",
        tag: options.tag || "",
        link: options.data?.link || "/app/chats",
      });
      return;
    }
    if ("serviceWorker" in navigator) {
      const registration = await navigator.serviceWorker.getRegistration();
      if (registration?.active) {
        await registration.showNotification(title, {
          icon: "/icon-192.png",
          badge: "/icon-192.png",
          ...options,
        });
        return;
      }
    }
    const note = new Notification(title, {
      icon: "/icon-192.png",
      ...options,
    });
    if (options.data?.link) {
      note.onclick = () => {
        window.focus();
        note.close();
      };
    }
  } catch {}
}

export async function disablePushSubscription() {
  localStorage.setItem(DISABLED_KEY, "1");
  if (isNativeAndroidApp()) {
    await window.Capacitor?.Plugins?.CallBridge?.setNotificationsEnabled?.({
      enabled: false,
    }).catch(() => {});
  }
  let endpoint;
  if (
    !isNativeAndroidApp() &&
    "serviceWorker" in navigator &&
    "PushManager" in window
  ) {
    const registration = await navigator.serviceWorker
      .getRegistration()
      .catch(() => null);
    const subscription = await registration?.pushManager
      ?.getSubscription()
      .catch(() => null);
    if (subscription) {
      endpoint = subscription.endpoint;
      await subscription.unsubscribe().catch(() => {});
    }
  }
  activePushSubscription = null;
  await request("delete", "/users/push", endpoint ? { endpoint } : {}).catch(
    () => {},
  );
}

export async function syncPushSubscription(askPermission = false) {
  if (isNativeAndroidApp()) {
    const bridge = window.Capacitor?.Plugins?.CallBridge;
    const status = await bridge?.getNotificationStatus?.();
    let granted = Boolean(status?.granted);
    if (!granted && askPermission) {
      const requested = await bridge?.requestNotificationPermission?.();
      granted = Boolean(requested?.granted);
      if (!granted && requested?.blocked) {
        nativeGrantedCache = false;
        try {
          localStorage.setItem(NATIVE_GRANTED_KEY, "0");
        } catch {}
        await bridge?.openNotificationSettings?.().catch(() => {});
        throw new Error(
          "Allow notifications for Keep in Touch in Android Settings, then try again.",
        );
      }
    }
    nativeGrantedCache = granted;
    try {
      localStorage.setItem(NATIVE_GRANTED_KEY, granted ? "1" : "0");
    } catch {}
    if (!granted) {
      throw new Error("Notification permission was not granted");
    }
    localStorage.removeItem(DISABLED_KEY);
    await bridge?.setNotificationsEnabled?.({ enabled: true }).catch(() => {});
    return { mode: "native", subscription: null };
  }
  if (!notificationSupported())
    throw new Error("Notifications are unavailable in this browser");
  let permission = Notification.permission;
  if (permission === "default" && askPermission)
    permission = await Notification.requestPermission();
  if (permission !== "granted")
    throw new Error("Notification permission was not granted");
  localStorage.removeItem(DISABLED_KEY);
  if (!pushSupported()) return { mode: "local", subscription: null };
  const { key } = await request("get", "/users/push-key");
  const cleanKey = (key || "").trim().replace(/^["']|["']$/g, "");
  if (!cleanKey) return { mode: "local", subscription: null };
  const bytes = Uint8Array.from(
    atob(
      cleanKey.replace(/-/g, "+").replace(/_/g, "/") +
        "=".repeat((4 - (cleanKey.length % 4)) % 4),
    ),
    (value) => value.charCodeAt(0),
  );
  const registration = await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  if (subscription) {
    const existingKey = subscription.options?.applicationServerKey
      ? new Uint8Array(subscription.options.applicationServerKey)
      : null;
    const mismatch =
      existingKey &&
      (existingKey.length !== bytes.length ||
        existingKey.some((byte, index) => byte !== bytes[index]));
    if (mismatch) {
      await subscription.unsubscribe().catch(() => {});
      subscription = null;
    }
  }
  if (!subscription) {
    try {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: bytes,
      });
    } catch (err) {
      if (
        err?.name === "AbortError" ||
        /push service error/i.test(err?.message || "")
      ) {
        activePushSubscription = null;
        return {
          mode: "local",
          subscription: null,
          reason:
            "Browser notifications are enabled while the app is open or in a background tab. Closed-app Web Push was blocked by this browser or network (for example Incognito mode, Brave without Google push services enabled, or blocked FCM).",
        };
      }
      throw err;
    }
  }
  await request("post", "/users/push", subscription.toJSON());
  activePushSubscription = subscription;
  return { mode: "push", subscription };
}
