import { isNativeAndroidApp, request } from "../store";

export const appVersion = __APP_VERSION__;

let pendingNativeUpdate = null;

export function getPendingNativeUpdate() {
  return pendingNativeUpdate;
}

export async function getAppRegistration() {
  if (!("serviceWorker" in navigator)) return null;
  return navigator.serviceWorker.getRegistration();
}

export async function getApkBuildLabel() {
  if (!isNativeAndroidApp()) return appVersion;
  try {
    const info =
      await window.Capacitor?.Plugins?.CallBridge?.getAppInfo?.();
    if (info?.versionName) {
      return info.otaVersion
        ? `${info.versionName} (OTA ${info.otaVersion.slice(0, 7)})`
        : String(info.versionName);
    }
  } catch {}
  return appVersion;
}

export async function checkAppUpdate() {
  if (isNativeAndroidApp()) {
    const bridge = window.Capacitor?.Plugins?.CallBridge;
    try {
      const [info, otaRes, apkMeta] = await Promise.all([
        bridge?.getAppInfo?.().catch(() => null),
        bridge?.checkWebUpdate?.().catch(() => null),
        request("get", "/public/apk?meta=1").catch(() => null),
      ]);
      if (otaRes?.updated) {
        pendingNativeUpdate = { kind: "ota", version: otaRes.version };
        return "ready";
      }
      const installedCode = Number(info?.versionCode || 0);
      const remoteCode = Number(apkMeta?.versionCode || 0);
      if (apkMeta?.ready && remoteCode > installedCode && remoteCode > 0) {
        pendingNativeUpdate = {
          kind: "apk",
          version: apkMeta.versionName || String(remoteCode),
          url: apkMeta.downloadUrl,
        };
        return "ready";
      }
      pendingNativeUpdate = null;
      return "current";
    } catch {
      return "failed";
    }
  }

  const registration = await getAppRegistration();
  if (!registration) return "unavailable";
  if (registration.waiting) return "ready";
  await registration.update();
  const worker = registration.installing;
  if (worker) {
    await new Promise((resolve) => {
      const finish = () => {
        if (["installed", "activated", "redundant"].includes(worker.state)) {
          clearTimeout(timer);
          worker.removeEventListener("statechange", finish);
          resolve();
        }
      };
      const timer = setTimeout(() => {
        worker.removeEventListener("statechange", finish);
        resolve();
      }, 15000);
      worker.addEventListener("statechange", finish);
      finish();
    });
  }
  return registration.waiting ? "ready" : worker?.state === "redundant" ? "failed" : "current";
}

export async function applyAppUpdate() {
  if (isNativeAndroidApp()) {
    const bridge = window.Capacitor?.Plugins?.CallBridge;
    if (!bridge) return false;
    if (!pendingNativeUpdate) {
      await checkAppUpdate();
    }
    if (pendingNativeUpdate?.kind === "ota") {
      const res = await bridge.applyWebUpdate?.();
      pendingNativeUpdate = null;
      return Boolean(res?.applied);
    }
    if (pendingNativeUpdate?.kind === "apk") {
      const url = pendingNativeUpdate.url;
      const res = await bridge.downloadAndInstallApk?.({ url });
      if (res?.needsInstallPermission) return "needs-permission";
      return true;
    }
    const otaRes = await bridge.applyWebUpdate?.().catch(() => null);
    if (otaRes?.applied) return true;
    return false;
  }

  const registration = await getAppRegistration();
  if (!registration?.waiting) return false;
  const worker = registration.waiting;
  await new Promise((resolve, reject) => {
    const changed = () => {
      clearTimeout(timer);
      navigator.serviceWorker.removeEventListener("controllerchange", changed);
      resolve();
    };
    const timer = setTimeout(() => {
      navigator.serviceWorker.removeEventListener("controllerchange", changed);
      reject(new Error("Update activation timed out"));
    }, 15000);
    navigator.serviceWorker.addEventListener("controllerchange", changed);
    worker.postMessage({ type: "SKIP_WAITING" });
  });
  window.location.reload();
  return true;
}
