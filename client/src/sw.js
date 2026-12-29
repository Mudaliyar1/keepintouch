import { precacheAndRoute, createHandlerBoundToURL } from "workbox-precaching";
import { NavigationRoute, registerRoute } from "workbox-routing";
const assets = self.__WB_MANIFEST;
if (assets.length) {
  precacheAndRoute(assets);
  registerRoute(
    new NavigationRoute(createHandlerBoundToURL("/index.html"), {
      denylist: [/^\/api/, /^\/socket\.io/, /^\/manifest\.webmanifest$/],
    }),
  );
} else {
  // Development modules must stay fresh while Vite is running.
  self.addEventListener("install", () => self.skipWaiting());
  self.addEventListener("fetch", event => {
    const url = new URL(event.request.url);
    if (event.request.mode !== "navigate" || url.origin !== self.location.origin || url.pathname.startsWith("/api")) return;
    event.respondWith(fetch(event.request).catch(() => new Response("<!doctype html><meta name='viewport' content='width=device-width'><title>Keep in Touch</title><h1>You're offline</h1><p>Reconnect to use Keep in Touch.</p>", { headers: { "Content-Type": "text/html; charset=utf-8" }, status: 503 })));
  });
}
self.addEventListener("fetch", (event) => {
  try {
    const url = new URL(event.request.url);
    if (
      event.request.method === "GET" &&
      event.request.destination === "image" &&
      (url.hostname === "api.cloudinary.com" ||
        url.hostname === "res.cloudinary.com")
    ) {
      event.respondWith(
        caches.open("kit-img-cache-v1").then(async (cache) => {
          const cached = await cache.match(event.request);
          if (cached) return cached;
          const response = await fetch(event.request);
          if (response && (response.ok || response.type === "opaque")) {
            cache.put(event.request, response.clone()).catch(() => {});
          }
          return response;
        }),
      );
      return;
    }
  } catch {}
});
self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});
self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") self.skipWaiting();
});
self.addEventListener("push", (event) => {
  const data = event.data?.json() || {};
  const { title, body, link, kind, callId, tag } = data;
  const target =
    typeof link === "string" && link.startsWith("/app/") ? link : "/app/chats";
  event.waitUntil(
    (async () => {
      const clients = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      if (
        kind !== "calls" &&
        clients.some(
          (client) =>
            client.visibilityState === "visible" &&
            new URL(client.url).pathname === target,
        )
      )
        return;
      const isRingingCall = kind === "calls" && !/missed/i.test(title || "");
      await self.registration.showNotification(title || "Keep in Touch", {
        body,
        icon: "/api/public/brand-icon/192",
        badge: "/api/public/brand-icon/192",
        tag: tag || (kind === "calls" ? "kit-call" : target),
        renotify: true,
        requireInteraction: isRingingCall,
        vibrate: isRingingCall
          ? [500, 250, 500, 250, 500, 250, 500]
          : kind === "calls"
            ? [180, 80, 180]
            : [120, 60, 120],
        ...(isRingingCall && callId
          ? {
              actions: [
                { action: "answer", title: "Answer" },
                { action: "decline", title: "Decline" },
              ],
            }
          : {}),
        data: { link: target, callId, kind },
      });
    })(),
  );
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const baseTarget = event.notification.data?.link || "/app/chats";
  const callId = event.notification.data?.callId;
  const action = event.action;
  const target =
    action && callId
      ? `${baseTarget}${baseTarget.includes("?") ? "&" : "?"}callAction=${encodeURIComponent(action)}&callId=${encodeURIComponent(callId)}`
      : baseTarget;
  event.waitUntil(
    (async () => {
      const clients = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      for (const client of clients) {
        if (new URL(client.url).origin === self.location.origin) {
          if (action && callId) {
            client.postMessage({ type: "CALL_NOTIFICATION_ACTION", action, callId });
          } else if (client.navigate) {
            await client.navigate(target).catch(() => {});
          }
          return client.focus();
        }
      }
      return self.clients.openWindow(target);
    })(),
  );
});
