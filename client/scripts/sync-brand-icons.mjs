import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const clientDir = path.resolve(scriptDir, "..");
const repoDir = path.resolve(clientDir, "..");

function resolveOrigin() {
  const fromEnv =
    process.env.KIT_SERVER_ORIGIN ||
    process.env.VITE_SERVER_ORIGIN ||
    process.env.VITE_API_URL ||
    "";
  if (fromEnv.trim()) return fromEnv.trim().replace(/\/+$/, "");
  const cfgPath = path.join(repoDir, "server-config.json");
  if (fs.existsSync(cfgPath)) {
    try {
      const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
      if (cfg?.origin) return String(cfg.origin).trim().replace(/\/+$/, "");
    } catch {}
  }
  return "";
}

function isPng(buffer) {
  return (
    buffer &&
    buffer.length > 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  );
}

function buildCloudinarySizedIconUrl(rawUrl, size, pad = false) {
  const clean = String(rawUrl || "").trim();
  const match =
    /^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(.*)$/i.exec(
      clean,
    );
  if (!match) return "";
  const prefix = match[1];
  const rest = match[2];
  const inner = pad ? Math.max(16, Math.round(size * 0.68)) : size;
  const transform = pad
    ? `w_${inner},h_${inner},c_fit/w_${size},h_${size},c_lpad,b_transparent,f_png`
    : `w_${size},h_${size},c_pad,b_transparent,f_png`;
  return `${prefix}${transform}/${rest}`;
}

async function fetchIconPng(origin, rawLogo, size, pad = false) {
  const directUrl = buildCloudinarySizedIconUrl(rawLogo, size, pad);
  if (directUrl) {
    const directPng = await fetchPng(directUrl);
    if (directPng) return directPng;
  }
  const apiUrl = `${origin}/api/public/brand-icon/${size}${pad ? "?pad=1" : ""}`;
  return fetchPng(apiUrl);
}

async function fetchPng(url) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(12_000),
  }).catch(() => null);
  if (!res?.ok) return null;
  const buf = Buffer.from(await res.arrayBuffer());
  return isPng(buf) ? buf : null;
}

function escapeXml(text) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "\\'");
}

async function main() {
  const origin = resolveOrigin();
  if (!origin) {
    console.log("[brand-sync] No server origin configured; keeping bundled icons.");
    return;
  }

  const res = await fetch(`${origin}/api/public/settings`, {
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  if (!res?.ok) {
    console.log(`[brand-sync] Server ${origin} unreachable; keeping bundled icons.`);
    return;
  }
  const settings = await res.json().catch(() => null);
  const brand = settings?.brand;
  if (!brand) {
    console.log("[brand-sync] No custom brand configured; keeping bundled icons.");
    return;
  }

  const trimmedName = String(brand.name || "").trim();
  if (trimmedName && /[\p{L}\p{N}]{2,}/u.test(trimmedName)) {
    const stringsPath = path.join(
      clientDir,
      "android/app/src/main/res/values/strings.xml",
    );
    if (fs.existsSync(stringsPath)) {
      const safeName = escapeXml(trimmedName);
      let xml = fs.readFileSync(stringsPath, "utf8");
      xml = xml
        .replace(
          /<string name="app_name">[^<]*<\/string>/,
          `<string name="app_name">${safeName}</string>`,
        )
        .replace(
          /<string name="title_activity_main">[^<]*<\/string>/,
          `<string name="title_activity_main">${safeName}</string>`,
        );
      fs.writeFileSync(stringsPath, xml, "utf8");
      console.log(`[brand-sync] Updated Android app_name to "${brand.name.trim()}"`);
    }
  }

  const customLogo = String(brand.logo || "").trim();
  if (!customLogo || customLogo === "/mark.svg") {
    console.log("[brand-sync] Default logo active; keeping bundled icons.");
    return;
  }

  const targets = [
    {
      size: 192,
      pad: false,
      files: [
        path.join(clientDir, "public/icon-192.png"),
        path.join(clientDir, "android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png"),
        path.join(clientDir, "android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_round.png"),
      ],
    },
    {
      size: 512,
      pad: false,
      files: [path.join(clientDir, "public/icon-512.png")],
    },
    {
      size: 48,
      pad: false,
      files: [
        path.join(clientDir, "android/app/src/main/res/mipmap-mdpi/ic_launcher.png"),
        path.join(clientDir, "android/app/src/main/res/mipmap-mdpi/ic_launcher_round.png"),
      ],
    },
    {
      size: 72,
      pad: false,
      files: [
        path.join(clientDir, "android/app/src/main/res/mipmap-hdpi/ic_launcher.png"),
        path.join(clientDir, "android/app/src/main/res/mipmap-hdpi/ic_launcher_round.png"),
      ],
    },
    {
      size: 96,
      pad: false,
      files: [
        path.join(clientDir, "android/app/src/main/res/mipmap-xhdpi/ic_launcher.png"),
        path.join(clientDir, "android/app/src/main/res/mipmap-xhdpi/ic_launcher_round.png"),
      ],
    },
    {
      size: 144,
      pad: false,
      files: [
        path.join(clientDir, "android/app/src/main/res/mipmap-xxhdpi/ic_launcher.png"),
        path.join(clientDir, "android/app/src/main/res/mipmap-xxhdpi/ic_launcher_round.png"),
      ],
    },
    {
      size: 108,
      pad: true,
      files: [path.join(clientDir, "android/app/src/main/res/mipmap-mdpi/ic_launcher_foreground.png")],
    },
    {
      size: 162,
      pad: true,
      files: [path.join(clientDir, "android/app/src/main/res/mipmap-hdpi/ic_launcher_foreground.png")],
    },
    {
      size: 216,
      pad: true,
      files: [path.join(clientDir, "android/app/src/main/res/mipmap-xhdpi/ic_launcher_foreground.png")],
    },
    {
      size: 324,
      pad: true,
      files: [path.join(clientDir, "android/app/src/main/res/mipmap-xxhdpi/ic_launcher_foreground.png")],
    },
    {
      size: 432,
      pad: true,
      files: [path.join(clientDir, "android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_foreground.png")],
    },
  ];

  let updatedCount = 0;
  await Promise.all(
    targets.map(async ({ size, pad, files }) => {
      const png = await fetchIconPng(origin, customLogo, size, pad);
      if (!png) return;
      for (const dest of files) {
        if (fs.existsSync(path.dirname(dest))) {
          fs.writeFileSync(dest, png);
          updatedCount++;
        }
      }
    }),
  );
  console.log(`[brand-sync] Updated ${updatedCount} PWA/APK icon assets from ${origin}.`);
}

main().catch((err) => {
  console.warn("[brand-sync] Warning:", err?.message || err);
});
