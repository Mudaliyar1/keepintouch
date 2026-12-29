import { readFileSync } from "node:fs";
import { createLogger, defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
const pkg = JSON.parse(
  readFileSync(new URL("./package.json", import.meta.url), "utf8"),
);
const apiTarget = `http://127.0.0.1:${process.env.PORT || 4000}`;
const transientProxyCodes = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "ECONNABORTED",
  "EPIPE",
  "ERR_STREAM_DESTROYED",
]);
const isTransientProxyError = (err) => {
  const code = err?.code || err?.errors?.[0]?.code;
  if (transientProxyCodes.has(code)) return true;
  const msg = String(err?.message || "");
  return /(ECONNRESET|ECONNREFUSED|ECONNABORTED|EPIPE)/.test(msg);
};
const baseLogger = createLogger();
const customLogger = {
  ...baseLogger,
  error(msg, options) {
    if (
      /proxy (socket )?error/i.test(String(msg || "")) &&
      (isTransientProxyError(options?.error) ||
        /(ECONNRESET|ECONNREFUSED|ECONNABORTED|EPIPE)/.test(String(msg || "")))
    ) {
      return;
    }
    baseLogger.error(msg, options);
  },
};
const apiProxy = (ws = false) => ({
  target: apiTarget,
  changeOrigin: true,
  xfwd: true,
  ws,
  configure: (proxy) => {
    proxy.on("error", (err, _req, res) => {
      if (isTransientProxyError(err)) {
        if (res && !res.headersSent && typeof res.writeHead === "function") {
          res.writeHead(503, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "API starting…" }));
        }
        return;
      }
      console.error("[vite proxy error]", err);
    });
    if (ws) {
      proxy.on("proxyReqWs", (_proxyReq, _req, socket) => {
        socket.on("error", () => {});
      });
      proxy.on("close", (_res, socket) => {
        socket?.on?.("error", () => {});
      });
    }
  },
});

export default defineConfig({
  customLogger,
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version || "1.0.0"),
  },
  plugins: [
    react(),
    VitePWA({
      registerType: "prompt",
      strategies: "injectManifest",
      srcDir: "src",
      filename: "sw.js",
      devOptions: { enabled: true, type: "module", suppressWarnings: true },
      injectManifest: { globPatterns: ["**/*.{js,css,html,png,svg,woff2}"] },
      manifest: {
        name: "Kit",
        short_name: "Kit",
        description: "Stay close, no matter the distance.",
        theme_color: "#110b09",
        background_color: "#110b09",
        display: "standalone",
        id: "/",
        start_url: "/app/chats",
        scope: "/",
        icons: [
          { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
          {
            src: "/icon-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any maskable",
          },
        ],
      },
    }),
  ],
  server: {
    proxy: {
      "/api": apiProxy(false),
      "/sitemap.xml": apiProxy(false),
      "/socket.io": apiProxy(true),
    },
  },
});
