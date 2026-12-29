import React, { useEffect, useState } from "react";
import {
  Link,
  NavLink,
  Outlet,
  useNavigate,
  useParams,
} from "react-router-dom";
import { useSelector } from "react-redux";
import {
  Activity,
  BarChart3,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Database,
  FileText,
  Flag,
  Globe2,
  HardDrive,
  Image,
  LayoutDashboard,
  LogOut,
  Mail,
  MessageCircle,
  Mic,
  RotateCcw,
  Search,
  Settings,
  ShieldCheck,
  Trash2,
  Upload,
  Users,
  UserRound,
  Video,
  Megaphone,
  Plus,
  X,
} from "lucide-react";
import {
  Brand,
  Avatar,
  Busy,
  Field,
  MarkdownView,
  Modal,
  ThemeSelect,
  dateText,
} from "../components/common";
import { useData, action } from "../hooks/useData";
import {
  clearSession,
  isNativeAndroidApp,
  isPwaStandalone,
  request,
  showError,
  store,
  toast,
  settings as updateSettings,
} from "../store";

const modules = [
  ["overview", "Overview", LayoutDashboard],
  ["users", "Users", Users],
  ["groups", "Groups", MessageCircle],
  ["reports", "Reports", Flag],
  ["media", "Media & storage", HardDrive],
  ["emails", "Email activity", Mail],
  ["inquiries", "Contact inquiries", Mail],
  ["articles", "Help center", BookOpen],
  ["policies", "Legal pages", FileText],
  ["incidents", "System status", Activity],
  ["settings", "Platform settings", Settings],
  ["audit", "Audit logs", ShieldCheck],
];
export function AdminLayout() {
  const user = useSelector((state) => state.user);
  const navigate = useNavigate();
  const isWebsiteMode = !isPwaStandalone() && !isNativeAndroidApp();
  const [textSelectable, setTextSelectable] = useState(() => {
    if (!isWebsiteMode) return false;
    try {
      return localStorage.getItem("kit-admin-text-select") !== "0";
    } catch {
      return true;
    }
  });
  return (
    <div
      className={`admin-layout${
        isWebsiteMode && textSelectable ? " admin-text-select" : ""
      }`}
    >
      <aside className="admin-sidebar">
        <Brand link={false} />
        <p>Administration</p>
        <nav>
          {modules.map(([url, label, Icon]) => (
            <NavLink key={url} to={`/admin/${url}`}>
              <Icon size={19} />
              {label}
            </NavLink>
          ))}
        </nav>
        <Link to="/admin/profile" className="admin-profile">
          <Avatar person={user} />
          <div>
            <strong>{user.name}</strong>
            <small>Super administrator</small>
          </div>
        </Link>
        <button
          className="btn btn-outline"
          onClick={() =>
            request("post", "/auth/logout")
              .then(() => {
                clearSession();
                navigate("/");
              })
              .catch(showError)
          }
        >
          <LogOut size={16} /> Log out
        </button>
      </aside>
      <main className="admin-main">
        <header className="admin-header">
          <span>
            <ShieldCheck size={18} /> Admin console
          </span>
          {isWebsiteMode && (
            <button
              type="button"
              className={`btn btn-sm ${
                textSelectable ? "btn-primary" : "btn-outline"
              }`}
              onClick={() =>
                setTextSelectable((prev) => {
                  const next = !prev;
                  try {
                    localStorage.setItem(
                      "kit-admin-text-select",
                      next ? "1" : "0",
                    );
                  } catch {}
                  return next;
                })
              }
              title="Toggle text selection in Admin Console (website only)"
            >
              {textSelectable ? "Select text: On" : "Select text: Off"}
            </button>
          )}
          <ThemeSelect />
          <Link to="/app/chats">Open workspace ↗</Link>
        </header>
        <Outlet />
      </main>
    </div>
  );
}
function Chart({ title, rows, field = "count" }) {
  const maximum = Math.max(1, ...(rows || []).map((row) => row[field]));
  return (
    <article className="workspace-card chart">
      <h3>{title}</h3>
      {rows?.length ? (
        <div className="chart-rows">
          {rows.map((row) => (
            <div key={row._id}>
              <span>{row._id}</span>
              <div className="chart-track">
                <span style={{ width: `${(row[field] / maximum) * 100}%` }} />
              </div>
              <strong>
                {field === "bytes"
                  ? (row[field] / 1048576).toFixed(1) + " MB"
                  : row[field]}
              </strong>
            </div>
          ))}
        </div>
      ) : (
        <p className="muted">No recorded activity.</p>
      )}
    </article>
  );
}
export function AdminOverview() {
  const { data, loading, error } = useData("/admin/overview", {});
  const metrics = [
    ["users", "Registered users"],
    ["verified", "Verified users"],
    ["pendingVerification", "Pending verification"],
    ["active", "Recently active"],
    ["suspended", "Suspended"],
    ["banned", "Banned"],
    ["conversations", "Conversations"],
    ["groups", "Groups"],
    ["messages", "Messages"],
    ["voice", "Voice calls"],
    ["video", "Video calls"],
    ["reports", "Reports"],
    ["pendingReports", "Pending reports"],
    ["files", "Uploaded files"],
    ["failedUploads", "Failed uploads"],
    ["bytes", "Storage (MB)"],
  ];
  return (
    <div className="admin-page">
      <div className="section-heading">
        <div>
          <h1>Platform overview</h1>
          <p>Activity and health across Keep in Touch.</p>
        </div>
      </div>
      {loading ? (
        <Busy />
      ) : error ? (
        <p className="form-error">{error}</p>
      ) : (
        <>
          <div className="metrics-grid">
            {metrics.map(([key, label]) => (
              <article key={key} className="metric">
                <span>{label}</span>
                <strong>
                  {key === "bytes"
                    ? (data[key] / 1048576).toFixed(2)
                    : data[key]?.toLocaleString()}
                </strong>
              </article>
            ))}
          </div>
          <div className="charts-grid">
            <Chart title="User registrations" rows={data.registrations} />
            <Chart title="Daily activity" rows={data.activity} />
            <Chart title="Messages" rows={data.messageActivity} />
            <Chart title="Calls" rows={data.callActivity} />
            <Chart
              title="Storage distribution"
              rows={data.storage}
              field="bytes"
            />
          </div>
        </>
      )}
    </div>
  );
}
const fields = {
  users: ["name", "username", "email", "status", "emailVerified", "createdAt"],
  groups: ["name", "creatorLabel", "members", "reports", "createdAt"],
  reports: ["reason", "reporterLabel", "targetLabel", "status", "createdAt"],
  media: [
    "filename",
    "mediaKind",
    "category",
    "bytes",
    "uploaderLabel",
    "createdAt",
  ],
  emails: ["type", "recipient", "status", "providerId", "createdAt"],
  inquiries: [
    "reference",
    "name",
    "email",
    "subject",
    "category",
    "status",
    "createdAt",
  ],
  articles: ["title", "category", "published", "order"],
  policies: ["title", "slug", "version", "published", "effectiveAt"],
  incidents: ["service", "title", "status", "updatedAt"],
  audit: [
    "category",
    "action",
    "actorLabel",
    "target",
    "ip",
    "reason",
    "createdAt",
  ],
  settings: ["key", "value"],
};
const labels = {
  createdAt: "Created",
  updatedAt: "Updated",
  lastSeen: "Last active",
  emailVerified: "Verified",
  phoneVerified: "Phone verified",
  resourceType: "Type",
  mediaKind: "Media type",
  bytes: "Size",
  category: "Category",
  creatorLabel: "Creator",
  reporterLabel: "Reporter",
  targetLabel: "Target",
  uploaderLabel: "Uploader",
  actorLabel: "Actor",
  ip: "IP address",
  reference: "Reference",
  published: "Status",
  providerId: "Provider ID",
  effectiveAt: "Effective date",
};
const mediaKindLabels = {
  photos: "Photo",
  videos: "Video",
  docs: "Document",
  voice: "Voice note",
};
function formatBytes(value) {
  const bytes = Number(value || 0);
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1073741824) return `${(bytes / 1048576).toFixed(2)} MB`;
  return `${(bytes / 1073741824).toFixed(2)} GB`;
}
const format = (key, value) =>
  value == null || value === ""
    ? "—"
    : key === "bytes"
      ? formatBytes(value)
      : key === "mediaKind"
        ? mediaKindLabels[value] || String(value)
        : key === "published"
          ? value
            ? "Published"
            : "Draft"
          : typeof value === "boolean"
            ? value
              ? "Yes"
              : "No"
            : key.endsWith("At") || key === "lastSeen"
              ? dateText(value)
              : typeof value === "object"
                ? JSON.stringify(value)
                : String(value);
const editTypes = new Set(["articles", "policies", "incidents", "settings"]);
const settingDefaults = {
  brand: {
    name: "Keep in Touch",
    tagline: "Stay close, no matter the distance.",
    support: "",
    logo: "",
    favicon: "",
    logoWidth: 34,
    logoHeight: 34,
    logoOffsetX: 0,
    logoOffsetY: 0,
    logoPosition: "left",
  },
  home: {
    headline: "Life feels better when we stay close.",
    description:
      "Share moments, start conversations and be there for the people who matter.",
    callToAction: "Don't let distance get in the way.",
  },
  features: {
    title: "A better way to keep in touch",
    description: "Explore our communication tools.",
  },
  about: {
    description: "Keep in Touch is an independent communication platform.",
    mission: "Make meaningful communication accessible.",
    vision: "A connected world.",
    future: "Keep building on a dependable communication foundation.",
  },
  footer: "",
  faq: [
    {
      question: "How can I invite a friend?",
      answer: "Open Connections to generate your invitation.",
    },
  ],
  announcement: "",
  metadata: {
    title: "Stay close, no matter the distance",
    description: "Stay close, no matter the distance.",
  },
  maintenance: { enabled: false, message: "" },
  registration: true,
  calling: true,
  invitation: true,
  reporting: true,
  uploads: {
    maxMB: 50,
    types: [
      "jpg",
      "jpeg",
      "png",
      "webp",
      "gif",
      "mp4",
      "webm",
      "mp3",
      "wav",
      "ogg",
      "opus",
      "m4a",
      "pdf",
      "docx",
      "xlsx",
      "pptx",
      "txt",
    ],
  },
};
const settingsTabs = [
  ["brand", "Brand & Logo"],
  ["controls", "Access & Controls"],
  ["announcements", "Announcements & SEO"],
  ["pages", "Website Pages"],
  ["faq", "FAQ"],
  ["uploads", "Uploads & Limits"],
];

function PlatformSettings() {
  const settingsData = useData("/admin/settings", {});
  const [activeTab, setActiveTab] = useState("brand");
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState("");
  const [uploadingAsset, setUploadingAsset] = useState("");
  const [localPreview, setLocalPreview] = useState({ logo: "", favicon: "" });
  const merged = {
    ...settingDefaults,
    ...settingsData.data,
    brand: { ...settingDefaults.brand, ...(settingsData.data?.brand || {}) },
    home: { ...settingDefaults.home, ...(settingsData.data?.home || {}) },
    features: {
      ...settingDefaults.features,
      ...(settingsData.data?.features || {}),
    },
    about: { ...settingDefaults.about, ...(settingsData.data?.about || {}) },
    metadata: {
      ...settingDefaults.metadata,
      ...(settingsData.data?.metadata || {}),
    },
    maintenance: {
      ...settingDefaults.maintenance,
      ...(settingsData.data?.maintenance || {}),
    },
    uploads: {
      ...settingDefaults.uploads,
      ...(settingsData.data?.uploads || {}),
    },
    faq: Array.isArray(settingsData.data?.faq)
      ? settingsData.data.faq
      : settingDefaults.faq,
  };
  const state = form || merged;
  const hasUnsavedChanges = Boolean(form);
  const setSection = (key, patch) =>
    setForm((old) => ({
      ...(old || merged),
      [key]:
        typeof patch === "object" && patch !== null && !Array.isArray(patch)
          ? { ...(old || merged)[key], ...patch }
          : patch,
    }));

  async function saveKey(key, overrideValue) {
    setSaving(key);
    try {
      const value = overrideValue !== undefined ? overrideValue : state[key];
      const res = await request("put", `/admin/settings/${key}`, { value });
      if (res?.publicSettings) {
        store.dispatch(updateSettings(res.publicSettings));
      } else {
        store.dispatch(updateSettings(await request("get", "/public/settings")));
      }
      await settingsData.reload();
      setForm(null);
      store.dispatch(toast(`Saved ${key} settings`));
    } catch (err) {
      showError(err);
    } finally {
      setSaving("");
    }
  }

  async function saveControls() {
    setSaving("controls");
    try {
      const keysToSave = [
        "maintenance",
        "registration",
        "calling",
        "invitation",
        "reporting",
      ];
      let latestPublic = null;
      for (const k of keysToSave) {
        const res = await request("put", `/admin/settings/${k}`, {
          value: k === "maintenance" ? state.maintenance : state[k] !== false,
        });
        if (res?.publicSettings) latestPublic = res.publicSettings;
      }
      store.dispatch(
        updateSettings(
          latestPublic || (await request("get", "/public/settings")),
        ),
      );
      await settingsData.reload();
      setForm(null);
      store.dispatch(toast("Saved access & feature controls"));
    } catch (err) {
      showError(err);
    } finally {
      setSaving("");
    }
  }

  async function uploadBrandAsset(kind, file) {
    if (!file) return;
    const objectUrl = URL.createObjectURL(file);
    setLocalPreview((prev) => ({ ...prev, [kind]: objectUrl }));
    setUploadingAsset(kind);
    try {
      const body = new FormData();
      body.append("kind", kind);
      body.append("file", file);
      const res = await request("post", "/admin/brand/asset?preview=1", body);
      setSection("brand", { [kind]: res.url });
      store.dispatch(
        toast(`Loaded ${kind} into preview — click Save brand to publish`),
      );
    } catch (err) {
      showError(err);
    } finally {
      setLocalPreview((prev) => ({ ...prev, [kind]: "" }));
      URL.revokeObjectURL(objectUrl);
      setUploadingAsset("");
    }
  }

  if (settingsData.loading && !Object.keys(settingsData.data || {}).length)
    return <Busy />;

  const previewLogo = localPreview.logo || state.brand.logo || "/mark.svg";
  const previewBrandModel = {
    ...state.brand,
    logo: localPreview.logo || state.brand.logo,
    favicon: localPreview.logo || state.brand.logo || state.brand.favicon,
    logoWidth: Math.max(16, Math.min(240, Number(state.brand.logoWidth || 34))),
    logoHeight: Math.max(
      16,
      Math.min(160, Number(state.brand.logoHeight || 34)),
    ),
    logoOffsetX: Math.max(
      -120,
      Math.min(120, Number(state.brand.logoOffsetX || 0)),
    ),
    logoOffsetY: Math.max(
      -80,
      Math.min(80, Number(state.brand.logoOffsetY || 0)),
    ),
    logoPosition: state.brand.logoPosition || "left",
  };

  return (
    <div className="admin-page">
      <header className="section-heading">
        <div>
          <h1>Platform & website settings</h1>
          <p>
            No changes go live until you click Save. Changes sync across Website,
            PWA, and APK.
          </p>
        </div>
        {hasUnsavedChanges && (
          <div className="admin-header-actions">
            <span className="lavender-chip">Unsaved draft changes</span>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => setForm(null)}
            >
              Discard changes
            </button>
          </div>
        )}
      </header>

      <div className="admin-tabs" role="tablist" aria-label="Platform settings sections">
        {settingsTabs.map(([tabKey, tabLabel]) => (
          <button
            key={tabKey}
            type="button"
            role="tab"
            aria-selected={activeTab === tabKey}
            className={`admin-tab-btn${activeTab === tabKey ? " is-active" : ""}`}
            onClick={() => setActiveTab(tabKey)}
          >
            {tabLabel}
          </button>
        ))}
      </div>

      {activeTab === "brand" && (
        <section className="workspace-card admin-settings-single">
          <h2>Brand & logo</h2>
          <p className="muted mb-2">
            Live preview before saving ({previewBrandModel.logoWidth} ×{" "}
            {previewBrandModel.logoHeight} px • X:{" "}
            {previewBrandModel.logoOffsetX}px, Y:{" "}
            {previewBrandModel.logoOffsetY}px):
          </p>
          <div className="brand-live-preview">
            <div className="brand-live-header">
              <Brand previewBrand={previewBrandModel} link={false} />
              <small className="brand-live-tagline">
                {state.brand.tagline || "Stay close, no matter the distance."}
              </small>
            </div>
            <div className="brand-live-tab">
              <img
                src={previewLogo}
                alt="PWA & app icon preview"
                onError={(e) => {
                  e.currentTarget.src = "/mark.svg";
                }}
              />
              <span>Browser, PWA &amp; App icon preview</span>
            </div>
          </div>

          <div className="brand-asset-row">
            <div className="brand-preview-box">
              <img
                src={previewLogo}
                alt="Brand & app logo"
                onError={(e) => {
                  e.currentTarget.src = "/mark.svg";
                }}
              />
            </div>
            <div className="flex-grow-1">
              <strong>Unified Brand, PWA &amp; APK Logo</strong>
              <p className="muted mb-2">
                One logo syncs across Website, Browser Favicon, PWA Home Screen
                Icon, Push Notifications, and In-App APK UI (PNG, JPG, WebP,
                GIF, or SVG, max 2 MB).
              </p>
              <div className="button-row mt-0">
                <label className="btn btn-outline btn-sm">
                  <Upload size={14} />{" "}
                  {uploadingAsset === "logo" ? "Uploading…" : "Upload logo"}
                  <input
                    type="file"
                    hidden
                    accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml,.svg"
                    disabled={Boolean(uploadingAsset)}
                    onChange={(event) => {
                      uploadBrandAsset("logo", event.target.files[0]);
                      event.target.value = "";
                    }}
                  />
                </label>
                {(state.brand.logo || state.brand.favicon) && (
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() =>
                      setSection("brand", { logo: "", favicon: "" })
                    }
                  >
                    Reset default
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="brand-logo-controls">
            <div>
              <label className="form-label">
                Logo width ({previewBrandModel.logoWidth}px)
              </label>
              <div className="d-flex align-items-center gap-2">
                <input
                  type="range"
                  className="form-range"
                  min={16}
                  max={240}
                  value={previewBrandModel.logoWidth}
                  onChange={(event) =>
                    setSection("brand", {
                      logoWidth: Number(event.target.value),
                    })
                  }
                />
                <input
                  type="number"
                  className="form-control form-control-sm brand-size-num"
                  min={16}
                  max={240}
                  value={previewBrandModel.logoWidth}
                  onChange={(event) =>
                    setSection("brand", {
                      logoWidth: Math.max(
                        16,
                        Math.min(240, Number(event.target.value) || 34),
                      ),
                    })
                  }
                />
              </div>
            </div>
            <div>
              <label className="form-label">
                Logo height ({previewBrandModel.logoHeight}px)
              </label>
              <div className="d-flex align-items-center gap-2">
                <input
                  type="range"
                  className="form-range"
                  min={16}
                  max={160}
                  value={previewBrandModel.logoHeight}
                  onChange={(event) =>
                    setSection("brand", {
                      logoHeight: Number(event.target.value),
                    })
                  }
                />
                <input
                  type="number"
                  className="form-control form-control-sm brand-size-num"
                  min={16}
                  max={160}
                  value={previewBrandModel.logoHeight}
                  onChange={(event) =>
                    setSection("brand", {
                      logoHeight: Math.max(
                        16,
                        Math.min(160, Number(event.target.value) || 34),
                      ),
                    })
                  }
                />
              </div>
            </div>
          </div>

          <div className="brand-logo-controls">
            <div>
              <label className="form-label">
                Move Left ↔ Right ({previewBrandModel.logoOffsetX}px)
              </label>
              <div className="d-flex align-items-center gap-2">
                <input
                  type="range"
                  className="form-range"
                  min={-120}
                  max={120}
                  value={previewBrandModel.logoOffsetX}
                  onChange={(event) =>
                    setSection("brand", {
                      logoOffsetX: Number(event.target.value),
                    })
                  }
                />
                <input
                  type="number"
                  className="form-control form-control-sm brand-size-num"
                  min={-120}
                  max={120}
                  value={previewBrandModel.logoOffsetX}
                  onChange={(event) =>
                    setSection("brand", {
                      logoOffsetX: Math.max(
                        -120,
                        Math.min(120, Number(event.target.value) || 0),
                      ),
                    })
                  }
                />
              </div>
            </div>
            <div>
              <label className="form-label">
                Move Top ↕ Bottom ({previewBrandModel.logoOffsetY}px)
              </label>
              <div className="d-flex align-items-center gap-2">
                <input
                  type="range"
                  className="form-range"
                  min={-80}
                  max={80}
                  value={previewBrandModel.logoOffsetY}
                  onChange={(event) =>
                    setSection("brand", {
                      logoOffsetY: Number(event.target.value),
                    })
                  }
                />
                <input
                  type="number"
                  className="form-control form-control-sm brand-size-num"
                  min={-80}
                  max={80}
                  value={previewBrandModel.logoOffsetY}
                  onChange={(event) =>
                    setSection("brand", {
                      logoOffsetY: Math.max(
                        -80,
                        Math.min(80, Number(event.target.value) || 0),
                      ),
                    })
                  }
                />
              </div>
            </div>
          </div>
          {(previewBrandModel.logoOffsetX !== 0 ||
            previewBrandModel.logoOffsetY !== 0) && (
            <div className="mb-3">
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() =>
                  setSection("brand", {
                    logoOffsetX: 0,
                    logoOffsetY: 0,
                    logoPosition: "left",
                  })
                }
              >
                Reset logo position (0, 0)
              </button>
            </div>
          )}

          <div className="admin-settings-fields-grid">
            <Field
              label="Platform / website name (optional)"
              value={state.brand.name}
              placeholder="Leave blank to show logo only"
              onChange={(event) =>
                setSection("brand", { name: event.target.value })
              }
            />
            <Field
              label="Support email"
              type="email"
              value={state.brand.support}
              onChange={(event) =>
                setSection("brand", { support: event.target.value })
              }
            />
          </div>
          <Field
            label="Tagline"
            value={state.brand.tagline}
            onChange={(event) =>
              setSection("brand", { tagline: event.target.value })
            }
          />
          <Field
            label="Logo image URL (optional)"
            value={state.brand.logo || ""}
            placeholder="/mark.svg or https://..."
            onChange={(event) =>
              setSection("brand", {
                logo: event.target.value,
                favicon: event.target.value,
              })
            }
          />
          <div className="d-flex flex-wrap align-items-center justify-content-between gap-2">
            <button
              type="button"
              className="btn btn-primary"
              disabled={saving === "brand"}
              onClick={() => saveKey("brand")}
            >
              {saving === "brand" ? "Saving…" : "Save brand"}
            </button>
            <small className="muted">
              Note: Phone home-screen APK launcher icon updates automatically on
              the next APK build (GitHub Actions Build Android APK).
            </small>
          </div>
        </section>
      )}

      {activeTab === "controls" && (
        <section className="workspace-card admin-settings-single">
          <h2>Maintenance & feature switches</h2>
          <p className="muted mb-3">
            Toggle controls below and click Save access &amp; controls to apply.
          </p>
          <label className="setting-row">
            <div>
              <strong>Maintenance mode</strong>
              <p>
                Temporarily lock the workspace for non-admin users and show a
                notice.
              </p>
            </div>
            <span className="form-check form-switch">
              <input
                className="form-check-input"
                type="checkbox"
                role="switch"
                checked={Boolean(state.maintenance.enabled)}
                onChange={(event) =>
                  setSection("maintenance", { enabled: event.target.checked })
                }
              />
            </span>
          </label>
          <Field label="Maintenance notice message">
            <textarea
              className="form-control"
              rows={2}
              value={state.maintenance.message}
              placeholder="Keep in Touch is undergoing scheduled maintenance."
              onChange={(event) =>
                setSection("maintenance", { message: event.target.value })
              }
            />
          </Field>

          {[
            [
              "registration",
              "User registration",
              "Allow new accounts to register.",
            ],
            [
              "calling",
              "Voice & video calling",
              "Allow users to place calls.",
            ],
            [
              "invitation",
              "Invitation links",
              "Allow creating friend and group invite links.",
            ],
            [
              "reporting",
              "Abuse reporting",
              "Allow users to submit message and user reports.",
            ],
          ].map(([settingKey, label, hint]) => (
            <label className="setting-row" key={settingKey}>
              <div>
                <strong>{label}</strong>
                <p>{hint}</p>
              </div>
              <span className="form-check form-switch">
                <input
                  className="form-check-input"
                  type="checkbox"
                  role="switch"
                  checked={state[settingKey] !== false}
                  disabled={saving === "controls"}
                  onChange={(event) =>
                    setSection(settingKey, event.target.checked)
                  }
                />
              </span>
            </label>
          ))}
          <button
            type="button"
            className="btn btn-primary mt-3"
            disabled={saving === "controls"}
            onClick={saveControls}
          >
            {saving === "controls" ? "Saving…" : "Save access & controls"}
          </button>
        </section>
      )}

      {activeTab === "announcements" && (
        <section className="workspace-card admin-settings-single">
          <h2>Announcement banner & SEO</h2>
          <Field label="Public site announcement (leave blank to hide)">
            <textarea
              className="form-control"
              rows={3}
              value={state.announcement || ""}
              onChange={(event) =>
                setSection("announcement", event.target.value)
              }
            />
          </Field>
          <div className="button-row mb-4">
            <button
              type="button"
              className="btn btn-primary"
              disabled={saving === "announcement"}
              onClick={() => saveKey("announcement")}
            >
              {saving === "announcement" ? "Publishing…" : "Save announcement"}
            </button>
            {state.announcement && (
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => saveKey("announcement", "")}
              >
                Clear banner
              </button>
            )}
          </div>
          <Field
            label="Homepage browser title"
            value={state.metadata.title || ""}
            onChange={(event) =>
              setSection("metadata", { title: event.target.value })
            }
          />
          <Field label="SEO meta description">
            <textarea
              className="form-control"
              rows={3}
              value={state.metadata.description || ""}
              onChange={(event) =>
                setSection("metadata", { description: event.target.value })
              }
            />
          </Field>
          <button
            type="button"
            className="btn btn-primary"
            disabled={saving === "metadata"}
            onClick={() => saveKey("metadata")}
          >
            {saving === "metadata" ? "Saving…" : "Save SEO"}
          </button>
        </section>
      )}

      {activeTab === "pages" && (
        <div className="admin-settings-grid">
          <section className="workspace-card">
            <h2>Homepage, Features & Footer</h2>
            <Field
              label="Hero headline"
              value={state.home.headline}
              onChange={(event) =>
                setSection("home", { headline: event.target.value })
              }
            />
            <Field label="Hero description">
              <textarea
                className="form-control"
                rows={2}
                value={state.home.description}
                onChange={(event) =>
                  setSection("home", { description: event.target.value })
                }
              />
            </Field>
            <Field
              label="Bottom CTA headline"
              value={state.home.callToAction || ""}
              onChange={(event) =>
                setSection("home", { callToAction: event.target.value })
              }
            />
            <button
              type="button"
              className="btn btn-primary mb-3"
              disabled={saving === "home"}
              onClick={() => saveKey("home")}
            >
              {saving === "home" ? "Saving…" : "Save homepage"}
            </button>
            <Field
              label="Features page title"
              value={state.features.title}
              onChange={(event) =>
                setSection("features", { title: event.target.value })
              }
            />
            <Field label="Features page description">
              <textarea
                className="form-control"
                rows={2}
                value={state.features.description}
                onChange={(event) =>
                  setSection("features", { description: event.target.value })
                }
              />
            </Field>
            <button
              type="button"
              className="btn btn-outline mb-3"
              disabled={saving === "features"}
              onClick={() => saveKey("features")}
            >
              {saving === "features" ? "Saving…" : "Save features copy"}
            </button>
            <Field label="Footer extra note">
              <textarea
                className="form-control"
                rows={2}
                value={state.footer || ""}
                onChange={(event) => setSection("footer", event.target.value)}
              />
            </Field>
            <button
              type="button"
              className="btn btn-outline"
              disabled={saving === "footer"}
              onClick={() => saveKey("footer")}
            >
              {saving === "footer" ? "Saving…" : "Save footer"}
            </button>
          </section>

          <section className="workspace-card">
            <h2>About page</h2>
            <Field label="Overview">
              <textarea
                className="form-control"
                rows={3}
                value={state.about.description}
                onChange={(event) =>
                  setSection("about", { description: event.target.value })
                }
              />
            </Field>
            <Field label="Our mission">
              <textarea
                className="form-control"
                rows={3}
                value={state.about.mission}
                onChange={(event) =>
                  setSection("about", { mission: event.target.value })
                }
              />
            </Field>
            <Field label="Our vision">
              <textarea
                className="form-control"
                rows={3}
                value={state.about.vision}
                onChange={(event) =>
                  setSection("about", { vision: event.target.value })
                }
              />
            </Field>
            <Field label="Future direction">
              <textarea
                className="form-control"
                rows={3}
                value={state.about.future || ""}
                onChange={(event) =>
                  setSection("about", { future: event.target.value })
                }
              />
            </Field>
            <button
              type="button"
              className="btn btn-primary"
              disabled={saving === "about"}
              onClick={() => saveKey("about")}
            >
              {saving === "about" ? "Saving…" : "Save about page"}
            </button>
          </section>
        </div>
      )}

      {activeTab === "faq" && (
        <section className="workspace-card admin-settings-single">
          <h2>Frequently asked questions</h2>
          <div className="admin-faq-list">
            {state.faq.map((item, idx) => (
              <div className="admin-faq-item" key={idx}>
                <div className="d-flex justify-content-between align-items-center mb-1">
                  <strong>Question {idx + 1}</strong>
                  <button
                    type="button"
                    className="icon-button"
                    aria-label="Remove FAQ"
                    onClick={() =>
                      setSection(
                        "faq",
                        state.faq.filter((_, i) => i !== idx),
                      )
                    }
                  >
                    <X size={15} />
                  </button>
                </div>
                <input
                  className="form-control mb-2"
                  placeholder="Question"
                  value={item.question}
                  onChange={(event) =>
                    setSection(
                      "faq",
                      state.faq.map((row, i) =>
                        i === idx
                          ? { ...row, question: event.target.value }
                          : row,
                      ),
                    )
                  }
                />
                <textarea
                  className="form-control"
                  rows={2}
                  placeholder="Answer"
                  value={item.answer}
                  onChange={(event) =>
                    setSection(
                      "faq",
                      state.faq.map((row, i) =>
                        i === idx
                          ? { ...row, answer: event.target.value }
                          : row,
                      ),
                    )
                  }
                />
              </div>
            ))}
          </div>
          <div className="button-row">
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() =>
                setSection("faq", [...state.faq, { question: "", answer: "" }])
              }
            >
              <Plus size={14} /> Add question
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={saving === "faq"}
              onClick={() => saveKey("faq")}
            >
              {saving === "faq" ? "Saving…" : "Save FAQ"}
            </button>
          </div>
        </section>
      )}

      {activeTab === "uploads" && (
        <section className="workspace-card admin-settings-single">
          <h2>Upload size & file limits</h2>
          <Field
            label="Max upload size (MB)"
            type="number"
            min={1}
            max={100}
            value={state.uploads.maxMB}
            onChange={(event) =>
              setSection("uploads", {
                maxMB: Math.max(1, Math.min(100, Number(event.target.value))),
              })
            }
          />
          <Field label="Allowed file extensions (comma-separated)">
            <input
              className="form-control"
              value={state.uploads.types.join(", ")}
              onChange={(event) =>
                setSection("uploads", {
                  types: event.target.value
                    .split(",")
                    .map((item) => item.trim().toLowerCase())
                    .filter(Boolean)
                    .slice(0, 25),
                })
              }
            />
          </Field>
          <button
            type="button"
            className="btn btn-primary"
            disabled={saving === "uploads"}
            onClick={() => saveKey("uploads")}
          >
            {saving === "uploads" ? "Saving…" : "Save upload limits"}
          </button>
        </section>
      )}
    </div>
  );
}
function PaginationBar({ page, pages, total, limit, onPageChange, onLimitChange }) {
  const safeTotal = Number(total || 0);
  const safePages = Math.max(1, Number(pages || 1));
  const safePage = Math.min(Math.max(1, Number(page || 1)), safePages);
  const start = safeTotal === 0 ? 0 : (safePage - 1) * limit + 1;
  const end = Math.min(safeTotal, safePage * limit);

  const pageNumbers = [];
  for (let p = 1; p <= safePages; p++) {
    if (p === 1 || p === safePages || Math.abs(p - safePage) <= 1) {
      pageNumbers.push(p);
    } else if (pageNumbers[pageNumbers.length - 1] !== "...") {
      pageNumbers.push("...");
    }
  }

  return (
    <div className="admin-pagination">
      <div className="admin-pagination-info">
        <span>
          Showing <strong>{start}</strong>–<strong>{end}</strong> of{" "}
          <strong>{safeTotal}</strong>
        </span>
        <select
          aria-label="Rows per page"
          className="form-select form-select-sm admin-limit-select"
          value={limit}
          onChange={(event) => onLimitChange(Number(event.target.value))}
        >
          {[10, 20, 50, 100].map((size) => (
            <option key={size} value={size}>
              {size} / page
            </option>
          ))}
        </select>
      </div>
      <div className="admin-pagination-controls">
        <button
          type="button"
          className="btn btn-outline btn-sm"
          disabled={safePage <= 1}
          onClick={() => onPageChange(safePage - 1)}
          aria-label="Previous page"
        >
          <ChevronLeft size={15} /> Prev
        </button>
        {pageNumbers.map((item, idx) =>
          item === "..." ? (
            <span key={`gap-${idx}`} className="admin-page-ellipsis">
              …
            </span>
          ) : (
            <button
              key={item}
              type="button"
              className={`btn btn-sm ${
                item === safePage ? "btn-primary" : "btn-outline"
              }`}
              onClick={() => onPageChange(item)}
            >
              {item}
            </button>
          ),
        )}
        <button
          type="button"
          className="btn btn-outline btn-sm"
          disabled={safePage >= safePages}
          onClick={() => onPageChange(safePage + 1)}
          aria-label="Next page"
        >
          Next <ChevronRight size={15} />
        </button>
      </div>
    </div>
  );
}

const mediaCategoryCards = [
  { key: "videos", label: "Videos", Icon: Video },
  { key: "photos", label: "Photos", Icon: Image },
  { key: "docs", label: "Docs", Icon: FileText },
  { key: "voice", label: "Voice notes", Icon: Mic },
];

function MediaCategoryCards({ summary, activeType, onSelect }) {
  return (
    <div className="admin-media-cards">
      {mediaCategoryCards.map(({ key, label, Icon }) => {
        const stat = summary?.[key] || { count: 0, bytes: 0 };
        const active = activeType === key;
        return (
          <button
            key={key}
            type="button"
            className={`workspace-card admin-media-card${
              active ? " is-active" : ""
            }`}
            onClick={() => onSelect(active ? "" : key)}
          >
            <div className="admin-media-card-head">
              <span className="admin-media-icon">
                <Icon size={18} />
              </span>
              <span>{label}</span>
            </div>
            <strong>{Number(stat.count || 0).toLocaleString()} files</strong>
            <small>{formatBytes(stat.bytes || 0)} used</small>
          </button>
        );
      })}
    </div>
  );
}

function MarkdownCanvas({ name = "body", defaultValue = "" }) {
  const [value, setValue] = useState(defaultValue || "");
  const [viewMode, setViewMode] = useState("split");
  const textareaRef = React.useRef(null);

  useEffect(() => {
    setValue(defaultValue || "");
  }, [defaultValue]);

  function applySyntax(before, after = "", placeholder = "text") {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const selected = value.slice(start, end) || placeholder;
    const next =
      value.slice(0, start) + before + selected + after + value.slice(end);
    setValue(next);
    requestAnimationFrame(() => {
      el.focus();
      const cursorStart = start + before.length;
      el.setSelectionRange(cursorStart, cursorStart + selected.length);
    });
  }

  return (
    <div className="md-canvas">
      <div className="md-canvas-bar">
        <div className="md-toolbar">
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => applySyntax("\n## ", "", "Section heading")}
          >
            H2
          </button>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => applySyntax("**", "**", "bold")}
          >
            B
          </button>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => applySyntax("*", "*", "italic")}
          >
            I
          </button>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => applySyntax("\n- ", "", "List item")}
          >
            List
          </button>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => applySyntax("\n1. ", "", "Step item")}
          >
            1.
          </button>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => applySyntax("\n> ", "", "Important note")}
          >
            Quote
          </button>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => applySyntax("[", "](https://example.com)", "Link")}
          >
            Link
          </button>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => applySyntax("\n---\n", "", "")}
          >
            HR
          </button>
        </div>
        <div className="md-mode-tabs">
          {[
            ["write", "Write"],
            ["split", "Canvas"],
            ["preview", "Preview"],
          ].map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              className={`btn btn-sm ${
                viewMode === mode ? "btn-primary" : "btn-outline"
              }`}
              onClick={() => setViewMode(mode)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className={`md-canvas-body is-${viewMode}`}>
        <textarea
          ref={textareaRef}
          name={name}
          className={`form-control md-editor-input${
            viewMode === "preview" ? " d-none" : ""
          }`}
          rows={11}
          value={value}
          placeholder="Write Markdown content here (# Heading, **bold**, - bullet list, [link](https://...))"
          onChange={(event) => setValue(event.target.value)}
          required
        />
        {viewMode !== "write" && (
          <div className="md-preview-pane">
            {value.trim() ? (
              <MarkdownView content={value} />
            ) : (
              <p className="muted mb-0">Markdown preview appears here.</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function AdminModule() {
  const { module } = useParams();
  if (module === "settings") return <PlatformSettings />;
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [verified, setVerified] = useState("");
  const [phoneVerified, setPhoneVerified] = useState("");
  const [role, setRole] = useState("");
  const [activity, setActivity] = useState("");
  const [hasReports, setHasReports] = useState("");
  const [groupSize, setGroupSize] = useState("");
  const [addPerm, setAddPerm] = useState("");
  const [targetType, setTargetType] = useState("");
  const [mediaType, setMediaType] = useState("");
  const [purpose, setPurpose] = useState("");
  const [sizeRange, setSizeRange] = useState("");
  const [emailType, setEmailType] = useState("");
  const [referenceFilter, setReferenceFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [publishedFilter, setPublishedFilter] = useState("");
  const [policySlug, setPolicySlug] = useState("");
  const [auditCategoryFilter, setAuditCategoryFilter] = useState("");
  const [auditActionFilter, setAuditActionFilter] = useState("");
  const [ipFilter, setIpFilter] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [sort, setSort] = useState("newest");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [selected, setSelected] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [confirmAction, setConfirmAction] = useState(null);
  const [selectedIds, setSelectedIds] = useState([]);
  const [busyAction, setBusyAction] = useState(false);
  const [editor, setEditor] = useState(null);
  const [key, setKey] = useState("brand");

  const queryParams = new URLSearchParams({
    page: String(page),
    limit: String(limit),
    sort,
    ...(search && { q: search }),
    ...(status && { status }),
    ...(fromDate && { from: fromDate }),
    ...(toDate && { to: toDate }),
    ...(module === "users" && {
      ...(verified && { verified }),
      ...(phoneVerified && { phoneVerified }),
      ...(role && { role }),
      ...(activity && { activity }),
    }),
    ...(module === "groups" && {
      ...(hasReports && { hasReports }),
      ...(groupSize && { size: groupSize }),
      ...(addPerm && { addPerm }),
    }),
    ...(module === "reports" && {
      ...(targetType && { targetType }),
    }),
    ...(module === "media" && {
      ...(mediaType && { mediaType }),
      ...(purpose && { purpose }),
      ...(sizeRange && { sizeRange }),
    }),
    ...(module === "emails" && {
      ...(emailType && { emailType }),
    }),
    ...(module === "inquiries" && {
      ...(referenceFilter && { reference: referenceFilter }),
      ...(categoryFilter && { category: categoryFilter }),
    }),
    ...(module === "articles" && {
      ...(publishedFilter && { published: publishedFilter }),
      ...(categoryFilter && { category: categoryFilter }),
    }),
    ...(module === "policies" && {
      ...(policySlug && { slug: policySlug }),
      ...(publishedFilter && { published: publishedFilter }),
    }),
    ...(module === "audit" && {
      ...(auditCategoryFilter && { auditCategory: auditCategoryFilter }),
      ...(auditActionFilter && { auditAction: auditActionFilter }),
      ...(ipFilter && { ip: ipFilter }),
    }),
  });

  const path = fields[module]
    ? module === "users"
      ? `/admin/users?${queryParams}`
      : `/admin/list/${module}?${queryParams}`
    : null;

  const data = useData(path, {
    items: [],
    total: 0,
    page: 1,
    limit: 20,
    pages: 1,
  });
  const title = modules.find((row) => row[0] === module)?.[1];
  const payload =
    data.data && !Array.isArray(data.data)
      ? data.data
      : {
          items: Array.isArray(data.data) ? data.data : [],
          total: Array.isArray(data.data) ? data.data.length : 0,
          page: 1,
          limit,
          pages: 1,
        };
  const rows = payload.items || [];
  const total = payload.total ?? rows.length;
  const currentPage = payload.page || page;
  const pages = payload.pages || 1;
  const supportsBulkDelete = [
    "reports",
    "media",
    "inquiries",
    "articles",
    "policies",
    "incidents",
    "audit",
  ].includes(module);

  useEffect(() => {
    setSelectedIds([]);
  }, [path]);

  const setFilter = (setter) => (valueOrEvent) => {
    const val =
      valueOrEvent && typeof valueOrEvent === "object" && "target" in valueOrEvent
        ? valueOrEvent.target.value
        : valueOrEvent;
    setter(val);
    setPage(1);
    setSelectedIds([]);
  };

  const hasActiveFilters = Boolean(
    search ||
      status ||
      verified ||
      phoneVerified ||
      role ||
      activity ||
      hasReports ||
      groupSize ||
      addPerm ||
      targetType ||
      mediaType ||
      purpose ||
      sizeRange ||
      emailType ||
      referenceFilter ||
      categoryFilter ||
      publishedFilter ||
      policySlug ||
      auditCategoryFilter ||
      auditActionFilter ||
      ipFilter ||
      fromDate ||
      toDate ||
      sort !== "newest",
  );

  function resetFilters() {
    setSearch("");
    setStatus("");
    setVerified("");
    setPhoneVerified("");
    setRole("");
    setActivity("");
    setHasReports("");
    setGroupSize("");
    setAddPerm("");
    setTargetType("");
    setMediaType("");
    setPurpose("");
    setSizeRange("");
    setEmailType("");
    setReferenceFilter("");
    setCategoryFilter("");
    setPublishedFilter("");
    setPolicySlug("");
    setAuditCategoryFilter("");
    setAuditActionFilter("");
    setIpFilter("");
    setFromDate("");
    setToDate("");
    setSort("newest");
    setPage(1);
    setSelectedIds([]);
  }

  const allSelectedOnPage =
    rows.length > 0 && rows.every((row) => selectedIds.includes(row._id));

  function toggleRowSelection(id) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  function toggleAllOnPage() {
    if (allSelectedOnPage) {
      const pageIds = new Set(rows.map((r) => r._id));
      setSelectedIds((prev) => prev.filter((id) => !pageIds.has(id)));
    } else {
      const merged = new Set([...selectedIds, ...rows.map((r) => r._id)]);
      setSelectedIds([...merged]);
    }
  }

  async function runConfirmedAction() {
    if (!confirmAction) return;
    setBusyAction(true);
    try {
      if (confirmAction.type === "report-single") {
        await request("delete", `/admin/reports/${confirmAction.id}`);
        store.dispatch(toast("Report deleted"));
        if (selected?._id === confirmAction.id) setSelected(null);
      } else if (confirmAction.type === "report-bulk") {
        const res = await request("post", "/admin/reports/bulk-delete", {
          ids: confirmAction.ids,
        });
        setSelectedIds([]);
        store.dispatch(toast(`Deleted ${res.deletedCount || 0} reports`));
      } else if (confirmAction.type === "report-clear") {
        const qs = confirmAction.statusOnly && status ? `?status=${status}` : "";
        const res = await request("delete", `/admin/reports${qs}`);
        setSelectedIds([]);
        store.dispatch(
          toast(`Cleared ${res.deletedCount || 0} report records`),
        );
      } else if (confirmAction.type === "media-single") {
        await request("delete", `/admin/media/${confirmAction.id}`);
        store.dispatch(toast("Media deleted"));
        if (selected?._id === confirmAction.id) setSelected(null);
      } else if (confirmAction.type === "media-bulk") {
        const res = await request("post", "/admin/media/bulk-delete", {
          ids: confirmAction.ids,
        });
        setSelectedIds([]);
        store.dispatch(toast(`Deleted ${res.deletedCount || 0} media files`));
      } else if (confirmAction.type === "email-clear") {
        const params = new URLSearchParams();
        if (confirmAction.filteredOnly) {
          if (status) params.set("status", status);
          if (emailType) params.set("emailType", emailType);
        }
        const qs = params.toString() ? `?${params}` : "";
        const res = await request("delete", `/admin/emails${qs}`);
        store.dispatch(
          toast(`Cleared ${res.deletedCount || 0} email activity logs`),
        );
      } else if (confirmAction.type === "media-cleanup") {
        await request("post", "/admin/media/cleanup", {});
        store.dispatch(toast("Cleanup finished"));
      } else if (confirmAction.type === "inquiry-single") {
        await request("delete", `/admin/inquiries/${confirmAction.id}`);
        store.dispatch(toast("Inquiry deleted"));
        if (selected?._id === confirmAction.id) setSelected(null);
      } else if (confirmAction.type === "inquiry-bulk") {
        const res = await request("post", "/admin/inquiries/bulk-delete", {
          ids: confirmAction.ids,
        });
        setSelectedIds([]);
        store.dispatch(toast(`Deleted ${res.deletedCount || 0} inquiries`));
      } else if (confirmAction.type === "article-single") {
        await request("delete", `/admin/articles/${confirmAction.id}`);
        store.dispatch(toast("Article deleted"));
        if (editor?._id === confirmAction.id) setEditor(null);
      } else if (confirmAction.type === "article-bulk") {
        const res = await request("post", "/admin/articles/bulk-delete", {
          ids: confirmAction.ids,
        });
        setSelectedIds([]);
        store.dispatch(toast(`Deleted ${res.deletedCount || 0} articles`));
      } else if (confirmAction.type === "policy-single") {
        const res = await request("delete", `/admin/policies/${confirmAction.id}`);
        if (res?.publicSettings) store.dispatch(updateSettings(res.publicSettings));
        store.dispatch(toast("Legal page deleted"));
        if (editor?._id === confirmAction.id) setEditor(null);
      } else if (confirmAction.type === "policy-bulk") {
        const res = await request("post", "/admin/policies/bulk-delete", {
          ids: confirmAction.ids,
        });
        if (res?.publicSettings) store.dispatch(updateSettings(res.publicSettings));
        setSelectedIds([]);
        store.dispatch(toast(`Deleted ${res.deletedCount || 0} legal pages`));
      } else if (confirmAction.type === "audit-single") {
        await request("delete", `/admin/audit/${confirmAction.id}`);
        store.dispatch(toast("Audit log deleted"));
        if (selected?._id === confirmAction.id) setSelected(null);
      } else if (confirmAction.type === "audit-bulk") {
        const res = await request("post", "/admin/audit/bulk-delete", {
          ids: confirmAction.ids,
        });
        setSelectedIds([]);
        store.dispatch(toast(`Deleted ${res.deletedCount || 0} audit logs`));
      } else if (confirmAction.type === "audit-clear") {
        const qs =
          confirmAction.actionOnly && auditActionFilter
            ? `?auditAction=${encodeURIComponent(auditActionFilter)}`
            : "";
        const res = await request("delete", `/admin/audit${qs}`);
        setSelectedIds([]);
        store.dispatch(toast(`Cleared ${res.deletedCount || 0} audit logs`));
      } else if (confirmAction.type === "incident-single") {
        await request("delete", `/admin/incidents/${confirmAction.id}`);
        store.dispatch(toast("System status deleted"));
        if (editor?._id === confirmAction.id) setEditor(null);
      } else if (confirmAction.type === "incident-bulk") {
        const res = await request("post", "/admin/incidents/bulk-delete", {
          ids: confirmAction.ids,
        });
        setSelectedIds([]);
        store.dispatch(
          toast(`Deleted ${res.deletedCount || 0} system status entries`),
        );
      }
      setConfirmAction(null);
      await data.reload();
    } catch (err) {
      showError(err);
    } finally {
      setBusyAction(false);
    }
  }

  async function togglePolicyPublish(row) {
    try {
      const res = await action(
        "patch",
        `/admin/policies/${row._id}`,
        { published: row.published === false },
        data.reload,
      );
      if (res?.publicSettings) store.dispatch(updateSettings(res.publicSettings));
      store.dispatch(
        toast(row.published === false ? "Legal page published" : "Set to draft"),
      );
    } catch {}
  }

  async function update(event) {
    event.preventDefault();
    const form = Object.fromEntries(new FormData(event.currentTarget));
    try {
      if (module === "users")
        await action(
          "patch",
          `/admin/users/${selected._id}`,
          { action: form.action, reason: form.reason },
          data.reload,
        );
      if (module === "reports")
        await action(
          "patch",
          `/admin/reports/${selected._id}`,
          { status: form.status, note: form.note, warning: form.warning },
          data.reload,
        );
      if (module === "inquiries")
        await action(
          "patch",
          `/admin/inquiries/${selected._id}`,
          { status: form.status, reply: form.reply },
          data.reload,
        );
      setSelected(null);
    } catch {}
  }

  async function save(event) {
    event.preventDefault();
    const form = Object.fromEntries(new FormData(event.currentTarget));
    try {
      if (module === "settings") {
        let value;
        try {
          value = JSON.parse(form.value);
        } catch {
          value = form.value;
        }
        const res = await action(
          "put",
          `/admin/settings/${form.key}`,
          { value },
          data.reload,
        );
        store.dispatch(
          updateSettings(
            res?.publicSettings || (await request("get", "/public/settings")),
          ),
        );
      }
      if (module === "articles")
        await action(
          "post",
          "/admin/articles",
          {
            ...form,
            published: form.published === "on",
            order: Number(form.order || 0),
            ...(editor._id && { id: editor._id }),
          },
          data.reload,
        );
      if (module === "policies") {
        const res = await action(
          "post",
          "/admin/policies",
          {
            ...form,
            slug: String(form.slug || "").trim().toLowerCase(),
            published: form.published === "on",
            ...(editor._id && { id: editor._id }),
          },
          data.reload,
        );
        if (res?.publicSettings) {
          store.dispatch(updateSettings(res.publicSettings));
        }
      }
      if (module === "incidents")
        await action(
          "post",
          "/admin/incidents",
          { ...form, ...(editor._id && { id: editor._id }) },
          data.reload,
        );
      setEditor(null);
    } catch {}
  }

  if (!fields[module])
    return (
      <div className="admin-page">
        <h1>Page unavailable</h1>
      </div>
    );

  const bulkConfig = {
    reports: {
      type: "report-bulk",
      title: "Delete selected reports",
      body: `Permanently delete ${selectedIds.length} selected report records?`,
    },
    media: {
      type: "media-bulk",
      title: "Delete selected media",
      body: `Permanently delete ${selectedIds.length} selected media files from storage and database?`,
    },
    inquiries: {
      type: "inquiry-bulk",
      title: "Delete selected inquiries",
      body: `Permanently delete ${selectedIds.length} selected contact inquiries?`,
    },
    articles: {
      type: "article-bulk",
      title: "Delete selected help articles",
      body: `Permanently delete ${selectedIds.length} selected help center articles?`,
    },
    policies: {
      type: "policy-bulk",
      title: "Delete selected legal pages",
      body: `Permanently delete ${selectedIds.length} selected legal pages?`,
    },
    incidents: {
      type: "incident-bulk",
      title: "Delete selected system status entries",
      body: `Permanently delete ${selectedIds.length} selected system status entries?`,
    },
    audit: {
      type: "audit-bulk",
      title: "Delete selected audit logs",
      body: `Permanently delete ${selectedIds.length} selected audit log records?`,
    },
  }[module];

  return (
    <div className="admin-page">
      <header className="section-heading">
        <div>
          <h1>{title}</h1>
          <p>
            Manage {title.toLowerCase()} for Keep in Touch
            {module === "media" && payload.summary
              ? ` • Total ${Number(
                  payload.summary.totalCount || 0,
                ).toLocaleString()} files (${formatBytes(
                  payload.summary.totalBytes || 0,
                )})`
              : ""}
            .
          </p>
        </div>
        <div className="admin-header-actions">
          {editTypes.has(module) && (
            <button
              className="btn btn-primary"
              onClick={() => {
                setKey("brand");
                setEditor(
                  module === "articles" || module === "policies"
                    ? { published: true }
                    : {},
                );
              }}
            >
              {module === "settings" ? "Edit configuration" : "Create new"}
            </button>
          )}
          {module === "reports" && (
            <button
              type="button"
              className="btn btn-outline danger-text"
              disabled={!total}
              onClick={() =>
                setConfirmAction({
                  type: "report-clear",
                  statusOnly: Boolean(status),
                  title: "Clear report history",
                  body: status
                    ? `Delete all "${status}" reports from history?`
                    : "Delete all report history records permanently?",
                })
              }
            >
              <Trash2 size={15} /> Clear report history
            </button>
          )}
          {module === "media" && (
            <button
              type="button"
              className="btn btn-outline"
              onClick={() =>
                setConfirmAction({
                  type: "media-cleanup",
                  title: "Clean orphaned media",
                  body: "Remove expired media files that are no longer referenced by any message or avatar?",
                })
              }
            >
              Clean orphaned media
            </button>
          )}
          {module === "emails" && (
            <button
              type="button"
              className="btn btn-outline danger-text"
              disabled={!total}
              onClick={() =>
                setConfirmAction({
                  type: "email-clear",
                  filteredOnly: Boolean(status || emailType),
                  title: "Clear email activity history",
                  body:
                    status || emailType
                      ? "Delete matching email activity records permanently?"
                      : "Delete all email activity history permanently?",
                })
              }
            >
              <Trash2 size={15} /> Clear email history
            </button>
          )}
          {module === "audit" && (
            <button
              type="button"
              className="btn btn-outline danger-text"
              disabled={!total}
              onClick={() =>
                setConfirmAction({
                  type: "audit-clear",
                  actionOnly: Boolean(auditActionFilter),
                  title: "Clear audit logs",
                  body: auditActionFilter
                    ? `Delete all "${auditActionFilter}" audit logs permanently?`
                    : "Delete all audit logs permanently?",
                })
              }
            >
              <Trash2 size={15} /> Clear audit logs
            </button>
          )}
        </div>
      </header>

      {module === "media" && (
        <MediaCategoryCards
          summary={payload.summary}
          activeType={mediaType}
          onSelect={(nextType) => {
            setMediaType(nextType);
            setPage(1);
            setSelectedIds([]);
          }}
        />
      )}

      <div className="admin-filters">
        <div className="search-box">
          <Search size={18} />
          <input
            placeholder={
              module === "inquiries"
                ? "Search name, email, subject, reference…"
                : module === "audit"
                  ? "Search email, phone, username, ID, action, IP…"
                  : `Search ${title.toLowerCase()}…`
            }
            aria-label="Search"
            value={search}
            onChange={setFilter(setSearch)}
          />
        </div>

        {module === "users" && (
          <>
            <select
              aria-label="User status"
              className="form-select"
              value={status}
              onChange={setFilter(setStatus)}
            >
              <option value="">All statuses</option>
              {["active", "suspended", "banned", "deleted"].map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
            <select
              aria-label="Email verification"
              className="form-select"
              value={verified}
              onChange={setFilter(setVerified)}
            >
              <option value="">All verification</option>
              <option value="true">Email verified</option>
              <option value="false">Email unverified</option>
            </select>
            <select
              aria-label="Phone verification"
              className="form-select"
              value={phoneVerified}
              onChange={setFilter(setPhoneVerified)}
            >
              <option value="">All phone status</option>
              <option value="true">Phone verified</option>
              <option value="false">Phone unverified</option>
            </select>
            <select
              aria-label="User role"
              className="form-select"
              value={role}
              onChange={setFilter(setRole)}
            >
              <option value="">All roles</option>
              <option value="user">User</option>
              <option value="admin">Admin</option>
            </select>
            <select
              aria-label="Recent activity"
              className="form-select"
              value={activity}
              onChange={setFilter(setActivity)}
            >
              <option value="">Any activity</option>
              <option value="7d">Active last 7 days</option>
              <option value="30d">Active last 30 days</option>
              <option value="never">Never active</option>
            </select>
          </>
        )}

        {module === "groups" && (
          <>
            <select
              aria-label="Group size"
              className="form-select"
              value={groupSize}
              onChange={setFilter(setGroupSize)}
            >
              <option value="">All sizes</option>
              <option value="small">Small (≤ 5)</option>
              <option value="medium">Medium (6–20)</option>
              <option value="large">Large (&gt; 20)</option>
            </select>
            <select
              aria-label="Reports filter"
              className="form-select"
              value={hasReports}
              onChange={setFilter(setHasReports)}
            >
              <option value="">All report states</option>
              <option value="yes">Has reports</option>
              <option value="no">No reports</option>
            </select>
            <select
              aria-label="Member add permission"
              className="form-select"
              value={addPerm}
              onChange={setFilter(setAddPerm)}
            >
              <option value="">All permissions</option>
              <option value="admins">Admins add members</option>
              <option value="members">Members add members</option>
            </select>
          </>
        )}

        {module === "reports" && (
          <>
            <select
              aria-label="Report status"
              className="form-select"
              value={status}
              onChange={setFilter(setStatus)}
            >
              <option value="">All statuses</option>
              {["pending", "reviewed", "resolved", "dismissed"].map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
            <select
              aria-label="Report target type"
              className="form-select"
              value={targetType}
              onChange={setFilter(setTargetType)}
            >
              <option value="">All target types</option>
              <option value="user">User profile</option>
              <option value="group">Group chat</option>
              <option value="message">Message</option>
            </select>
          </>
        )}

        {module === "media" && (
          <>
            <select
              aria-label="Media category"
              className="form-select"
              value={mediaType}
              onChange={setFilter(setMediaType)}
            >
              <option value="">All media types</option>
              <option value="photos">Photos</option>
              <option value="videos">Videos</option>
              <option value="docs">Docs</option>
              <option value="voice">Voice notes</option>
            </select>
            <select
              aria-label="Media purpose"
              className="form-select"
              value={purpose}
              onChange={setFilter(setPurpose)}
            >
              <option value="">All purposes</option>
              <option value="attachment">Chat attachments</option>
              <option value="voice">Voice recordings</option>
              <option value="avatar">Profile avatars</option>
              <option value="group-avatar">Group avatars</option>
            </select>
            <select
              aria-label="File size"
              className="form-select"
              value={sizeRange}
              onChange={setFilter(setSizeRange)}
            >
              <option value="">All file sizes</option>
              <option value="small">Under 1 MB</option>
              <option value="medium">1 MB – 10 MB</option>
              <option value="large">Over 10 MB</option>
            </select>
          </>
        )}

        {module === "emails" && (
          <>
            <select
              aria-label="Delivery status"
              className="form-select"
              value={status}
              onChange={setFilter(setStatus)}
            >
              <option value="">All statuses</option>
              <option value="submitted">Submitted</option>
              <option value="failed">Failed</option>
            </select>
            <select
              aria-label="Email type"
              className="form-select"
              value={emailType}
              onChange={setFilter(setEmailType)}
            >
              <option value="">All email types</option>
              {(payload.emailTypes || []).map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </>
        )}

        {module === "inquiries" && (
          <>
            <input
              type="text"
              aria-label="Filter by reference number"
              placeholder="Ref # (e.g. KIT-…)"
              className="form-control admin-ref-input"
              value={referenceFilter}
              onChange={setFilter(setReferenceFilter)}
            />
            <select
              aria-label="Inquiry category"
              className="form-select"
              value={categoryFilter}
              onChange={setFilter(setCategoryFilter)}
            >
              <option value="">All categories</option>
              {(payload.categories || []).map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
            <select
              aria-label="Inquiry status"
              className="form-select"
              value={status}
              onChange={setFilter(setStatus)}
            >
              <option value="">All statuses</option>
              {["pending", "in progress", "resolved", "archived"].map(
                (value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ),
              )}
            </select>
          </>
        )}

        {module === "incidents" && (
          <select
            aria-label="Incident status"
            className="form-select"
            value={status}
            onChange={setFilter(setStatus)}
          >
            <option value="">All statuses</option>
            {["investigating", "maintenance", "monitoring", "resolved"].map(
              (value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ),
            )}
          </select>
        )}

        {module === "articles" && (
          <>
            <select
              aria-label="Article category"
              className="form-select"
              value={categoryFilter}
              onChange={setFilter(setCategoryFilter)}
            >
              <option value="">All categories</option>
              {(payload.categories || []).map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
            <select
              aria-label="Published status"
              className="form-select"
              value={publishedFilter}
              onChange={setFilter(setPublishedFilter)}
            >
              <option value="">All visibility</option>
              <option value="true">Published</option>
              <option value="false">Draft</option>
            </select>
          </>
        )}

        {module === "policies" && (
          <>
            <select
              aria-label="Policy document"
              className="form-select"
              value={policySlug}
              onChange={setFilter(setPolicySlug)}
            >
              <option value="">All policies</option>
              {(payload.slugs || [
                "privacy",
                "terms",
                "guidelines",
                "cookies",
              ]).map((slug) => (
                <option key={slug} value={slug}>
                  {slug}
                </option>
              ))}
            </select>
            <select
              aria-label="Published status"
              className="form-select"
              value={publishedFilter}
              onChange={setFilter(setPublishedFilter)}
            >
              <option value="">All states</option>
              <option value="true">Published</option>
              <option value="false">Draft</option>
            </select>
          </>
        )}

        {module === "audit" && (
          <>
            <select
              aria-label="Audit category"
              className="form-select"
              value={auditCategoryFilter}
              onChange={setFilter(setAuditCategoryFilter)}
            >
              <option value="">All categories</option>
              {(payload.categories || [
                "auth",
                "account",
                "moderation",
                "settings",
                "admin",
              ]).map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
            <select
              aria-label="Audit action"
              className="form-select"
              value={auditActionFilter}
              onChange={setFilter(setAuditActionFilter)}
            >
              <option value="">All actions</option>
              {(payload.actions || []).map((act) => (
                <option key={act} value={act}>
                  {act}
                </option>
              ))}
            </select>
            <input
              type="text"
              aria-label="Filter by IP address"
              placeholder="IP address…"
              className="form-control admin-ref-input"
              value={ipFilter}
              onChange={setFilter(setIpFilter)}
            />
          </>
        )}

        {module !== "settings" && (
          <>
            <input
              type="date"
              aria-label="From date"
              title="From date"
              className="form-control admin-date-input"
              value={fromDate}
              onChange={setFilter(setFromDate)}
            />
            <input
              type="date"
              aria-label="To date"
              title="To date"
              className="form-control admin-date-input"
              value={toDate}
              onChange={setFilter(setToDate)}
            />
            <select
              aria-label="Sort order"
              className="form-select"
              value={sort}
              onChange={setFilter(setSort)}
            >
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              {module === "users" && (
                <>
                  <option value="name">Name (A–Z)</option>
                  <option value="lastSeen">Recently active</option>
                </>
              )}
              {module === "groups" && (
                <>
                  <option value="members">Most members</option>
                  <option value="reports">Most reports</option>
                  <option value="name">Name (A–Z)</option>
                </>
              )}
              {module === "reports" && (
                <option value="status">Status</option>
              )}
              {module === "audit" && <option value="action">Action (A–Z)</option>}
              {module === "media" && (
                <>
                  <option value="largest">Largest files</option>
                  <option value="smallest">Smallest files</option>
                  <option value="name">Filename (A–Z)</option>
                </>
              )}
            </select>
          </>
        )}

        {hasActiveFilters && (
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={resetFilters}
          >
            <RotateCcw size={14} /> Reset
          </button>
        )}
      </div>

      {supportsBulkDelete && selectedIds.length > 0 && bulkConfig && (
        <div className="admin-bulk-bar">
          <span>
            <strong>{selectedIds.length}</strong> selected
          </span>
          <div className="d-flex gap-2">
            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={() =>
                setConfirmAction({
                  ...bulkConfig,
                  ids: selectedIds,
                })
              }
            >
              <Trash2 size={14} /> Delete selected ({selectedIds.length})
            </button>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => setSelectedIds([])}
            >
              Clear selection
            </button>
          </div>
        </div>
      )}

      <div className="workspace-card admin-table-wrap">
        {data.loading ? (
          <Busy />
        ) : data.error ? (
          <p className="form-error p-3">{data.error}</p>
        ) : (
          <table className="admin-table">
            <thead>
              <tr>
                {supportsBulkDelete && (
                  <th className="admin-check-col">
                    <input
                      type="checkbox"
                      aria-label="Select all on page"
                      checked={allSelectedOnPage}
                      onChange={toggleAllOnPage}
                    />
                  </th>
                )}
                {fields[module].map((field) => (
                  <th key={field}>{labels[field] || field}</th>
                ))}
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row._id || row.key}>
                  {supportsBulkDelete && (
                    <td className="admin-check-col">
                      <input
                        type="checkbox"
                        aria-label={`Select ${row._id}`}
                        checked={selectedIds.includes(row._id)}
                        onChange={() => toggleRowSelection(row._id)}
                      />
                    </td>
                  )}
                  {fields[module].map((field) => (
                    <td key={field}>{format(field, row[field])}</td>
                  ))}
                  <td>
                    <div className="d-flex gap-2 flex-wrap">
                      <button
                        className="btn btn-outline btn-sm"
                        onClick={() => {
                          if (editTypes.has(module)) {
                            setKey(row.key || "brand");
                            setEditor(row);
                          } else if (module === "users")
                            request("get", `/admin/users/${row._id}`)
                              .then((details) =>
                                setSelected({
                                  ...details.user,
                                  messages: details.messages,
                                  calls: details.calls,
                                }),
                              )
                              .catch(showError);
                          else setSelected(row);
                        }}
                      >
                        {editTypes.has(module) ? "Edit" : "View"}
                      </button>
                      {module === "policies" && (
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() => togglePolicyPublish(row)}
                        >
                          {row.published === false ? "Publish" : "Draft"}
                        </button>
                      )}
                      {module === "users" && row.role !== "admin" && (
                        <button
                          type="button"
                          className="btn btn-outline btn-sm danger-text"
                          onClick={() => setDeleteTarget(row)}
                        >
                          <Trash2 size={14} /> Delete
                        </button>
                      )}
                      {module === "reports" && (
                        <button
                          type="button"
                          className="btn btn-outline btn-sm danger-text"
                          onClick={() =>
                            setConfirmAction({
                              type: "report-single",
                              id: row._id,
                              title: "Delete report",
                              body: "Permanently delete this report record from history?",
                            })
                          }
                        >
                          <Trash2 size={14} /> Delete
                        </button>
                      )}
                      {module === "media" && (
                        <button
                          type="button"
                          className="btn btn-outline btn-sm danger-text"
                          onClick={() =>
                            setConfirmAction({
                              type: "media-single",
                              id: row._id,
                              title: "Delete media file",
                              body: `Permanently delete "${row.filename || "this media file"}" from storage and database?`,
                            })
                          }
                        >
                          <Trash2 size={14} /> Delete
                        </button>
                      )}
                      {module === "inquiries" && (
                        <button
                          type="button"
                          className="btn btn-outline btn-sm danger-text"
                          onClick={() =>
                            setConfirmAction({
                              type: "inquiry-single",
                              id: row._id,
                              title: "Delete inquiry",
                              body: `Permanently delete inquiry ${row.reference || ""}?`,
                            })
                          }
                        >
                          <Trash2 size={14} /> Delete
                        </button>
                      )}
                      {module === "articles" && (
                        <button
                          type="button"
                          className="btn btn-outline btn-sm danger-text"
                          onClick={() =>
                            setConfirmAction({
                              type: "article-single",
                              id: row._id,
                              title: "Delete help article",
                              body: `Permanently delete "${row.title}" from the Help center?`,
                            })
                          }
                        >
                          <Trash2 size={14} /> Delete
                        </button>
                      )}
                      {module === "policies" && (
                        <button
                          type="button"
                          className="btn btn-outline btn-sm danger-text"
                          onClick={() =>
                            setConfirmAction({
                              type: "policy-single",
                              id: row._id,
                              title: "Delete legal page",
                              body: `Permanently delete "${row.title}" (/${row.slug} v${row.version})?`,
                            })
                          }
                        >
                          <Trash2 size={14} /> Delete
                        </button>
                      )}
                      {module === "incidents" && (
                        <button
                          type="button"
                          className="btn btn-outline btn-sm danger-text"
                          onClick={() =>
                            setConfirmAction({
                              type: "incident-single",
                              id: row._id,
                              title: "Delete system status",
                              body: `Permanently delete "${row.title || "this system status entry"}"?`,
                            })
                          }
                        >
                          <Trash2 size={14} /> Delete
                        </button>
                      )}
                      {module === "audit" && (
                        <button
                          type="button"
                          className="btn btn-outline btn-sm danger-text"
                          onClick={() =>
                            setConfirmAction({
                              type: "audit-single",
                              id: row._id,
                              title: "Delete audit log",
                              body: "Permanently delete this audit log entry?",
                            })
                          }
                        >
                          <Trash2 size={14} /> Delete
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {!data.loading && !data.error && !rows.length && (
          <p className="muted p-3">No records found.</p>
        )}
        {!data.loading && !data.error && (
          <PaginationBar
            page={currentPage}
            pages={pages}
            total={total}
            limit={limit}
            onPageChange={(nextPage) => setPage(nextPage)}
            onLimitChange={(nextLimit) => {
              setLimit(nextLimit);
              setPage(1);
            }}
          />
        )}
      </div>

      {selected && (
        <Modal title={`${title} details`} close={() => setSelected(null)}>
          <dl className="admin-detail">
            {Object.entries(selected)
              .filter(([name]) => !["__v", "_id"].includes(name))
              .map(([name, value]) => (
                <React.Fragment key={name}>
                  <dt>{labels[name] || name}</dt>
                  <dd>{format(name, value)}</dd>
                </React.Fragment>
              ))}
          </dl>
          {["users", "reports", "inquiries"].includes(module) && (
            <form onSubmit={update}>
              {module === "users" && (
                <>
                  <Field label="Action">
                    <select className="form-select" name="action">
                      {[
                        ["suspended", "Suspend"],
                        ["banned", "Ban"],
                        ["active", "Restore"],
                        ["revoke", "Revoke sessions"],
                        ["delete", "Delete account"],
                      ].map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Reason" name="reason" required minLength={3} />
                </>
              )}
              {module === "reports" && (
                <>
                  <Field label="Status">
                    <select
                      name="status"
                      className="form-select"
                      defaultValue={selected.status}
                    >
                      {["pending", "reviewed", "resolved", "dismissed"].map(
                        (value) => (
                          <option key={value}>{value}</option>
                        ),
                      )}
                    </select>
                  </Field>
                  <Field label="Internal note">
                    <textarea
                      className="form-control"
                      name="note"
                      defaultValue={selected.note}
                    />
                  </Field>
                  {selected.target && (
                    <Field label="Optional account warning">
                      <textarea
                        name="warning"
                        className="form-control"
                        rows={3}
                      />
                    </Field>
                  )}
                </>
              )}
              {module === "inquiries" && (
                <>
                  <Field label="Status">
                    <select
                      className="form-select"
                      name="status"
                      defaultValue={selected.status}
                    >
                      {["pending", "in progress", "resolved", "archived"].map(
                        (value) => (
                          <option key={value}>{value}</option>
                        ),
                      )}
                    </select>
                  </Field>
                  <Field label="Reply via email">
                    <textarea className="form-control" name="reply" rows={4} />
                    <small className="muted">
                      The reply email automatically includes reference{" "}
                      <strong>{selected.reference}</strong> and the user&apos;s
                      original message.
                    </small>
                  </Field>
                </>
              )}
              <div className="button-row">
                <button
                  className="btn btn-primary"
                  disabled={module === "users" && selected.role === "admin"}
                >
                  Save changes
                </button>
                {module === "users" && selected.role !== "admin" && (
                  <button
                    type="button"
                    className="btn btn-outline danger-text"
                    onClick={() => {
                      const target = selected;
                      setSelected(null);
                      setDeleteTarget(target);
                    }}
                  >
                    <Trash2 size={15} /> Permanently delete user
                  </button>
                )}
                {module === "reports" && (
                  <button
                    type="button"
                    className="btn btn-outline danger-text"
                    onClick={() =>
                      setConfirmAction({
                        type: "report-single",
                        id: selected._id,
                        title: "Delete report",
                        body: "Permanently delete this report record from history?",
                      })
                    }
                  >
                    <Trash2 size={15} /> Delete report
                  </button>
                )}
                {module === "inquiries" && (
                  <button
                    type="button"
                    className="btn btn-outline danger-text"
                    onClick={() =>
                      setConfirmAction({
                        type: "inquiry-single",
                        id: selected._id,
                        title: "Delete inquiry",
                        body: `Permanently delete inquiry ${selected.reference || ""}?`,
                      })
                    }
                  >
                    <Trash2 size={15} /> Delete inquiry
                  </button>
                )}
              </div>
            </form>
          )}
          {module === "media" && (
            <div className="button-row">
              <button
                type="button"
                className="btn btn-danger"
                onClick={() =>
                  setConfirmAction({
                    type: "media-single",
                    id: selected._id,
                    title: "Delete media file",
                    body: `Permanently delete "${selected.filename || "this media file"}" from storage and database?`,
                  })
                }
              >
                <Trash2 size={15} /> Delete media
              </button>
            </div>
          )}
          {module === "audit" && (
            <div className="button-row">
              <button
                type="button"
                className="btn btn-danger"
                onClick={() =>
                  setConfirmAction({
                    type: "audit-single",
                    id: selected._id,
                    title: "Delete audit log",
                    body: "Permanently delete this audit log entry?",
                  })
                }
              >
                <Trash2 size={15} /> Delete log
              </button>
            </div>
          )}
        </Modal>
      )}

      {confirmAction && (
        <Modal
          title={confirmAction.title}
          close={() => !busyAction && setConfirmAction(null)}
        >
          <p>{confirmAction.body}</p>
          <div className="button-row">
            <button
              type="button"
              className="btn btn-outline"
              disabled={busyAction}
              onClick={() => setConfirmAction(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-danger"
              disabled={busyAction}
              onClick={runConfirmedAction}
            >
              {busyAction ? "Processing…" : "Confirm"}
            </button>
          </div>
        </Modal>
      )}

      {deleteTarget && (
        <Modal title="Delete user" close={() => setDeleteTarget(null)}>
          <form
            onSubmit={async (event) => {
              event.preventDefault();
              const reason = new FormData(event.currentTarget)
                .get("reason")
                ?.trim();
              try {
                await request("delete", `/admin/users/${deleteTarget._id}`, {
                  reason: reason || "Removed by administrator",
                });
                await data.reload();
                setDeleteTarget(null);
                store.dispatch(toast("User deleted"));
              } catch (err) {
                showError(err);
              }
            }}
          >
            <p>
              Permanently delete <strong>{deleteTarget.name}</strong> (@
              {deleteTarget.username})? Their sessions, connections, and account
              record will be removed immediately.
            </p>
            <Field
              label="Reason"
              name="reason"
              defaultValue="Removed by administrator"
              required
              minLength={3}
            />
            <div className="button-row">
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => setDeleteTarget(null)}
              >
                Cancel
              </button>
              <button className="btn btn-danger">Permanently delete</button>
            </div>
          </form>
        </Modal>
      )}

      {editor && (
        <Modal
          title={`${editor._id ? "Edit" : "Create"} ${title.toLowerCase()}`}
          close={() => setEditor(null)}
        >
          <form onSubmit={save}>
            {module === "settings" && (
              <>
                <Field label="Setting">
                  <select
                    className="form-select"
                    name="key"
                    value={key}
                    onChange={(event) => setKey(event.target.value)}
                  >
                    {[
                      "brand",
                      "home",
                      "features",
                      "about",
                      "footer",
                      "faq",
                      "announcement",
                      "maintenance",
                      "metadata",
                      "registration",
                      "uploads",
                      "calling",
                      "reporting",
                      "invitation",
                    ].map((value) => (
                      <option key={value}>{value}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Value (JSON for structured settings)">
                  <textarea
                    key={key}
                    className="form-control"
                    name="value"
                    rows={6}
                    defaultValue={
                      typeof rows.find((row) => row.key === key)?.value ===
                      "string"
                        ? rows.find((row) => row.key === key).value
                        : JSON.stringify(
                            rows.find((row) => row.key === key)?.value ??
                              settingDefaults[key] ??
                              true,
                            null,
                            2,
                          )
                    }
                    required
                  />
                </Field>
              </>
            )}
            {module === "articles" && (
              <>
                <Field
                  label="Title"
                  name="title"
                  defaultValue={editor.title}
                  required
                />
                <Field
                  label="Category"
                  name="category"
                  defaultValue={editor.category}
                  required
                />
                <Field label="Article">
                  <textarea
                    name="body"
                    className="form-control"
                    defaultValue={editor.body}
                    rows={7}
                    required
                  />
                </Field>
                <Field
                  label="Order"
                  name="order"
                  type="number"
                  defaultValue={editor.order || 0}
                />
                <label className="checkbox-row">
                  <input
                    name="published"
                    type="checkbox"
                    defaultChecked={editor.published !== false}
                  />{" "}
                  Published
                </label>
              </>
            )}
            {module === "policies" && (
              <>
                <Field label="URL slug (adds to website footer when published)">
                  <input
                    name="slug"
                    list="legal-slug-presets"
                    className="form-control"
                    defaultValue={editor.slug || ""}
                    placeholder="e.g. privacy, terms, acceptable-use"
                    pattern="[a-z0-9]+(-[a-z0-9]+)*"
                    required
                  />
                  <datalist id="legal-slug-presets">
                    {[
                      "privacy",
                      "terms",
                      "guidelines",
                      "cookies",
                      "acceptable-use",
                      "data-protection",
                    ].map((value) => (
                      <option key={value} value={value} />
                    ))}
                  </datalist>
                </Field>
                <Field
                  label="Title"
                  name="title"
                  defaultValue={editor.title || ""}
                  required
                />
                <Field label="Content (Markdown canvas)">
                  <MarkdownCanvas
                    name="body"
                    defaultValue={editor.body || ""}
                  />
                </Field>
                <Field
                  label="Effective date"
                  name="effectiveAt"
                  type="date"
                  defaultValue={
                    editor.effectiveAt?.slice(0, 10) ||
                    new Date().toISOString().slice(0, 10)
                  }
                  required
                />
                <label className="checkbox-row">
                  <input
                    name="published"
                    type="checkbox"
                    defaultChecked={editor.published !== false}
                  />{" "}
                  Published (uncheck to save as Draft and hide from footer)
                </label>
              </>
            )}
            {module === "incidents" && (
              <>
                <Field
                  label="Service"
                  name="service"
                  defaultValue={editor.service}
                  required
                />
                <Field
                  label="Title"
                  name="title"
                  defaultValue={editor.title}
                  required
                />
                <Field label="Details">
                  <textarea
                    className="form-control"
                    name="detail"
                    defaultValue={editor.detail}
                    required
                  />
                </Field>
                <Field label="Status">
                  <select
                    className="form-select"
                    name="status"
                    defaultValue={editor.status}
                  >
                    {[
                      "investigating",
                      "maintenance",
                      "monitoring",
                      "resolved",
                    ].map((value) => (
                      <option key={value}>{value}</option>
                    ))}
                  </select>
                </Field>
              </>
            )}
            <div className="button-row">
              <button className="btn btn-primary">Save</button>
              {module === "articles" && editor._id && (
                <button
                  type="button"
                  className="btn btn-outline danger-text"
                  onClick={() =>
                    setConfirmAction({
                      type: "article-single",
                      id: editor._id,
                      title: "Delete help article",
                      body: `Permanently delete "${editor.title}" from the Help center?`,
                    })
                  }
                >
                  Delete
                </button>
              )}
              {module === "policies" && editor._id && (
                <button
                  type="button"
                  className="btn btn-outline danger-text"
                  onClick={() =>
                    setConfirmAction({
                      type: "policy-single",
                      id: editor._id,
                      title: "Delete legal page",
                      body: `Permanently delete "${editor.title}" (/${editor.slug} v${editor.version})?`,
                    })
                  }
                >
                  Delete
                </button>
              )}
              {module === "incidents" && editor._id && (
                <button
                  type="button"
                  className="btn btn-outline danger-text"
                  onClick={() =>
                    setConfirmAction({
                      type: "incident-single",
                      id: editor._id,
                      title: "Delete system status",
                      body: `Permanently delete "${editor.title || "this system status entry"}"?`,
                    })
                  }
                >
                  Delete
                </button>
              )}
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
