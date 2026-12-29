import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { AnimatePresence, motion } from "framer-motion";
import {
  Bell,
  Heart,
  Moon,
  Monitor,
  Sun,
  X,
  MessageCircle,
  Download,
  LoaderCircle,
} from "lucide-react";
import { API_ORIGIN, api, profile, theme, showError, toast } from "../store";
import {
  getCachedAvatarSync,
  invalidateAvatar,
  resolveAvatarUrl,
} from "../avatarCache";

function KitMark() {
  return (
    <svg
      className="brand-mark-svg"
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
    >
      <rect
        x="2"
        y="2"
        width="60"
        height="60"
        rx="20"
        fill="#FFF3D1"
        stroke="rgba(17,11,9,0.12)"
        strokeWidth="2"
      />
      <path
        d="M16 25.5C16 19.701 20.701 15 26.5 15H38.5C44.299 15 49 19.701 49 25.5V34.5C49 40.299 44.299 45 38.5 45H27.2L17.6 51.2C16.82 51.7 16 51.14 16 50.22V25.5Z"
        fill="#110B09"
      />
      <path
        d="M26 35.5C29.2 35.5 31.8 29.8 36.2 26.8"
        stroke="#C6B0F8"
        strokeWidth="3.6"
        strokeLinecap="round"
      />
      <circle cx="25.5" cy="35.5" r="3.6" fill="#FFF3D1" />
      <circle cx="38" cy="25.5" r="5" fill="#C6B0F8" />
    </svg>
  );
}

export function Brand({ small = false, link = true, previewBrand = null }) {
  const storedBrand = useSelector((state) => state.settings.brand);
  const brand = previewBrand || storedBrand;
  const hasExplicitName = Boolean(
    brand && Object.prototype.hasOwnProperty.call(brand, "name"),
  );
  const label = brand?.name?.trim() || (hasExplicitName ? "" : "Kit");
  const ariaLabel = label || "Keep in Touch";
  const hasCustomLogo = Boolean(brand?.logo && brand.logo !== "/mark.svg");
  const pos = ["left", "center", "right", "top", "bottom"].includes(
    brand?.logoPosition,
  )
    ? brand.logoPosition
    : "left";
  const w = Math.max(16, Math.min(240, Number(brand?.logoWidth || 34)));
  const h = Math.max(16, Math.min(160, Number(brand?.logoHeight || 34)));
  const ox = Math.max(-120, Math.min(120, Number(brand?.logoOffsetX || 0)));
  const oy = Math.max(-80, Math.min(80, Number(brand?.logoOffsetY || 0)));
  const markSizeStyle = small
    ? undefined
    : { width: `${w}px`, height: `${h}px` };
  const markWrapStyle = small
    ? undefined
    : {
        ...markSizeStyle,
        ...(ox || oy ? { transform: `translate(${ox}px, ${oy}px)` } : {}),
      };
  const markEl = hasCustomLogo ? (
    <img
      className="brand-mark-img"
      src={brand.logo}
      alt=""
      style={markSizeStyle}
    />
  ) : (
    <KitMark />
  );
  const content = (
    <>
      <span className="brand-mark-wrap" style={markWrapStyle}>
        {markEl}
      </span>
      {!small && label && (
        <span className="brand-wordmark">
          {label}
          <span className="brand-dot" aria-hidden="true" />
        </span>
      )}
    </>
  );
  const cls = `brand brand-pos-${pos}${link ? "" : " brand-static"}`;
  if (!link)
    return (
      <div className={cls} aria-label={ariaLabel}>
        {content}
      </div>
    );
  return (
    <Link className={cls} to="/" aria-label={ariaLabel}>
      {content}
    </Link>
  );
}
export function ThemeSelect() {
  const value = useSelector((state) => state.theme);
  const user = useSelector((state) => state.user);
  const dispatch = useDispatch();
  async function change(next) {
    dispatch(theme(next));
    if (user)
      try {
        const { data } = await api.patch("/users/me", { theme: next });
        dispatch(profile(data));
      } catch (error) {
        showError(error);
      }
  }
  return (
    <div className="theme-select" aria-label="Color theme">
      {[
        ["light", Sun],
        ["dark", Moon],
        ["system", Monitor],
      ].map(([key, Icon]) => (
        <button
          key={key}
          type="button"
          className={value === key ? "selected" : ""}
          aria-pressed={value === key}
          title={key === "system" ? "System default" : `${key} mode`}
          aria-label={`${key} theme`}
          onClick={() => change(key)}
        >
          <Icon size={16} />
        </button>
      ))}
    </div>
  );
}
export function ThemeManager() {
  const value = useSelector((state) => state.theme);
  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const dark = value === "dark" || (value === "system" && media.matches);
      document.documentElement.dataset.bsTheme = dark ? "dark" : "light";
      document.querySelector('meta[name="theme-color"]').content = dark
        ? "#0c0806"
        : "#110b09";
    };
    localStorage.setItem("kit-theme", value);
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [value]);
  return null;
}
export function Toast() {
  const message = useSelector((state) => state.toast);
  const dispatch = useDispatch();
  const navigate = useNavigate();
  useEffect(() => {
    if (!message) return;
    const id = setTimeout(() => dispatch(toast(null)), 4500);
    return () => clearTimeout(id);
  }, [message, dispatch]);
  if (!message) return null;
  if (message.link) {
    return (
      <div className="dynamic-island" role="status">
        <button
          type="button"
          className="dynamic-island-main"
          onClick={() => {
            const target = message.link;
            dispatch(toast(null));
            navigate(target);
          }}
        >
          <span
            className={`dynamic-island-icon ${message.kind === "reaction" ? "is-reaction" : ""}`}
            aria-hidden="true"
          >
            {message.kind === "reaction" ? (
              <Heart size={15} fill="currentColor" strokeWidth={0} />
            ) : (
              <Bell size={15} />
            )}
          </span>
          <span className="dynamic-island-copy">
            <strong>{message.title}</strong>
            {message.body && <small>{message.body}</small>}
          </span>
        </button>
        <button
          type="button"
          className="dynamic-island-close"
          onClick={() => dispatch(toast(null))}
          aria-label="Dismiss"
        >
          <X size={15} />
        </button>
      </div>
    );
  }
  return (
    <div className="app-toast" role="status">
      <span>{message.title}</span>
      <button
        className="icon-button"
        onClick={() => dispatch(toast(null))}
        aria-label="Dismiss"
      >
        <X size={16} />
      </button>
    </div>
  );
}
export function Avatar({ person, size = 44 }) {
  const avatarId = person?.avatar ? String(person.avatar) : "";
  const [url, setUrl] = useState(() => getCachedAvatarSync(avatarId));
  useEffect(() => {
    let current = true;
    if (!avatarId) {
      setUrl("");
      return () => {
        current = false;
      };
    }
    const cached = getCachedAvatarSync(avatarId);
    if (cached) {
      setUrl(cached);
      return () => {
        current = false;
      };
    }
    setUrl("");
    resolveAvatarUrl(avatarId)
      .then((nextUrl) => {
        if (current && nextUrl) setUrl(nextUrl);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [avatarId]);
  const name = person?.name || "Conversation";
  return (
    <span
      className="avatar"
      style={{ width: size, height: size, fontSize: size * 0.34 }}
    >
      {url ? (
        <img
          src={url}
          alt=""
          loading="eager"
          decoding="async"
          onError={() => {
            if (!avatarId) return;
            invalidateAvatar(avatarId);
            setUrl("");
            resolveAvatarUrl(avatarId, { force: true })
              .then((fresh) => {
                if (fresh) setUrl(fresh);
              })
              .catch(() => {});
          }}
        />
      ) : (
        name
          .trim()
          .split(/\s+/)
          .slice(0, 2)
          .map((word) => word[0])
          .join("")
          .toUpperCase()
      )}
    </span>
  );
}
export function Empty({ title, children, Icon = MessageCircle }) {
  return (
    <div className="empty-state">
      <div className="empty-icon">
        <Icon size={32} />
      </div>
      <h3>{title}</h3>
      <p>{children}</p>
    </div>
  );
}
export function Busy({ label = "Loading" }) {
  return (
    <div role="status" className="loading">
      <LoaderCircle className="spin" size={22} />
      {label}
    </div>
  );
}
export function Field({ label, children, ...props }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children || <input className="form-control" {...props} />}
    </label>
  );
}
export function Modal({ title, children, close, className = "" }) {
  useEffect(() => {
    const handle = (event) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("keydown", handle);
    return () => document.removeEventListener("keydown", handle);
  }, [close]);
  return createPortal(
    <motion.div
      className="modal-backdrop-kit"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16 }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <motion.section
        className={`kit-modal ${className}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        initial={{ opacity: 0, scale: 0.95, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: "spring", stiffness: 420, damping: 32 }}
      >
        <header>
          <h3>{title}</h3>
          <button
            type="button"
            className="icon-button"
            aria-label="Close"
            onClick={close}
          >
            <X size={20} />
          </button>
        </header>
        {children}
      </motion.section>
    </motion.div>,
    document.body,
  );
}
export const ANDROID_APK_URL =
  import.meta.env.VITE_ANDROID_APK_URL || `${API_ORIGIN}/api/public/apk`;

let installEvent;
let installedThisSession = false;
const isNativeApp = () =>
  Boolean(typeof window !== "undefined" && window.Capacitor?.isNativePlatform?.());
const isAndroidBrowser = () =>
  typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent || "");
const standalone = () =>
  isNativeApp() ||
  window.matchMedia("(display-mode: standalone)").matches ||
  navigator.standalone === true;
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  installEvent = event;
  window.dispatchEvent(new Event("kit-install"));
});
window.addEventListener("appinstalled", () => {
  installedThisSession = true;
  installEvent = null;
  window.dispatchEvent(new Event("kit-install"));
});
export function InstallButton({ instructions = false, compact = false, className = "" }) {
  const [available, setAvailable] = useState(Boolean(installEvent));
  const [showInstall, setShowInstall] = useState(false);
  const [downloadingApk, setDownloadingApk] = useState(false);
  const [installed, setInstalled] = useState(standalone() || installedThisSession);
  useEffect(() => {
    const mode = window.matchMedia("(display-mode: standalone)");
    const update = () => { setAvailable(Boolean(installEvent)); setInstalled(standalone() || installedThisSession); };
    window.addEventListener("kit-install", update);
    mode.addEventListener("change", update);
    return () => { window.removeEventListener("kit-install", update); mode.removeEventListener("change", update); };
  }, []);

  async function downloadApk() {
    if (downloadingApk) return;
    setDownloadingApk(true);
    try {
      const response = await fetch(`${ANDROID_APK_URL}?check=1`);
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ready) {
        showError(
          new Error(
            "Android APK is still building in the cloud. Use Chrome menu -> Install app for now, or try again in a few minutes.",
          ),
        );
        return;
      }
      window.location.assign(ANDROID_APK_URL);
    } catch {
      showError(new Error("Could not check APK download. Try again shortly."));
    } finally {
      setDownloadingApk(false);
    }
  }

  const classes = compact ? `install-compact ${className}` : `btn btn-outline install-app-button ${className}`;
  if (isNativeApp()) return null;
  if (installed) {
    return instructions ? (
      <div className="install-instructions-actions">
        <p className="success-text">Keep in Touch is installed.</p>
        {isAndroidBrowser() && (
          <button
            type="button"
            className="cream-pill-btn"
            disabled={downloadingApk}
            onClick={downloadApk}
          >
            <Download size={17} />{" "}
            {downloadingApk ? "Checking APK…" : "Download Android App (.apk)"}
          </button>
        )}
      </div>
    ) : null;
  }
  return available ? (
    <>
    <button
      type="button" className={classes} aria-label="Install Keep in Touch" title="Install app"
      onClick={() => setShowInstall(true)}
    >
      <Download size={17} /> <span>Install app</span>
    </button>
    {showInstall && (
      <Modal title="Install Kit" close={() => setShowInstall(false)}>
        <div className="install-dialog-copy">
          <p>Keep in Touch on your home screen or desktop for quick access.</p>
          <button type="button" className="cream-pill-btn" onClick={async () => {
        const event = installEvent;
        if (!event) { setShowInstall(false); return; }
        installEvent = null;
        window.dispatchEvent(new Event("kit-install"));
        try {
          await event.prompt();
          const result = await event.userChoice;
          if (result?.outcome === "accepted") { installedThisSession = true; window.dispatchEvent(new Event("kit-install")); }
        } catch { showError(new Error("Open the browser menu to install Keep in Touch.")); }
        finally { setShowInstall(false); }
          }}><Download size={17} /> Install app</button>
          {isAndroidBrowser() && (
            <button
              type="button"
              className="btn btn-outline"
              disabled={downloadingApk}
              onClick={downloadApk}
            >
              <Download size={17} />{" "}
              {downloadingApk ? "Checking APK…" : "Download Android App (.apk)"}
            </button>
          )}
        </div>
      </Modal>
    )}
    </>
  ) : instructions ? (
    <div className="install-instructions-actions">
      <p className="muted">
        Use the installation instructions for your device below.
      </p>
      <button
        type="button"
        className="cream-pill-btn"
        disabled={downloadingApk}
        onClick={downloadApk}
      >
        <Download size={17} />{" "}
        {downloadingApk ? "Checking APK…" : "Download Android App (.apk)"}
      </button>
    </div>
  ) : (
    <Link className={classes} to="/install" aria-label="Install Keep in Touch" title="Install app">
      <Download size={17} /> <span>Install app</span>
    </Link>
  );
}
export const dateText = (value) =>
  value
    ? new Date(value).toLocaleString([], {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "—";

function renderInlineMarkdown(text = "") {
  const tokens = String(text).split(
    /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g,
  );
  return tokens.map((part, idx) => {
    if (!part) return null;
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return <strong key={idx}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
      return <em key={idx}>{part.slice(1, -1)}</em>;
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return <code key={idx}>{part.slice(1, -1)}</code>;
    }
    const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
    if (linkMatch) {
      const [, label, rawHref] = linkMatch;
      const href = rawHref.trim();
      const safe =
        href.startsWith("/") ||
        /^https?:\/\//i.test(href) ||
        href.startsWith("mailto:");
      if (safe) {
        return href.startsWith("/") ? (
          <Link key={idx} to={href}>
            {label}
          </Link>
        ) : (
          <a key={idx} href={href} target="_blank" rel="noreferrer">
            {label}
          </a>
        );
      }
      return label;
    }
    return part;
  });
}

export function MarkdownView({ content = "", className = "" }) {
  const lines = String(content || "").replace(/\r\n/g, "\n").split("\n");
  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    if (line.trim().startsWith("```")) {
      const codeLines = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      blocks.push(
        <pre key={`code-${blocks.length}`} className="md-code-block">
          <code>{codeLines.join("\n")}</code>
        </pre>,
      );
      continue;
    }
    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      const Tag = level === 1 ? "h2" : level === 2 ? "h3" : "h4";
      blocks.push(
        <Tag key={`h-${blocks.length}`}>{renderInlineMarkdown(heading[2])}</Tag>,
      );
      i++;
      continue;
    }
    if (/^(-{3,}|\*{3,})$/.test(line.trim())) {
      blocks.push(<hr key={`hr-${blocks.length}`} />);
      i++;
      continue;
    }
    if (line.trim().startsWith(">")) {
      const quoteLines = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quoteLines.push(lines[i].replace(/^\s*>\s?/, ""));
        i++;
      }
      blocks.push(
        <blockquote key={`bq-${blocks.length}`}>
          {quoteLines.map((q, qi) => (
            <p key={qi}>{renderInlineMarkdown(q)}</p>
          ))}
        </blockquote>,
      );
      continue;
    }
    if (/^\s*[-*]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*]\s+/, ""));
        i++;
      }
      blocks.push(
        <ul key={`ul-${blocks.length}`}>
          {items.map((item, idx) => (
            <li key={idx}>{renderInlineMarkdown(item)}</li>
          ))}
        </ul>,
      );
      continue;
    }
    if (/^\s*\d+\.\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ""));
        i++;
      }
      blocks.push(
        <ol key={`ol-${blocks.length}`}>
          {items.map((item, idx) => (
            <li key={idx}>{renderInlineMarkdown(item)}</li>
          ))}
        </ol>,
      );
      continue;
    }
    const para = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,4}\s+|```|>\s?|\s*[-*]\s+|\s*\d+\.\s+|(-{3,}|\*{3,})$)/.test(
        lines[i],
      )
    ) {
      para.push(lines[i]);
      i++;
    }
    blocks.push(
      <p key={`p-${blocks.length}`}>{renderInlineMarkdown(para.join(" "))}</p>,
    );
  }
  return <div className={`md-content ${className}`.trim()}>{blocks}</div>;
}
