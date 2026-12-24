import React, { useEffect, useRef, useState } from "react";
import {
  Link,
  NavLink,
  Outlet,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeft,
  Ban,
  Bell,
  Check,
  ChevronRight,
  Copy,
  Laptop,
  Info,
  Lock,
  LogOut,
  MessageCircle,
  Palette,
  Pencil,
  Phone,
  Play,
  Search,
  Share2,
  ShieldCheck,
  UserMinus,
  UserRound,
  UserRoundPlus,
  Users,
  Video,
  X,
} from "lucide-react";
import {
  Avatar,
  Brand,
  Busy,
  Empty,
  Field,
  Modal,
  ThemeSelect,
  InstallButton,
  dateText,
} from "../components/common";
import { NotificationsList } from "../components/NotificationsDrawer";
import { NotificationPromptModal } from "../components/NotificationPromptModal";
import { PasswordField } from "./Auth";
import { useData, action } from "../hooks/useData";
import { useCalls } from "../components/Calls";
import { appVersion, checkAppUpdate, applyAppUpdate } from "../services/appUpdates";
import { playCallTone, ringtones } from "../services/callAudio";
import {
  disablePushSubscription,
  isBrowserNotificationsEnabled,
  notificationSupported,
  syncPushSubscription,
} from "../services/push";
import {
  clearSession,
  profile,
  request,
  showError,
  socket,
  store,
  toast,
} from "../store";

const coreTabs = [
  ["chats", "Messages", MessageCircle],
  ["connections", "People", Users],
  ["calls", "Calls", Phone],
];

const desktopItems = coreTabs;
const mobileItems = coreTabs;

export function WorkspaceLayout() {
  const user = useSelector((state) => state.user);
  const navigate = useNavigate();
  const location = useLocation();
  const inActiveChat = /^\/app\/chats\/[^/]+/.test(location.pathname);
  const showBottomNav =
    location.pathname === "/app/chats" ||
    location.pathname === "/app/chats/" ||
    location.pathname === "/app/groups" ||
    location.pathname === "/app/connections" ||
    location.pathname === "/app/calls";

  return (
    <div className={`workspace ${inActiveChat ? "in-active-chat" : ""}`}>
      {/* Slim Obsidian Desktop Left Rail */}
      <aside className="app-rail">
        <div className="rail-brand">
          <Brand small link={false} />
        </div>
        <nav aria-label="Workspace navigation">
          {desktopItems.map(([url, label, Icon]) => {
            const active =
              location.pathname === `/app/${url}` ||
              location.pathname.startsWith(`/app/${url}/`);
            return (
              <NavLink
                key={url}
                to={`/app/${url}`}
                title={label}
                className={active ? "active" : ""}
              >
                {active && (
                  <motion.span
                    layoutId="desktopRailPill"
                    className="rail-active-pill"
                    transition={{ type: "spring", stiffness: 450, damping: 34 }}
                  />
                )}
                <span className="rail-link-inner">
                  <Icon size={20} />
                  <span>{label}</span>
                </span>
              </NavLink>
            );
          })}
        </nav>
        <div className="rail-bottom">
          <InstallButton compact className="rail-install" />
          <Link to="/app/profile" title="Profile" className="rail-avatar-link">
            <Avatar person={user} size={36} />
          </Link>
          <button
            type="button"
            className="dark-circle-btn rail-logout"
            aria-label="Log out"
            title="Log out"
            onClick={async () => {
              try {
                await request("post", "/auth/logout");
                clearSession();
                navigate("/");
              } catch (err) {
                showError(err);
              }
            }}
          >
            <LogOut size={17} />
          </button>
        </div>
      </aside>

      <main className="workspace-main">
        <Outlet />
      </main>
      <NotificationPromptModal />

      {/* Signature Floating Obsidian Pill Bottom Nav (Mobile / Compact — top-level tabs only) */}
      {showBottomNav && (
        <nav className="floating-bottom-nav" aria-label="Mobile navigation">
          {mobileItems.map(([url, label, Icon]) => {
            const active =
              location.pathname.startsWith(`/app/${url}`) ||
              (url === "chats" &&
                location.pathname.startsWith("/app/groups"));
            return (
              <NavLink
                key={url}
                to={`/app/${url}`}
                className={`floating-nav-item ${active ? "active" : ""}`}
              >
                <span className="floating-nav-icon-wrap">
                  {active && (
                    <motion.span
                      layoutId="mobileDockPill"
                      className="floating-nav-active-bg"
                      transition={{
                        type: "spring",
                        stiffness: 460,
                        damping: 32,
                      }}
                    />
                  )}
                  <Icon size={18} />
                </span>
                <span className="floating-nav-label">{label}</span>
              </NavLink>
            );
          })}
        </nav>
      )}
    </div>
  );
}

function SectionHeading({ title, description, children }) {
  return (
    <div className="obsidian-page-header">
      <div className="obsidian-page-header-inner">
        <div>
          <h1>{title}</h1>
          <p>{description}</p>
        </div>
        {children}
      </div>
    </div>
  );
}

export function NotificationsPage() {
  return (
    <div className="workspace-page sheet-page">
      <SectionHeading
        title="Notifications"
        description="Messages, call alerts, requests, and updates."
      />
      <div className="page-sheet">
        <div className="workspace-card">
          <NotificationsList />
        </div>
      </div>
    </div>
  );
}

export function Connections() {
  const data = useData("/users/connections");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searched, setSearched] = useState(false);
  const [invitation, setInvitation] = useState("");
  const [tab, setTab] = useState("all");
  const navigate = useNavigate();
  useEffect(() => {
    const handler = () => data.reload();
    socket.on("notification", handler);
    return () => socket.off("notification", handler);
  }, []);
  async function search(event) {
    event.preventDefault();
    try {
      setResults(
        await request("get", "/users/search", null, { params: { q: query } }),
      );
      setSearched(true);
    } catch (err) {
      showError(err);
    }
  }
  async function invite() {
    try {
      const result = await request("post", "/users/invitations", {});
      setInvitation(result.url);
    } catch (err) {
      showError(err);
    }
  }

  const incomingCount = data.data.filter(
    (row) => row.state === "pending" && row.incoming,
  ).length;
  const outgoingCount = data.data.filter(
    (row) => row.state === "pending" && !row.incoming,
  ).length;
  const visibleRows = data.data.filter((row) =>
    tab === "all"
      ? row.state === "accepted"
      : row.state === "pending" && row.incoming === (tab === "incoming"),
  );

  return (
    <div className="kit-people-page">
      <div className="kit-people-container">
        {/* Clean Non-Overlapping Header Row */}
        <header className="kit-people-header">
          <div className="kit-people-title">
            <h1>Connections</h1>
            <p>Find the people you want to stay close to.</p>
          </div>
          <button
            type="button"
            className="cream-pill-btn kit-invite-btn"
            onClick={invite}
          >
            <UserRoundPlus size={16} />
            <span className="invite-label-full">Invite a friend</span>
            <span className="invite-label-short">Invite</span>
          </button>
        </header>

        {/* Invitation Share Card */}
        {invitation && (
          <div className="kit-people-card invitation-card">
            <h3>Share your personal invitation</h3>
            <input
              aria-label="Invitation link"
              className="form-control kit-dark-input"
              value={invitation}
              readOnly
            />
            <div className="button-row">
              <button
                type="button"
                className="cream-pill-btn btn-sm-pill"
                onClick={() =>
                  navigator.clipboard
                    .writeText(invitation)
                    .then(() => store.dispatch(toast("Link copied")))
                    .catch(showError)
                }
              >
                <Copy size={14} /> Copy
              </button>
              {navigator.share && (
                <button
                  type="button"
                  className="btn btn-outline kit-dark-outline"
                  onClick={() =>
                    navigator
                      .share({ title: "Kit", url: invitation })
                      .catch(() => {})
                  }
                >
                  <Share2 size={14} /> Share
                </button>
              )}
              <button
                type="button"
                className="btn btn-outline kit-dark-outline"
                onClick={() =>
                  action("delete", "/users/invitations")
                    .then(() => setInvitation(""))
                    .catch(() => {})
                }
              >
                Revoke links
              </button>
            </div>
          </div>
        )}

        {/* Unified Integrated Pill Search Bar */}
        <form className="kit-integrated-search" onSubmit={search}>
          <Search size={17} className="kit-search-icon" aria-hidden="true" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search username"
            aria-label="Search username"
            minLength={2}
            required
          />
          <button type="submit" className="cream-pill-btn kit-search-submit">
            Search
          </button>
        </form>

        {/* Search Results */}
        {searched && (
          <section className="kit-people-section">
            <h2 className="kit-section-label">Search results</h2>
            {results.length ? (
              <div className="kit-people-list">
                {results.map((row) => (
                  <div className="kit-conn-card" key={row._id}>
                    <div className="kit-conn-user">
                      <span className="kit-conn-avatar">
                        <Avatar person={row} size={44} />
                      </span>
                      <div className="kit-conn-text">
                        <strong>{row.name}</strong>
                        <small>@{row.username}</small>
                      </div>
                    </div>
                    <div className="kit-conn-actions">
                      <button
                        type="button"
                        className="cream-pill-btn btn-sm-pill"
                        onClick={() =>
                          action(
                            "post",
                            "/users/connections",
                            { user: row._id },
                            data.reload,
                          )
                            .then(() =>
                              store.dispatch(toast("Connection request sent")),
                            )
                            .catch(() => {})
                        }
                      >
                        <UserRoundPlus size={14} />
                        <span>Connect</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="kit-people-empty-inline">No users found.</div>
            )}
          </section>
        )}

        {/* Modern Segmented Tab Control */}
        <div
          className="kit-segmented-tabs"
          role="tablist"
          aria-label="Connection tabs"
        >
          {[
            ["all", "Connections", 0],
            ["incoming", "Requests", incomingCount],
            ["outgoing", "Sent", outgoingCount],
          ].map(([key, label, count]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              className={`kit-seg-tab ${tab === key ? "is-active" : ""}`}
              onClick={() => setTab(key)}
            >
              {tab === key && (
                <motion.span
                  layoutId="connectionsTabPill"
                  className="kit-seg-active-bg"
                  transition={{ type: "spring", stiffness: 440, damping: 34 }}
                />
              )}
              <span className="kit-seg-label">
                <span>{label}</span>
                {count > 0 && <span className="kit-seg-badge">{count}</span>}
              </span>
            </button>
          ))}
        </div>

        {/* Connection Cards List */}
        {data.loading ? (
          <div className="skeleton-list">
            {[0, 1, 2].map((idx) => (
              <div className="skeleton-row kit-conn-card" key={idx}>
                <span className="skeleton-circle" />
                <div className="skeleton-lines">
                  <span className="skeleton-bar w-60" />
                  <span className="skeleton-bar w-40" />
                </div>
              </div>
            ))}
          </div>
        ) : visibleRows.length ? (
          <div className="kit-people-list">
            {visibleRows.map((row) => (
              <div className="kit-conn-card" key={row._id}>
                <div className="kit-conn-user">
                  <span className="kit-conn-avatar">
                    <Avatar person={row.user} size={44} />
                  </span>
                  <div className="kit-conn-text">
                    <strong>{row.user.name}</strong>
                    <small>@{row.user.username}</small>
                  </div>
                </div>

                <div className="kit-conn-actions">
                  {row.state === "accepted" ? (
                    <>
                      <button
                        type="button"
                        className="kit-msg-btn"
                        aria-label={`Message ${row.user.name}`}
                        title="Message"
                        onClick={() =>
                          action("post", "/chat/direct", { user: row.user._id })
                            .then((value) =>
                              navigate(`/app/chats/${value._id}`),
                            )
                            .catch(() => {})
                        }
                      >
                        <MessageCircle size={17} />
                        <span className="kit-msg-label">Message</span>
                      </button>
                      <button
                        type="button"
                        className="kit-icon-danger-btn"
                        aria-label="Remove"
                        title="Remove connection"
                        onClick={() => {
                          if (confirm("Remove connection?"))
                            action(
                              "delete",
                              `/users/connections/${row._id}`,
                              null,
                              data.reload,
                            ).catch(() => {});
                        }}
                      >
                        <UserMinus size={17} />
                      </button>
                    </>
                  ) : row.incoming ? (
                    <>
                      <button
                        type="button"
                        className="kit-msg-btn"
                        aria-label={`Accept ${row.user.name}`}
                        title="Accept request"
                        onClick={() =>
                          action(
                            "patch",
                            `/users/connections/${row._id}`,
                            { action: "accept" },
                            data.reload,
                          ).catch(() => {})
                        }
                      >
                        <Check size={17} />
                        <span className="kit-msg-label">Accept</span>
                      </button>
                      <button
                        type="button"
                        className="kit-icon-danger-btn"
                        aria-label="Decline"
                        title="Decline request"
                        onClick={() =>
                          action(
                            "patch",
                            `/users/connections/${row._id}`,
                            { action: "reject" },
                            data.reload,
                          ).catch(() => {})
                        }
                      >
                        <X size={17} />
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-outline kit-dark-outline kit-cancel-btn"
                      onClick={() =>
                        action(
                          "delete",
                          `/users/connections/${row._id}`,
                          null,
                          data.reload,
                        ).catch(() => {})
                      }
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="kit-people-empty">
            <span className="kit-people-empty-icon">
              <Users size={24} />
            </span>
            <h3>
              {tab === "all"
                ? "Your people will appear here"
                : tab === "incoming"
                  ? "No pending requests"
                  : "No sent requests"}
            </h3>
            <p>Search usernames or share an invite link to connect.</p>
          </div>
        )}
      </div>
    </div>
  );
}

export function CallHistory() {
  const data = useData("/calls");
  const calls = useCalls();
  useEffect(() => {
    const reload = () => data.reload();
    socket.on("call:end", reload);
    socket.on("call:accepted", reload);
    socket.on("call:history", reload);
    return () => {
      socket.off("call:end", reload);
      socket.off("call:accepted", reload);
      socket.off("call:history", reload);
    };
  }, []);
  return (
    <div className="workspace-page sheet-page">
      <SectionHeading
        title="Calls"
        description="Your recent voice and video call activity."
      />
      <div className="page-sheet">
        <section className="workspace-card">
          {data.loading ? (
            <Busy />
          ) : data.data.length ? (
            data.data.map((row) => (
              <div className="people-row" key={row._id}>
                <Avatar person={row.peer} />
                <div>
                  <strong>{row.peer?.name || "Unavailable user"}</strong>
                  <small>
                    {row.type} · {row.direction} · {row.status} ·{" "}
                    {dateText(row.createdAt)}
                    {row.answeredAt && row.endedAt
                      ? ` · ${Math.floor((new Date(row.endedAt) - new Date(row.answeredAt)) / 1000)}s`
                      : ""}
                  </small>
                </div>
                {row.peer && (
                  <button
                    className="lavender-circle-btn"
                    onClick={() =>
                      calls.start(row.conversation, row.type, row.peer)
                    }
                    aria-label="Call again"
                  >
                    {row.type === "video" ? <Video size={17} /> : <Phone size={17} />}
                  </button>
                )}
              </div>
            ))
          ) : (
            <Empty title="No calls yet" Icon={Phone}>
              Your voice and video call history will appear here.
            </Empty>
          )}
        </section>
      </div>
    </div>
  );
}

export function Profile() {
  const user = useSelector((state) => state.user);
  const dispatch = useDispatch();
  const [uploading, setUploading] = useState(false);
  async function submit(event) {
    event.preventDefault();
    try {
      dispatch(
        profile(
          await request(
            "patch",
            "/users/me",
            Object.fromEntries(new FormData(event.currentTarget)),
          ),
        ),
      );
      store.dispatch(toast("Profile saved"));
    } catch (err) {
      showError(err);
    }
  }
  async function upload(event) {
    const file = event.target.files[0];
    if (!file) return;
    setUploading(true);
    try {
      const form = new FormData();
      form.append("category", "avatar");
      form.append("file", file);
      await request("post", "/media", form);
      dispatch(profile(await request("get", "/users/me")));
    } catch (err) {
      showError(err);
    } finally {
      setUploading(false);
    }
  }
  return (
    <div className="workspace-page sheet-page">
      <SectionHeading
        title="Your profile"
        description="Make Keep in Touch feel like you."
      />
      <div className="page-sheet">
        <section className="form-card profile-card">
          <div className="profile-picture">
            <Avatar person={user} size={86} />
            <label className="cream-pill-btn">
              {uploading ? "Uploading…" : "Change photo"}
              <input
                type="file"
                hidden
                accept="image/jpeg,image/png,image/webp"
                disabled={uploading}
                onChange={upload}
              />
            </label>
          </div>
          <form onSubmit={submit}>
            <Field
              label="Full name"
              name="name"
              defaultValue={user.name}
              required
            />
            <Field
              label="Username"
              name="username"
              defaultValue={user.username}
              required
            />
            <Field label="About">
              <textarea
                className="form-control"
                name="about"
                defaultValue={user.about}
                maxLength={300}
              />
            </Field>
            <Field label="Availability">
              <select
                className="form-select"
                name="availability"
                defaultValue={user.availability}
              >
                {["available", "away", "busy"].map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </Field>
            <button className="obsidian-pill-btn">Save profile</button>
          </form>
          <button
            className="btn btn-outline mt-3"
            onClick={() =>
              navigator.clipboard
                .writeText(`${window.location.origin}/u/${user.username}`)
                .then(() => store.dispatch(toast("Public profile link copied")))
                .catch(showError)
            }
          >
            <Copy size={16} /> Copy public profile link
          </button>
          <p className="muted mt-3 mb-1">
            Email: {user.email} · {user.emailVerified ? "Verified" : "Unverified"}
          </p>
          <p className="muted mb-2">
            Phone: {user.phone} · {user.phoneVerified ? "Verified" : "Unverified"}
          </p>
          <Link to="/app/settings">Manage account settings →</Link>
        </section>
      </div>
    </div>
  );
}

const settingsSections = [
  [
    "profile",
    "Account & Profile",
    "Name, username, bio, and profile photo",
    UserRound,
  ],
  [
    "sessions",
    "Linked devices",
    "Active login sessions and remote revoke",
    Laptop,
  ],
  [
    "privacy",
    "Privacy",
    "Photo, online status, last seen, receipts",
    Lock,
  ],
  [
    "notifications",
    "Notifications",
    "Messages, calls, sounds, and ringtones",
    Bell,
  ],
  [
    "security",
    "Security",
    "Email, password, and account deletion",
    ShieldCheck,
  ],
  [
    "appearance",
    "Appearance",
    "Light, dark, system theme, and install app",
    Palette,
  ],
  ["updates", "App updates", "Version and update settings", Info],
  [
    "blocked",
    "Blocked users",
    "Review and unblock contacts",
    Ban,
  ],
];

export function UserSettings() {
  const user = useSelector((state) => state.user);
  const dispatch = useDispatch();
  const sessions = useData("/users/sessions");
  const blocks = useData("/users/blocks");
  const [tab, setTab] = useState(null);
  const [updateStatus, setUpdateStatus] = useState("");
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [ringVolume, setRingVolume] = useState(
    user.notifications.ringtoneVolume ?? 65,
  );
  const preview = useRef(null);
  useEffect(() => {
    setRingVolume(user.notifications.ringtoneVolume ?? 65);
  }, [user.notifications.ringtoneVolume]);
  useEffect(() => () => preview.current?.(), [tab]);
  const [modal, setModal] = useState("");
  const [emailStep, setEmailStep] = useState(false);
  const navigate = useNavigate();

  const activeSection = settingsSections.find(([key]) => key === tab);

  async function save(data) {
    try {
      dispatch(profile(await request("patch", "/users/me", data)));
      store.dispatch(toast("Preferences saved"));
    } catch (err) {
      showError(err);
    }
  }
  async function saveProfile(event) {
    event.preventDefault();
    try {
      dispatch(
        profile(
          await request(
            "patch",
            "/users/me",
            Object.fromEntries(new FormData(event.currentTarget)),
          ),
        ),
      );
      store.dispatch(toast("Profile saved"));
    } catch (err) {
      showError(err);
    }
  }
  async function uploadAvatar(event) {
    const file = event.target.files[0];
    if (!file) return;
    setUploadingAvatar(true);
    try {
      const form = new FormData();
      form.append("category", "avatar");
      form.append("file", file);
      await request("post", "/media", form);
      dispatch(profile(await request("get", "/users/me")));
      store.dispatch(toast("Profile photo updated"));
    } catch (err) {
      showError(err);
    } finally {
      setUploadingAvatar(false);
    }
  }
  async function reauth(value) {
    await request("post", "/auth/reauthenticate", { password: value });
  }
  async function securitySubmit(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    try {
      await reauth(data.current);
      if (modal === "password")
        await request("post", "/users/password", { password: data.password });
      if (modal === "phone") await save({ phone: data.phone });
      if (modal === "email") {
        await request("post", "/users/email", { email: data.email });
        setEmailStep(true);
        return;
      }
      if (modal === "delete") {
        await request("delete", "/users/me", {
          confirmation: data.confirmation,
        });
        clearSession();
        navigate("/");
      }
      setModal("");
      store.dispatch(toast("Account updated"));
    } catch (err) {
      showError(err);
    }
  }
  const [pushNotice, setPushNotice] = useState("");
  const [pushEnabled, setPushEnabled] = useState(isBrowserNotificationsEnabled);
  async function enablePush() {
    try {
      const result = await syncPushSubscription(true);
      setPushEnabled(isBrowserNotificationsEnabled());
      setPushNotice(result.reason || "");
      store.dispatch(
        toast(
          result.mode === "push"
            ? "Push notifications enabled"
            : "Browser notifications enabled",
        ),
      );
    } catch (err) {
      setPushEnabled(isBrowserNotificationsEnabled());
      showError(err);
    }
  }
  async function disablePush() {
    try {
      await disablePushSubscription();
      setPushEnabled(false);
      setPushNotice("");
      store.dispatch(toast("Browser notifications disabled"));
    } catch (err) {
      showError(err);
    }
  }

  return (
    <div className="kit-settings-page">
      {/* Minimal Top Bar */}
      <header className="kit-settings-topbar">
        <button
          type="button"
          className="dark-circle-btn"
          aria-label={tab ? "Back to settings" : "Back to messages"}
          onClick={() => (tab ? setTab(null) : navigate("/app/chats"))}
        >
          <ArrowLeft size={18} />
        </button>
        <h1>{activeSection ? activeSection[1] : "Settings"}</h1>
        {!tab ? (
          <button
            type="button"
            className="dark-circle-btn"
            aria-label="Edit profile"
            title="Edit profile"
            onClick={() => setTab("profile")}
          >
            <Pencil size={17} />
          </button>
        ) : (
          <span className="topbar-spacer" aria-hidden="true" />
        )}
      </header>

      <div className="kit-settings-container">
        <AnimatePresence mode="wait">
          {!tab ? (
            <motion.div
              key="settings-hub"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="kit-settings-hub"
            >
              {/* Centered Profile Hero Section */}
              <section className="kit-settings-hero">
                <div className="kit-settings-avatar-ring">
                  <Avatar person={user} size={88} />
                </div>
                {(user.about || user.availability) && (
                  <span className="kit-settings-status-pill">
                    {user.about || user.availability}
                  </span>
                )}
                <h2>{user.name}</h2>
                <span className="info-handle-pill">@{user.username}</span>
              </section>

              {/* Clean Vertical Settings List (Existing Features Only) */}
              <nav
                className="kit-settings-list"
                aria-label="Settings sections"
              >
                {settingsSections.map(([key, title, subtitle, Icon]) => (
                  <button
                    key={key}
                    type="button"
                    className="kit-settings-row"
                    onClick={() => setTab(key)}
                  >
                    <span className="kit-settings-row-icon">
                      <Icon size={21} strokeWidth={1.85} />
                    </span>
                    <span className="kit-settings-row-copy">
                      <strong>{title}</strong>
                      <small>{subtitle}</small>
                    </span>
                    <ChevronRight size={18} className="kit-settings-chevron" />
                  </button>
                ))}
              </nav>
            </motion.div>
          ) : (
            <motion.section
              key={`section-${tab}`}
              initial={{ opacity: 0, x: 14 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -10 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="kit-settings-panel"
            >
              {tab === "profile" && (
                <>
                  <div className="profile-picture mb-4">
                    <div className="kit-settings-avatar-ring small">
                      <Avatar person={user} size={74} />
                    </div>
                    <label className="cream-pill-btn">
                      {uploadingAvatar ? "Uploading…" : "Change photo"}
                      <input
                        type="file"
                        hidden
                        accept="image/jpeg,image/png,image/webp"
                        disabled={uploadingAvatar}
                        onChange={uploadAvatar}
                      />
                    </label>
                  </div>
                  <form onSubmit={saveProfile}>
                    <Field
                      label="Full name"
                      name="name"
                      defaultValue={user.name}
                      required
                    />
                    <Field
                      label="Username"
                      name="username"
                      defaultValue={user.username}
                      required
                    />
                    <Field label="About">
                      <textarea
                        className="form-control"
                        name="about"
                        defaultValue={user.about}
                        maxLength={300}
                        rows={3}
                      />
                    </Field>
                    <Field label="Availability">
                      <select
                        className="form-select"
                        name="availability"
                        defaultValue={user.availability}
                      >
                        {["available", "away", "busy"].map((value) => (
                          <option key={value}>{value}</option>
                        ))}
                      </select>
                    </Field>
                    <button className="cream-pill-btn w-100 mt-2">
                      Save profile
                    </button>
                  </form>
                  <button
                    type="button"
                    className="btn btn-outline kit-dark-outline w-100 mt-3"
                    onClick={() =>
                      navigator.clipboard
                        .writeText(
                          `${window.location.origin}/u/${user.username}`,
                        )
                        .then(() =>
                          store.dispatch(toast("Public profile link copied")),
                        )
                        .catch(showError)
                    }
                  >
                    <Copy size={16} /> Copy public profile link
                  </button>
                  <div className="kit-meta-note mt-3">
                    <span>
                      Email: {user.email} ·{" "}
                      {user.emailVerified ? "Verified" : "Unverified"}
                    </span>
                    <span>
                      Phone: {user.phone} ·{" "}
                      {user.phoneVerified ? "Verified" : "Unverified"}
                    </span>
                  </div>
                </>
              )}

              {tab === "updates" && (
                <>
                  <div className="setting-row">
                    <div><strong>App version</strong><p>{appVersion}</p></div>
                  </div>
                  <div className="setting-row">
                    <div><strong>Check for updates</strong><p>Check for a newer version of Kit.</p></div>
                    <button type="button" className="btn btn-outline" disabled={checkingUpdate}
                      onClick={async () => {
                        setCheckingUpdate(true);
                        setUpdateStatus("");
                        try {
                          const status = await checkAppUpdate();
                          setUpdateStatus({
                            ready: "An update is ready to install.",
                            current: "No newer version was found.",
                            unavailable: "Updates are unavailable in this browser session.",
                            failed: "The update could not be prepared. Try again.",
                          }[status]);
                        } catch {
                          setUpdateStatus("Could not check for updates. Try again.");
                        } finally {
                          setCheckingUpdate(false);
                        }
                      }}>
                      {checkingUpdate ? "Checking…" : "Check for updates"}
                    </button>
                  </div>
                  {updateStatus && <p role="status" className="muted">{updateStatus}</p>}
                  {updateStatus === "An update is ready to install." && (
                    <button type="button" className="cream-pill-btn" onClick={async () => {
                      try {
                        if (!(await applyAppUpdate())) setUpdateStatus("No update is waiting.");
                      } catch { setUpdateStatus("Could not apply the update. Try again."); }
                    }}>Update now</button>
                  )}
                </>
              )}
              {tab === "appearance" && (
                <>
                  <div className="setting-row">
                    <div>
                      <strong>Color theme</strong>
                      <p>Choose light, dark or system default.</p>
                    </div>
                    <ThemeSelect />
                  </div>
                  <div className="setting-row">
                    <div>
                      <strong>Install Kit</strong>
                      <p>
                        Open the app directly from your desktop or home screen.
                      </p>
                    </div>
                    <InstallButton />
                  </div>
                </>
              )}

              {tab === "privacy" && (
                <>
                  <label className="setting-row">
                    <div>
                      <strong>Read receipts</strong>
                      <p>
                        Allow people to see when you’ve read their messages.
                      </p>
                    </div>
                    <span className="form-check form-switch">
                      <input
                        className="form-check-input"
                        role="switch"
                        type="checkbox"
                        checked={user.privacy.receipts}
                        onChange={(event) =>
                          save({ privacy: { receipts: event.target.checked } })
                        }
                      />
                    </span>
                  </label>
                  {[
                    ["avatar", "Profile photo"],
                    ["about", "About"],
                    ["online", "Online status"],
                    ["lastSeen", "Last seen"],
                    ["requests", "Connection requests"],
                    ["calls", "Who can call you"],
                    ["groups", "Who can add you to groups"],
                  ].map(([key, label]) => (
                    <label className="setting-row" key={key}>
                      {label}
                      <select
                        className="form-select"
                        value={user.privacy[key]}
                        onChange={(event) =>
                          save({ privacy: { [key]: event.target.value } })
                        }
                      >
                        {["everyone", "connections", "nobody"].map((value) => (
                          <option key={value}>{value}</option>
                        ))}
                      </select>
                    </label>
                  ))}
                </>
              )}

              {tab === "notifications" && (
                <>
                  {[
                    ["personal", "Personal messages"],
                    ["group", "Group messages"],
                    ["calls", "Calls"],
                    ["requests", "Connection requests"],
                    ["sounds", "Notification sounds"],
                    ["previews", "Message previews"],
                  ].map(([key, label]) => (
                    <label className="setting-row" key={key}>
                      {label}
                      <input
                        type="checkbox"
                        checked={user.notifications[key]}
                        onChange={(event) =>
                          save({
                            notifications: { [key]: event.target.checked },
                          })
                        }
                      />
                    </label>
                  ))}
                  <div className="setting-row">
                    <div>
                      <strong>Incoming call ringtone</strong>
                      <p>Choose the sound played when someone calls you.</p>
                    </div>
                    <div className="ringtone-picker">
                      <select
                        className="form-select"
                        aria-label="Ringtone"
                        value={user.notifications.ringtone || "classic"}
                        onChange={(event) =>
                          save({
                            notifications: { ringtone: event.target.value },
                          })
                        }
                      >
                        {ringtones.map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="btn btn-outline kit-dark-outline"
                        disabled={
                          user.notifications.ringtone === "silent" ||
                          ringVolume === 0
                        }
                        onClick={() => {
                          preview.current?.();
                          preview.current = playCallTone("incoming", {
                            ...user.notifications,
                            ringtoneVolume: ringVolume,
                          });
                        }}
                      >
                        <Play size={15} /> Preview
                      </button>
                    </div>
                  </div>
                  <label className="setting-row">
                    <div>
                      <strong>Call sound volume</strong>
                      <p>{ringVolume}%</p>
                    </div>
                    <input
                      aria-label="Call sound volume"
                      type="range"
                      min="0"
                      max="100"
                      step="5"
                      value={ringVolume}
                      onChange={(event) =>
                        setRingVolume(Number(event.target.value))
                      }
                      onPointerUp={() =>
                        save({ notifications: { ringtoneVolume: ringVolume } })
                      }
                      onKeyUp={() =>
                        save({ notifications: { ringtoneVolume: ringVolume } })
                      }
                      onBlur={() => {
                        if (
                          ringVolume !==
                          (user.notifications.ringtoneVolume ?? 65)
                        )
                          save({
                            notifications: { ringtoneVolume: ringVolume },
                          });
                      }}
                    />
                  </label>
                  <label className="setting-row">
                    <div>
                      <strong>Outgoing and connection sounds</strong>
                      <p>Ringback, waiting, and the answer chime.</p>
                    </div>
                    <span className="form-check form-switch">
                      <input
                        className="form-check-input"
                        type="checkbox"
                        role="switch"
                        checked={user.notifications.callTones !== false}
                        onChange={(event) =>
                          save({
                            notifications: { callTones: event.target.checked },
                          })
                        }
                      />
                    </span>
                  </label>
                  {pushEnabled ? (
                    <button
                      type="button"
                      className="btn btn-outline kit-dark-outline mt-3"
                      onClick={disablePush}
                    >
                      Disable browser notifications
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="cream-pill-btn mt-3"
                      onClick={enablePush}
                    >
                      Enable browser notifications
                    </button>
                  )}
                  {pushNotice && <p className="kit-sub mt-2">{pushNotice}</p>}
                </>
              )}

              {tab === "security" && (
                <>
                  {[
                    ["password", "Change password"],
                    ["email", "Change email address"],
                    ["phone", "Change phone number"],
                    ["delete", "Delete account"],
                  ].map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      className={`setting-row security-button ${key === "delete" ? "danger-text" : ""}`}
                      onClick={() => {
                        setEmailStep(false);
                        setModal(key);
                      }}
                    >
                      {label}
                      <ChevronRight size={18} />
                    </button>
                  ))}
                </>
              )}

              {tab === "sessions" && (
                <>
                  {sessions.data.map((row) => (
                    <div className="setting-row" key={row._id}>
                      <div>
                        <strong>
                          {row.current ? "Current device" : "Device session"}
                        </strong>
                        <p>{row.device}</p>
                        <small>{dateText(row.createdAt)}</small>
                      </div>
                      <button
                        type="button"
                        className="btn btn-outline kit-dark-outline"
                        disabled={row.current}
                        onClick={() =>
                          action(
                            "delete",
                            `/users/sessions/${row._id}`,
                            null,
                            sessions.reload,
                          ).catch(() => {})
                        }
                      >
                        Revoke
                      </button>
                    </div>
                  ))}
                  <div className="button-row mt-3">
                    <button
                      type="button"
                      className="btn btn-outline kit-dark-outline"
                      onClick={() =>
                        action("post", "/auth/logout")
                          .then(() => {
                            clearSession();
                            navigate("/login");
                          })
                          .catch(() => {})
                      }
                    >
                      Log out this device
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline kit-dark-outline danger-text"
                      onClick={() =>
                        action("post", "/auth/logout-all")
                          .then(() => {
                            clearSession();
                            navigate("/login");
                          })
                          .catch(() => {})
                      }
                    >
                      Log out all devices
                    </button>
                  </div>
                </>
              )}

              {tab === "blocked" && (
                <>
                  {blocks.data.map((row) => (
                    <div className="people-row" key={row._id}>
                      <Avatar person={row.target} />
                      <div>
                        <strong>{row.target?.name}</strong>
                        <small>@{row.target?.username}</small>
                      </div>
                      <button
                        type="button"
                        className="btn btn-outline kit-dark-outline"
                        onClick={() =>
                          action(
                            "delete",
                            `/users/blocks/${row.target._id}`,
                            null,
                            blocks.reload,
                          ).catch(() => {})
                        }
                      >
                        Unblock
                      </button>
                    </div>
                  ))}
                  {!blocks.data.length && (
                    <Empty Icon={ShieldCheck} title="No blocked users">
                      Manage blocked accounts here.
                    </Empty>
                  )}
                </>
              )}
            </motion.section>
          )}
        </AnimatePresence>
      </div>

      {modal && (
        <Modal
          title={modal === "delete" ? "Delete account" : `Change ${modal}`}
          close={() => setModal("")}
        >
          {emailStep ? (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                request("post", "/users/email/verify", {
                  code: new FormData(event.currentTarget).get("code"),
                })
                  .then((value) => {
                    dispatch(profile(value));
                    setModal("");
                  })
                  .catch(showError);
              }}
            >
              <Field
                label="Verification code"
                name="code"
                pattern="[0-9]{6}"
                required
              />
              <button className="obsidian-pill-btn">Verify email</button>
            </form>
          ) : (
            <form onSubmit={securitySubmit}>
              <PasswordField label="Current password" name="current" />
              {modal === "password" && <PasswordField label="New password" />}
              {modal === "phone" && (
                <Field
                  label="International phone number"
                  name="phone"
                  placeholder="+91…"
                  required
                />
              )}
              {modal === "email" && (
                <Field label="New email" name="email" type="email" required />
              )}
              {modal === "delete" && (
                <>
                  <p>
                    Deletion removes your profile information and revokes
                    access. Shared messages may remain. Type DELETE to confirm.
                  </p>
                  <Field label="Confirmation" name="confirmation" required />
                </>
              )}
              <button
                className={
                  modal === "delete"
                    ? "btn btn-danger rounded-pill px-4"
                    : "obsidian-pill-btn"
                }
              >
                Confirm
              </button>
            </form>
          )}
        </Modal>
      )}
    </div>
  );
}
