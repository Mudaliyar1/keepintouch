import React, { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Navigate, Outlet, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { MotionConfig } from "framer-motion";
import { useRegisterSW } from "virtual:pwa-register/react";
import { X } from "lucide-react";
import {
  applyAppUpdate,
  checkAppUpdate,
  getPendingNativeUpdate,
} from "./services/appUpdates";
import "./updates.css";
import { Busy, Modal, ThemeManager, Toast } from "./components/common";
import {
  isConversationMutedById,
  syncExpiredMutes,
} from "./components/chat/chatUtils";
import { CallsProvider } from "./components/Calls";
import {
  PublicLayout,
  Home,
  Features,
  About,
  Security,
  Contact,
  Help,
  Install,
  Status,
  PolicyPage,
  SystemPage,
  PublicProfile,
} from "./pages/Public";
import { AuthPage, Invite } from "./pages/Auth";
import {
  WorkspaceLayout,
  Connections,
  CallHistory,
  NotificationsPage,
  Profile,
  UserSettings,
} from "./pages/Workspace";
const Chats = lazy(() =>
  import("./pages/Chats").then((module) => ({ default: module.Chats })),
);
const AdminLayout = lazy(() =>
  import("./pages/Admin").then((module) => ({ default: module.AdminLayout })),
);
const AdminOverview = lazy(() =>
  import("./pages/Admin").then((module) => ({ default: module.AdminOverview })),
);
const AdminModule = lazy(() =>
  import("./pages/Admin").then((module) => ({ default: module.AdminModule })),
);
import {
  clearSession,
  getApiOrigin,
  isNativeAndroidApp,
  isPwaStandalone,
  profile,
  refresh,
  restoreNativeAuthIfNeeded,
  session,
  socket,
  toast,
  request,
  emit,
  store,
  settings as updateSettings,
} from "./store";
import {
  hasActivePushSubscription,
  isBrowserNotificationsEnabled,
  refreshNativeNotificationStatus,
  showLocalNotification,
  syncPushSubscription,
} from "./services/push";

function Protected({ admin = false }) {
  const { ready, user } = useSelector((state) => state);
  if (!ready) return <Busy />;
  if (!user && !navigator.onLine) return <Navigate to="/offline" replace />;
  if (!user) return <Navigate to="/login" replace />;
  if (admin && user.role !== "admin") return <Navigate to="/denied" replace />;
  return <Outlet />;
}
function PublicOnlyRoute() {
  const { ready, user } = useSelector((state) => state);
  const location = useLocation();
  if (!ready) return <Busy />;
  if (user) {
    return (
      <Navigate
        to={user.role === "admin" ? "/admin" : "/app/chats"}
        replace
      />
    );
  }
  if (isNativeAndroidApp() && location.pathname === "/") {
    return <Navigate to="/login" replace />;
  }
  return <PublicLayout />;
}
function ServiceWorker() {
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_, reg) {
      if (isNativeAndroidApp()) {
        reg?.unregister().catch(() => {});
      }
    },
  });
  const [online, setOnline] = useState(navigator.onLine);
  const [dismissed, setDismissed] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [updateError, setUpdateError] = useState("");
  const [nativeUpdate, setNativeUpdate] = useState(() => getPendingNativeUpdate());
  const nativeApp = isNativeAndroidApp();
  const [pwa, setPwa] = useState(
    () =>
      nativeApp ||
      window.matchMedia("(display-mode: standalone)").matches ||
      navigator.standalone === true,
  );
  useEffect(() => {
    document.documentElement.classList.toggle("is-pwa-standalone", Boolean(pwa));
    const viewport = document.querySelector('meta[name="viewport"]');
    const original = viewport?.content;
    if (pwa && viewport) {
      viewport.content = "width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover, interactive-widget=resizes-content";
    }
    const editable = (target) => target instanceof Element &&
      Boolean(target.closest("input, textarea, [contenteditable='true'], [contenteditable='']"));
    const allowAdminWebsiteSelection = (target) =>
      !pwa &&
      !nativeApp &&
      target instanceof Element &&
      Boolean(target.closest(".admin-layout.admin-text-select"));
    const restrict = (event) => {
      if (!editable(event.target) && !allowAdminWebsiteSelection(event.target)) {
        event.preventDefault();
      }
    };
    document.addEventListener("selectstart", restrict);
    document.addEventListener("copy", restrict);
    document.addEventListener("cut", restrict);
    return () => {
      if (viewport && original) viewport.content = original;
      document.removeEventListener("selectstart", restrict);
      document.removeEventListener("copy", restrict);
      document.removeEventListener("cut", restrict);
    };
  }, [pwa, nativeApp]);
  useEffect(() => {
    const change = () => setOnline(navigator.onLine);
    const mode = window.matchMedia("(display-mode: standalone)");
    const modeChange = () =>
      setPwa(nativeApp || mode.matches || navigator.standalone === true);
    window.addEventListener("online", change);
    window.addEventListener("offline", change);
    mode.addEventListener("change", modeChange);
    return () => {
      window.removeEventListener("online", change);
      window.removeEventListener("offline", change);
      mode.removeEventListener("change", modeChange);
    };
  }, []);
  useEffect(() => {
    if (!nativeApp) return;
    // Remove any browser Service Worker & Workbox cache on native APK so updates load bundled assets consistently across all devices
    const purgeNativeSwCache = async () => {
      let hadController = Boolean(navigator.serviceWorker?.controller);
      if ("serviceWorker" in navigator) {
        try {
          const regs = await navigator.serviceWorker.getRegistrations();
          await Promise.all(regs.map((r) => r.unregister().catch(() => {})));
        } catch {}
      }
      if ("caches" in window) {
        try {
          const keys = await caches.keys();
          await Promise.all(keys.map((k) => caches.delete(k).catch(() => {})));
        } catch {}
      }
      if (hadController && !sessionStorage.getItem("kit-sw-purged")) {
        sessionStorage.setItem("kit-sw-purged", "1");
        window.location.reload();
      }
    };
    purgeNativeSwCache().catch(() => {});

    const syncNativeUpdates = () => {
      checkAppUpdate()
        .then((status) => {
          const pending = getPendingNativeUpdate();
          if (status === "ready" && pending) {
            setDismissed(false);
            setNativeUpdate(pending);
          }
        })
        .catch(() => {});
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") syncNativeUpdates();
    };
    syncNativeUpdates();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [nativeApp]);
  useEffect(() => {
    if (needRefresh) setDismissed(false);
  }, [needRefresh]);
  async function update() {
    if (updating) return;
    setUpdating(true);
    setUpdateError("");
    try {
      const result = await applyAppUpdate();
      if (!result && !nativeApp) await updateServiceWorker(true);
    } catch {
      setUpdateError("The update could not finish. Please try again.");
    } finally {
      setUpdating(false);
    }
  }
  const showNativePopup = nativeApp && Boolean(nativeUpdate) && !dismissed;
  return (
    <>
      {!online && (
        <div className="network-status" role="status">
          You’re offline. Messaging and calling need an internet connection.
        </div>
      )}
      {!nativeApp && needRefresh && !dismissed && (
        <div className="update-banner" role="status">
          <span className="update-banner-copy"><strong>{updateError ? "Update could not finish" : "Update available"}</strong><small>{updateError || "A newer version of Kit is ready."}</small></span>
          <button
            type="button"
            className="update-banner-action"
            disabled={updating}
            onClick={update}
          >
            {updating ? "Updating…" : "Update now"}
          </button>
          <button
            type="button"
            className="update-banner-close"
            onClick={() => setDismissed(true)}
            aria-label="Dismiss update notice"
          >
            <X size={15} />
          </button>
        </div>
      )}
      {showNativePopup && (
        <Modal
          title="New update available"
          close={() => setDismissed(true)}
        >
          <div className="install-dialog-copy">
            <p>
              {nativeUpdate?.kind === "apk"
                ? `A new version of Keep in Touch (v${nativeUpdate.version}) is available.`
                : "A newer version of Keep in Touch is ready to apply."}
            </p>
            {updateError && <p className="kit-form-error">{updateError}</p>}
            <div className="button-row">
              <button
                type="button"
                className="cream-pill-btn"
                disabled={updating}
                onClick={update}
              >
                {updating ? "Updating…" : "Update now"}
              </button>
              <button
                type="button"
                className="btn btn-outline kit-dark-outline"
                disabled={updating}
                onClick={() => setDismissed(true)}
              >
                Update later
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
function Runtime() {
  const dispatch = useDispatch();
  const token = useSelector((state) => state.token);
  const user = useSelector((state) => state.user);
  const settings = useSelector((state) => state.settings);
  const audio = useRef(null);
  const navigate = useNavigate();
  const location = useLocation();
  const locationPath = useRef(location.pathname);
  locationPath.current = location.pathname;
  useEffect(() => {
    restoreNativeAuthIfNeeded()
      .catch(() => false)
      .finally(() => {
        refresh().catch(() => {});
      });
    request("get", "/public/settings")
      .then((value) => dispatch(updateSettings(value)))
      .catch(() => {});
  }, []);
  useEffect(() => {
    document.documentElement.classList.toggle(
      "is-native-apk",
      isNativeAndroidApp(),
    );
    window.__kitHandleBack = () => {
      if (window.__kitMinimizeActiveCall?.()) return "handled";
      const path = window.location.pathname || "";
      if (
        path.startsWith("/app/") &&
        !["/app/chats", "/app/connections", "/app/calls"].includes(path)
      ) {
        if (path.startsWith("/app/chats/")) {
          navigate("/app/chats", { replace: true });
        } else if (window.history.length > 1) {
          window.history.back();
        } else {
          navigate("/app/chats", { replace: true });
        }
        return "handled";
      }
      return "minimize";
    };
    const onResumeRefresh = () => {
      if (document.visibilityState === "visible") {
        refreshNativeNotificationStatus().catch(() => {});
        if (isPwaStandalone()) refresh().catch(() => {});
      }
    };
    const onPermRefresh = () => {
      refreshNativeNotificationStatus().catch(() => {});
    };
    const onNativeNavigate = (event) => {
      const target = typeof event?.detail === "string" ? event.detail : "";
      if (target.startsWith("/app")) navigate(target);
    };
    document.addEventListener("visibilitychange", onResumeRefresh);
    window.addEventListener("online", onResumeRefresh);
    window.addEventListener("kit-native-permissions-updated", onPermRefresh);
    window.addEventListener("kit-navigate", onNativeNavigate);
    return () => {
      delete window.__kitHandleBack;
      document.removeEventListener("visibilitychange", onResumeRefresh);
      window.removeEventListener("online", onResumeRefresh);
      window.removeEventListener("kit-native-permissions-updated", onPermRefresh);
      window.removeEventListener("kit-navigate", onNativeNavigate);
    };
  }, []);
  useEffect(() => {
    refreshNativeNotificationStatus()
      .then((status) => {
        if (user?._id && (status?.enabled || isBrowserNotificationsEnabled())) {
          syncPushSubscription(false).catch(() => {});
        }
      })
      .catch(() => {});
  }, [user?._id]);
  useEffect(() => {
    const unlock = () => {
      if (!user || !window.AudioContext) return;
      audio.current ||= new AudioContext();
      if (audio.current.state === "suspended")
        audio.current.resume().catch(() => {});
    };
    document.addEventListener("pointerdown", unlock);
    return () => {
      document.removeEventListener("pointerdown", unlock);
      audio.current?.close().catch(() => {});
      audio.current = null;
    };
  }, [user?._id]);
  useEffect(() => {
    if (!token) {
      socket.disconnect();
      return;
    }
    if (socket.connected) socket.emit("auth:refresh", { token });
    else socket.connect();
    const timer = setInterval(() => refresh().catch(() => {}), 8 * 60000);
    return () => clearInterval(timer);
  }, [token]);
  useEffect(() => {
    const reconnectIfReady = () => {
      if (store.getState().token && !socket.connected && navigator.onLine)
        socket.connect();
    };
    window.addEventListener("online", reconnectIfReady);
    window.addEventListener("focus", reconnectIfReady);
    document.addEventListener("visibilitychange", reconnectIfReady);
    return () => {
      window.removeEventListener("online", reconnectIfReady);
      window.removeEventListener("focus", reconnectIfReady);
      document.removeEventListener("visibilitychange", reconnectIfReady);
      socket.disconnect();
    };
  }, []);
  useEffect(() => {
    const changed = (value) => dispatch(profile(value));
    const revoked = () => {
      clearSession();
      dispatch(toast("Your session was revoked"));
    };
    const error = (error) => {
      if (error.message === "Unauthorized")
        refresh()
          .then((data) => {
            if (data?.accessToken && !socket.connected) socket.connect();
          })
          .catch(() => {});
    };
    const disconnected = (reason) => {
      if (reason === "io server disconnect" && store.getState().token)
        refresh()
          .then((data) => {
            if (data?.accessToken && !socket.connected) socket.connect();
          })
          .catch(() => {});
    };
    const notify = (notice) => {
      if (notice.kind === "calls") return;
      const convoMatch = notice.link?.match(/^\/app\/chats\/([^/?#]+)/);
      if (convoMatch && isConversationMutedById(convoMatch[1], false)) return;
      if (
        !document.hidden &&
        notice.link &&
        locationPath.current === notice.link
      )
        return;
      if (document.hidden && !hasActivePushSubscription()) {
        showLocalNotification(notice.title, {
          body: notice.body,
          tag: notice.link || "kit-notice",
          renotify: true,
          data: { link: notice.link || "/app/chats" },
        });
      }
      dispatch(
        toast({
          title: notice.title,
          body: notice.body,
          link: notice.link,
          kind: notice.kind,
        }),
      );
      const context = audio.current;
      if (
        store.getState().user?.notifications?.sounds &&
        context?.state === "running"
      ) {
        const tone = context.createOscillator();
        const volume = context.createGain();
        tone.frequency.value = 660;
        volume.gain.setValueAtTime(0.035, context.currentTime);
        volume.gain.exponentialRampToValueAtTime(
          0.001,
          context.currentTime + 0.18,
        );
        tone.connect(volume).connect(context.destination);
        tone.start();
        tone.stop(context.currentTime + 0.19);
      }
    };
    const delivered = (message) => {
      if (message.sender?._id !== user?._id)
        emit("message:delivered", { id: message._id }).catch(() => {});
    };
    const pending = (messages, acknowledge) => {
      if (Array.isArray(messages) && typeof acknowledge === "function")
        acknowledge(true);
    };
    socket.on("profile", changed);
    socket.on("session:revoked", revoked);
    socket.on("connect_error", error);
    socket.on("disconnect", disconnected);
    const onMuteSync = () => {
      syncExpiredMutes({
        patchSetting: (convoId) =>
          api
            .patch(`/chat/${convoId}/settings`, {
              muted: false,
              mutedUntil: null,
            })
            .catch(() => {}),
      });
    };
    const onVisibility = () => {
      if (!document.hidden) onMuteSync();
    };
    onMuteSync();
    const muteTimer = setInterval(onMuteSync, 30_000);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("kit:mute-expired", onMuteSync);
    socket.on("notification", notify);
    if (user) socket.on("message", delivered);
    if (user) socket.on("message:pending", pending);
    return () => {
      clearInterval(muteTimer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("kit:mute-expired", onMuteSync);
      socket.off("profile", changed);
      socket.off("session:revoked", revoked);
      socket.off("connect_error", error);
      socket.off("disconnect", disconnected);
      socket.off("notification", notify);
      socket.off("message", delivered);
      socket.off("message:pending", pending);
    };
  }, [user?._id]);
  useEffect(() => {
    const titles = {
      "/": "Stay close, no matter the distance",
      "/features": "Features",
      "/about": "About us",
      "/security": "Security & privacy",
      "/contact": "Contact us",
      "/help": "Help center",
      "/status": "System status",
      "/install": "Install application",
      "/login": "Login",
      "/register": "Create account",
      "/privacy": "Privacy policy",
      "/terms": "Terms and conditions",
    };
    const name = settings.brand?.name?.trim() || "Kit";
    const page = location.pathname.startsWith("/app/chats")
      ? "Messages"
      : location.pathname
          .split("/")
          .filter(Boolean)
          .at(-1)
          ?.replaceAll("-", " ");
    document.title = `${(location.pathname === "/" && settings.metadata?.title) || titles[location.pathname] || page || "Home"} | ${name}`;
    const description =
      settings.metadata?.description ||
      `${name} brings your conversations, calls and the people you care about together.`;
    for (const [attribute, key, content] of [
      ["name", "description", description],
      ["property", "og:title", document.title],
      ["property", "og:description", description],
      ["property", "og:url", window.location.origin + location.pathname],
      ["property", "og:type", "website"],
    ]) {
      let node = document.querySelector(`meta[${attribute}="${key}"]`);
      if (!node) {
        node = document.createElement("meta");
        node.setAttribute(attribute, key);
        document.head.append(node);
      }
      node.content = content;
    }
    let canonical = document.querySelector('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement("link");
      canonical.rel = "canonical";
      document.head.append(canonical);
    }
    canonical.href = window.location.origin + location.pathname;
    const brandLogo = settings.brand?.logo || settings.brand?.favicon || "";
    const hasCustomLogo = Boolean(brandLogo && brandLogo !== "/mark.svg");
    const baseOrigin = getApiOrigin();
    const logoTag = hasCustomLogo
      ? encodeURIComponent(brandLogo.slice(-24))
      : "default";
    const iconEl = document.querySelector('link[rel="icon"]');
    if (iconEl) {
      iconEl.removeAttribute("type");
      iconEl.href = hasCustomLogo
        ? `${baseOrigin}/api/public/brand-icon/64?favicon=1&v=${logoTag}`
        : "/mark.svg";
    }
    let appleIcon = document.querySelector('link[rel="apple-touch-icon"]');
    if (!appleIcon) {
      appleIcon = document.createElement("link");
      appleIcon.rel = "apple-touch-icon";
      document.head.append(appleIcon);
    }
    appleIcon.href = hasCustomLogo
      ? `${baseOrigin}/api/public/brand-icon/192?v=${logoTag}`
      : "/icon-192.png";
    if (!isNativeAndroidApp()) {
      const manifestEl = document.querySelector('link[rel="manifest"]');
      if (manifestEl) {
        manifestEl.href = `/manifest.webmanifest?v=${logoTag}`;
      }
    }
    let robots = document.querySelector('meta[name="robots"]');
    if (!robots) {
      robots = document.createElement("meta");
      robots.name = "robots";
      document.head.append(robots);
    }
    robots.content =
      /^\/(app|admin|login|register|verify|forgot|reset|invite)/.test(
        location.pathname,
      )
        ? "noindex, nofollow"
        : "index, follow";
    if (location.hash)
      requestAnimationFrame(() =>
        document.querySelector(location.hash)?.scrollIntoView(),
      );
    else window.scrollTo(0, 0);
  }, [location.pathname, location.hash, settings]);
  return null;
}
export default function App() {
  const location = useLocation();
  const user = useSelector((state) => state.user);
  const maintenance = useSelector((state) => state.settings.maintenance);
  return (
    <MotionConfig reducedMotion="user">
      <Runtime />
      <ThemeManager />
      <Toast />
      <ServiceWorker />
      <CallsProvider>
        {maintenance?.enabled &&
          user?.role !== "admin" &&
          location.pathname.startsWith("/app") && (
            <Navigate to="/maintenance" replace />
          )}
        <Suspense fallback={<Busy />}>
          <Routes>
            <Route element={<PublicLayout />}>
              <Route path="u/:username" element={<PublicProfile />} />
            </Route>
            <Route element={<PublicOnlyRoute />}>
              <Route index element={<Home />} />
              <Route path="features" element={<Features />} />
              <Route path="about" element={<About />} />
              <Route path="security" element={<Security />} />
              <Route path="help" element={<Help />} />
              <Route path="contact" element={<Contact />} />
              <Route path="install" element={<Install />} />
              <Route path="status" element={<Status />} />
              {["privacy", "terms", "guidelines", "cookies", "deletion"].map(
                (slug) => (
                  <Route
                    key={slug}
                    path={slug}
                    element={<PolicyPage slug={slug} />}
                  />
                ),
              )}
              <Route path="legal/:slug" element={<PolicyPage />} />
            </Route>
            {["login", "register", "verify", "forgot", "reset"].map((mode) => (
              <Route
                key={mode}
                path={mode}
                element={<AuthPage mode={mode} />}
              />
            ))}
            <Route path="invite/:token" element={<Invite />} />
            <Route element={<Protected />}>
              <Route path="app" element={<WorkspaceLayout />}>
                <Route index element={<Navigate to="chats" replace />} />
                <Route path="chats" element={<Chats />} />
                <Route path="chats/:id" element={<Chats />} />
                <Route path="groups" element={<Chats groupsOnly />} />
                <Route path="connections" element={<Connections />} />
                <Route path="calls" element={<CallHistory />} />
                <Route path="notifications" element={<NotificationsPage />} />
                <Route path="settings" element={<UserSettings />} />
                <Route path="profile" element={<Profile />} />
              </Route>
            </Route>
            <Route element={<Protected admin />}>
              <Route path="admin" element={<AdminLayout />}>
                <Route index element={<Navigate to="overview" replace />} />
                <Route path="overview" element={<AdminOverview />} />
                <Route path="profile" element={<Profile />} />
                <Route
                  path=":module"
                  element={<AdminModule key={location.pathname} />}
                />
              </Route>
            </Route>
            <Route
              path="denied"
              element={
                <SystemPage
                  title="Access denied"
                  message="Your account does not have permission to view this page."
                />
              }
            />
            <Route
              path="maintenance"
              element={
                <SystemPage
                  title="Maintenance"
                  message={
                    maintenance?.message ||
                    "Keep in Touch is undergoing scheduled maintenance."
                  }
                />
              }
            />
            <Route
              path="restricted"
              element={
                <SystemPage
                  title="Account restricted"
                  message="Contact support for help with your account."
                />
              }
            />
            <Route
              path="error"
              element={
                <SystemPage
                  title="Something went wrong"
                  message="Please try again shortly."
                />
              }
            />
            <Route
              path="offline"
              element={
                <SystemPage
                  title="You're offline"
                  message="Reconnect to the internet to resume conversations."
                />
              }
            />
            <Route path="*" element={<SystemPage />} />
          </Routes>
        </Suspense>
      </CallsProvider>
    </MotionConfig>
  );
}
