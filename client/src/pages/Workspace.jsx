import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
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
  MoreVertical,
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
import { useCalls } from "../components/callContext";
import {
  appVersion,
  applyAppUpdate,
  checkAppUpdate,
  getApkBuildLabel,
  getPendingNativeUpdate,
} from "../services/appUpdates";
import { playCallTone, ringtones } from "../services/callAudio";
import {
  disablePushSubscription,
  isBrowserNotificationsEnabled,
  notificationSupported,
  refreshNativeNotificationStatus,
  syncPushSubscription,
} from "../services/push";
import {
  clearSession,
  getApiOrigin,
  isNativeAndroidApp,
  profile,
  request,
  setServerOrigin,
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

function sentAgoText(value) {
  if (!value) return "Pending";
  const ts = new Date(value).getTime();
  if (!Number.isFinite(ts)) return "Pending";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "Sent just now";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `Sent ${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `Sent ${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `Sent ${days}d ago`;
  return `Sent ${Math.floor(days / 7)}w ago`;
}

export function Connections() {
  const data = useData("/users/connections");
  const calls = useCalls();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searched, setSearched] = useState(false);
  const [searching, setSearching] = useState(false);
  const [invitation, setInvitation] = useState("");
  const [tab, setTab] = useState("all");
  const [cancelledIds, setCancelledIds] = useState(() => new Set());
  const [optimisticSentIds, setOptimisticSentIds] = useState(() => new Set());
  const [openMenu, setOpenMenu] = useState(null);
  const menuPortalRef = useRef(null);
  const searchTimerRef = useRef(null);
  const navigate = useNavigate();

  useEffect(() => {
    const handler = () => data.reload();
    socket.on("notification", handler);
    socket.on("connection", handler);
    socket.on("conversation", handler);
    return () => {
      socket.off("notification", handler);
      socket.off("connection", handler);
      socket.off("conversation", handler);
    };
  }, []);

  useEffect(() => {
    setOptimisticSentIds((prev) => (prev.size ? new Set() : prev));
  }, [data.data]);

  useEffect(() => {
    if (!openMenu) return;
    const onDocDown = (event) => {
      if (
        !menuPortalRef.current?.contains(event.target) &&
        !event.target.closest?.("[data-conn-menu-btn='true']")
      ) {
        setOpenMenu(null);
      }
    };
    const onKey = (event) => {
      if (event.key === "Escape") setOpenMenu(null);
    };
    const onClose = () => setOpenMenu(null);
    document.addEventListener("pointerdown", onDocDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onClose);
    window.addEventListener("scroll", onClose, true);
    return () => {
      document.removeEventListener("pointerdown", onDocDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onClose);
      window.removeEventListener("scroll", onClose, true);
    };
  }, [openMenu]);

  useEffect(() => {
    const trimmed = query.trim();
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    if (!trimmed) {
      setResults([]);
      setSearched(false);
      setSearching(false);
      return;
    }
    if (trimmed.length < 2) return;
    searchTimerRef.current = setTimeout(() => {
      runSearch(trimmed);
    }, 320);
    return () => {
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    };
  }, [query]);

  async function runSearch(rawQuery) {
    const q = rawQuery.trim();
    if (q.length < 2) return;
    setSearching(true);
    try {
      const found = await request("get", "/users/search", null, {
        params: { q },
      });
      setResults(Array.isArray(found) ? found : []);
      setSearched(true);
    } catch (err) {
      showError(err);
    } finally {
      setSearching(false);
    }
  }

  function search(event) {
    event.preventDefault();
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    runSearch(query);
  }

  function clearSearch() {
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    setQuery("");
    setResults([]);
    setSearched(false);
  }

  async function invite() {
    try {
      const result = await request("post", "/users/invitations", {});
      setInvitation(result.url);
    } catch (err) {
      showError(err);
    }
  }

  async function handleCancelRequest(row) {
    const targetName = row.user?.name || "user";
    const targetUserId = String(row.user?._id || row.user?.id || "");
    const reqId = row._id;
    setCancelledIds((prev) => {
      const next = new Set(prev);
      next.add(reqId);
      return next;
    });
    if (targetUserId) {
      setOptimisticSentIds((prev) => {
        const next = new Set(prev);
        next.delete(targetUserId);
        return next;
      });
    }
    store.dispatch(toast(`Request to ${targetName} cancelled`));
    try {
      await request("delete", `/users/connections/${reqId}`);
      await data.reload();
      setCancelledIds((prev) => {
        const next = new Set(prev);
        next.delete(reqId);
        return next;
      });
    } catch (err) {
      setCancelledIds((prev) => {
        const next = new Set(prev);
        next.delete(reqId);
        return next;
      });
      showError(err);
    }
  }

  async function handleSendRequest(targetUser) {
    const uid = String(targetUser?._id || targetUser?.id || "");
    if (!uid) return;
    setOptimisticSentIds((prev) => {
      const next = new Set(prev);
      next.add(uid);
      return next;
    });
    try {
      await action(
        "post",
        "/users/connections",
        { user: targetUser._id },
        data.reload,
      );
      store.dispatch(toast(`Request sent to ${targetUser.name}`));
      setOptimisticSentIds((prev) => {
        const next = new Set(prev);
        next.delete(uid);
        return next;
      });
    } catch {
      setOptimisticSentIds((prev) => {
        const next = new Set(prev);
        next.delete(uid);
        return next;
      });
    }
  }

  async function handleAcceptRequest(row) {
    try {
      await action(
        "patch",
        `/users/connections/${row._id}`,
        { action: "accept" },
        data.reload,
      );
      store.dispatch(toast(`Connected with ${row.user?.name || "user"}`));
    } catch {}
  }

  async function handleDeclineRequest(row) {
    setCancelledIds((prev) => {
      const next = new Set(prev);
      next.add(row._id);
      return next;
    });
    try {
      await request("patch", `/users/connections/${row._id}`, {
        action: "reject",
      });
      await data.reload();
      setCancelledIds((prev) => {
        const next = new Set(prev);
        next.delete(row._id);
        return next;
      });
    } catch (err) {
      setCancelledIds((prev) => {
        const next = new Set(prev);
        next.delete(row._id);
        return next;
      });
      showError(err);
    }
  }

  async function openDirectCall(person) {
    try {
      const value = await action("post", "/chat/direct", { user: person._id });
      if (value?._id) calls.start(value._id, "voice", person);
    } catch {}
  }

  const activeConnections = data.data.filter(
    (row) => !cancelledIds.has(row._id),
  );
  const relationByUserId = new Map();
  activeConnections.forEach((row) => {
    const uid = String(row.user?._id || row.user?.id || "");
    if (uid) relationByUserId.set(uid, row);
  });

  const incomingCount = activeConnections.filter(
    (row) => row.state === "pending" && row.incoming,
  ).length;
  const outgoingCount = activeConnections.filter(
    (row) => row.state === "pending" && !row.incoming,
  ).length;
  const visibleRows = activeConnections.filter((row) =>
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
          <Search size={16} className="kit-search-icon" aria-hidden="true" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search username"
            aria-label="Search username"
          />
          {query && (
            <button
              type="button"
              className="kit-search-clear"
              aria-label="Clear search"
              onClick={clearSearch}
            >
              <X size={15} />
            </button>
          )}
          <button
            type="submit"
            className="cream-pill-btn kit-search-submit"
            disabled={searching || query.trim().length < 2}
          >
            {searching ? "…" : "Search"}
          </button>
        </form>

        {/* Search Results */}
        <AnimatePresence>
          {searched && (
            <motion.section
              className="kit-people-section"
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.16 }}
            >
              <h2 className="kit-section-label">Search results</h2>
              {results.length ? (
                <div className="kit-people-list">
                  {results.map((person) => {
                    const uid = String(person._id || person.id || "");
                    const relation = relationByUserId.get(uid);
                    const isConnected = relation?.state === "accepted";
                    const isIncoming =
                      relation?.state === "pending" && relation.incoming;
                    const isOutgoing =
                      (relation?.state === "pending" && !relation.incoming) ||
                      optimisticSentIds.has(uid);

                    return (
                      <div className="kit-conn-card" key={uid}>
                        <div className="kit-conn-user">
                          <span className="kit-conn-avatar">
                            <Avatar person={person} size={44} />
                            {person.online && (
                              <span
                                className="kit-conn-online-dot"
                                aria-label="Online"
                              />
                            )}
                          </span>
                          <div className="kit-conn-text">
                            <strong>{person.name}</strong>
                            <small>@{person.username}</small>
                          </div>
                        </div>
                        <div className="kit-conn-actions">
                          {isConnected ? (
                            <button
                              type="button"
                              className="kit-msg-btn"
                              onClick={() =>
                                action("post", "/chat/direct", {
                                  user: person._id,
                                })
                                  .then((value) =>
                                    navigate(`/app/chats/${value._id}`),
                                  )
                                  .catch(() => {})
                              }
                            >
                              <MessageCircle size={15} />
                              <span>Message</span>
                            </button>
                          ) : isIncoming ? (
                            <button
                              type="button"
                              className="kit-accept-lav-btn"
                              onClick={() => handleAcceptRequest(relation)}
                            >
                              <Check size={15} />
                              <span>Accept</span>
                            </button>
                          ) : isOutgoing ? (
                            <button
                              type="button"
                              className="kit-pending-cancel-btn"
                              title="Tap to cancel request"
                              onClick={() => {
                                if (relation) handleCancelRequest(relation);
                              }}
                              disabled={!relation}
                            >
                              <span>Pending</span>
                              {relation && <X size={13} />}
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="cream-pill-btn btn-sm-pill"
                              onClick={() => handleSendRequest(person)}
                            >
                              <UserRoundPlus size={14} />
                              <span>Add</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="kit-people-empty-inline">No users found.</div>
              )}
            </motion.section>
          )}
        </AnimatePresence>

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
            <AnimatePresence initial={false}>
              {visibleRows.map((row) => (
                <motion.div
                  layout
                  className="kit-conn-card"
                  key={row._id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, x: -24, height: 0, marginBottom: 0, paddingTop: 0, paddingBottom: 0, overflow: "hidden" }}
                  transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                >
                  <div className="kit-conn-user">
                    <span className="kit-conn-avatar">
                      <Avatar person={row.user} size={44} />
                      {row.state === "accepted" && row.user?.online && (
                        <span
                          className="kit-conn-online-dot"
                          aria-label="Online"
                        />
                      )}
                    </span>
                    <div className="kit-conn-text">
                      <strong>{row.user.name}</strong>
                      <small>
                        @{row.user.username}
                        {row.state === "pending" && !row.incoming && (
                          <span className="kit-conn-time">
                            {" "}
                            · {sentAgoText(row.createdAt || row.updatedAt)}
                          </span>
                        )}
                      </small>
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
                            action("post", "/chat/direct", {
                              user: row.user._id,
                            })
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
                          className="kit-icon-neutral-btn"
                          aria-label={`Call ${row.user.name}`}
                          title="Voice call"
                          onClick={() => openDirectCall(row.user)}
                        >
                          <Phone size={16} />
                        </button>
                        <button
                          type="button"
                          data-conn-menu-btn="true"
                          className={`kit-icon-neutral-btn ${openMenu?.id === row._id ? "is-open" : ""}`}
                          aria-label={`More options for ${row.user.name}`}
                          aria-haspopup="menu"
                          aria-expanded={openMenu?.id === row._id}
                          onClick={(event) => {
                            const rect =
                              event.currentTarget.getBoundingClientRect();
                            setOpenMenu((prev) =>
                              prev?.id === row._id
                                ? null
                                : {
                                    id: row._id,
                                    row,
                                    top: rect.bottom + 6,
                                    right: Math.max(
                                      12,
                                      window.innerWidth - rect.right,
                                    ),
                                  },
                            );
                          }}
                        >
                          <MoreVertical size={17} />
                        </button>
                      </>
                    ) : row.incoming ? (
                      <>
                        <button
                          type="button"
                          className="kit-msg-btn"
                          aria-label={`Accept ${row.user.name}`}
                          title="Accept request"
                          onClick={() => handleAcceptRequest(row)}
                        >
                          <Check size={16} />
                          <span className="kit-msg-label">Accept</span>
                        </button>
                        <button
                          type="button"
                          className="kit-decline-btn"
                          aria-label={`Decline ${row.user.name}`}
                          title="Decline request"
                          onClick={() => handleDeclineRequest(row)}
                        >
                          Decline
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="kit-cancel-btn"
                        aria-label={`Cancel request to ${row.user.name}`}
                        onClick={() => handleCancelRequest(row)}
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </motion.div>
              ))}
            </AnimatePresence>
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
            <button
              type="button"
              className={
                tab === "incoming"
                  ? "kit-empty-outline-btn"
                  : "cream-pill-btn btn-sm-pill kit-empty-cta"
              }
              onClick={invite}
            >
              <Share2 size={14} />
              <span>
                {tab === "all" ? "Invite a friend" : "Share invite link"}
              </span>
            </button>
          </div>
        )}
      </div>

      {/* Portaled Overflow Menu for Connection Actions */}
      {createPortal(
        <AnimatePresence>
          {openMenu && (
            <motion.div
              ref={menuPortalRef}
              className="kit-conn-menu"
              role="menu"
              initial={{ opacity: 0, scale: 0.94, y: -4 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: -4 }}
              transition={{ duration: 0.14 }}
              style={{
                position: "fixed",
                top: openMenu.top,
                right: openMenu.right,
                zIndex: 980,
              }}
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const target = openMenu.row;
                  setOpenMenu(null);
                  if (confirm(`Remove ${target.user.name} from connections?`)) {
                    action(
                      "delete",
                      `/users/connections/${target._id}`,
                      null,
                      data.reload,
                    )
                      .then(() =>
                        store.dispatch(
                          toast(`Removed ${target.user.name}`),
                        ),
                      )
                      .catch(() => {});
                  }
                }}
              >
                <UserMinus size={15} />
                <span>Remove connection</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="is-danger"
                onClick={() => {
                  const target = openMenu.row;
                  setOpenMenu(null);
                  if (confirm(`Block ${target.user.name}?`)) {
                    action(
                      "post",
                      "/users/blocks",
                      { user: target.user._id },
                      data.reload,
                    )
                      .then(() =>
                        store.dispatch(toast(`Blocked ${target.user.name}`)),
                      )
                      .catch(() => {});
                  }
                }}
              >
                <Ban size={15} />
                <span>Block user</span>
              </button>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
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
  const [versionLabel, setVersionLabel] = useState(appVersion);
  const [updateStatus, setUpdateStatus] = useState("");
  const [pendingUpdateInfo, setPendingUpdateInfo] = useState(() =>
    getPendingNativeUpdate(),
  );
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [applyingUpdate, setApplyingUpdate] = useState(false);
  const [customServerUrl, setCustomServerUrl] = useState(() => getApiOrigin());
  useEffect(() => {
    getApkBuildLabel()
      .then((label) => {
        if (label) setVersionLabel(label);
      })
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (tab !== "updates") return;
    setCheckingUpdate(true);
    checkAppUpdate()
      .then((status) => {
        const nextPending = getPendingNativeUpdate();
        setPendingUpdateInfo(nextPending);
        if (status === "ready") {
          setUpdateStatus(
            nextPending?.kind === "apk"
              ? `New version available: v${nextPending.version}`
              : "An update is ready to install.",
          );
        }
      })
      .catch(() => {})
      .finally(() => setCheckingUpdate(false));
  }, [tab]);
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
  const nativeApk = isNativeAndroidApp();
  useEffect(() => {
    const syncPushState = () => {
      refreshNativeNotificationStatus()
        .then(() => setPushEnabled(isBrowserNotificationsEnabled()))
        .catch(() => {});
    };
    syncPushState();
    const onVisible = () => {
      if (document.visibilityState === "visible") syncPushState();
    };
    window.addEventListener("kit-native-permissions-updated", syncPushState);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("kit-native-permissions-updated", syncPushState);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  async function enablePush() {
    try {
      const result = await syncPushSubscription(true);
      setPushEnabled(isBrowserNotificationsEnabled());
      setPushNotice(result.reason || "");
      store.dispatch(
        toast(
          result.mode === "push"
            ? "Push notifications enabled"
            : nativeApk
              ? "Notifications enabled"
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
      store.dispatch(
        toast(
          nativeApk
            ? "Notifications disabled"
            : "Browser notifications disabled",
        ),
      );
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
                    <div><strong>App version</strong><p>{versionLabel}</p></div>
                  </div>
                  {nativeApk && (
                    <form
                      className="setting-row"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const next = setServerOrigin(customServerUrl);
                        setCustomServerUrl(next);
                        dispatch(
                          toast(
                            next
                              ? `Server updated to ${next}`
                              : "Server URL cleared",
                          ),
                        );
                      }}
                    >
                      <div style={{ flex: 1, marginRight: 12 }}>
                        <strong>Server URL</strong>
                        <p>Change hosting server or domain without rebuilding.</p>
                        <input
                          className="form-control mt-2"
                          type="url"
                          placeholder="https://your-domain.com"
                          value={customServerUrl}
                          onChange={(e) => setCustomServerUrl(e.target.value)}
                          required
                        />
                      </div>
                      <button
                        type="submit"
                        className="btn btn-outline kit-dark-outline"
                      >
                        Save
                      </button>
                    </form>
                  )}
                  <div className="setting-row">
                    <div><strong>Check for updates</strong><p>Check for a newer version of Kit.</p></div>
                    <button type="button" className="btn btn-outline kit-dark-outline" disabled={checkingUpdate || applyingUpdate}
                      onClick={async () => {
                        setCheckingUpdate(true);
                        setUpdateStatus("");
                        try {
                          const status = await checkAppUpdate();
                          const nextPending = getPendingNativeUpdate();
                          setPendingUpdateInfo(nextPending);
                          setUpdateStatus(
                            status === "ready"
                              ? nextPending?.kind === "apk"
                                ? `New version available: v${nextPending.version}`
                                : "An update is ready to install."
                              : {
                                  current: "You are on the latest version.",
                                  unavailable: "Updates are unavailable in this browser session.",
                                  failed: "The update could not be prepared. Try again.",
                                }[status],
                          );
                        } catch {
                          setUpdateStatus("Could not check for updates. Try again.");
                        } finally {
                          setCheckingUpdate(false);
                        }
                      }}>
                      {checkingUpdate ? "Checking…" : "Check for updates"}
                    </button>
                  </div>
                  {updateStatus && <p role="status" className="muted mt-2">{updateStatus}</p>}
                  {(pendingUpdateInfo || updateStatus.startsWith("New version available") || updateStatus === "An update is ready to install.") && (
                    <button
                      type="button"
                      className="cream-pill-btn mt-2"
                      disabled={applyingUpdate}
                      onClick={async () => {
                        setApplyingUpdate(true);
                        try {
                          const res = await applyAppUpdate();
                          if (!res) {
                            setUpdateStatus("No update is waiting.");
                          }
                        } catch {
                          setUpdateStatus("Could not apply the update. Try again.");
                        } finally {
                          setApplyingUpdate(false);
                        }
                      }}
                    >
                      {applyingUpdate
                        ? "Updating…"
                        : pendingUpdateInfo?.kind === "apk"
                          ? `Update to v${pendingUpdateInfo.version}`
                          : "Update now"}
                    </button>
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
                  <label className="setting-row">
                    <div>
                      <strong>Direct messages from groups</strong>
                      <p>
                        Who can open a personal chat with you from a shared group.
                      </p>
                    </div>
                    <select
                      className="form-select"
                      value={user.privacy?.groupMessages || "everyone"}
                      onChange={(event) =>
                        save({
                          privacy: { groupMessages: event.target.value },
                        })
                      }
                    >
                      <option value="everyone">Anyone in shared groups</option>
                      <option value="connections">
                        Only after request accepted
                      </option>
                    </select>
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
                      {nativeApk
                        ? "Disable app notifications"
                        : "Disable browser notifications"}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="cream-pill-btn mt-3"
                      onClick={enablePush}
                    >
                      {nativeApk
                        ? "Enable app notifications"
                        : "Enable browser notifications"}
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
                  {sessions.data.map((row) => {
                    const currentIsPrimary = sessions.data.some(
                      (s) => s.current && s.primary,
                    );
                    const badge = row.primary
                      ? "Primary · Android App"
                      : row.apk
                        ? "Android App"
                        : row.pwa
                          ? "Installed PWA"
                          : "Web";
                    return (
                      <div className="setting-row" key={row._id}>
                        <div>
                          <strong>
                            {row.current
                              ? `Current device (${badge})`
                              : badge}
                          </strong>
                          <p>{row.device}</p>
                          <small>{dateText(row.createdAt)}</small>
                        </div>
                        <button
                          type="button"
                          className="btn btn-outline kit-dark-outline"
                          disabled={
                            row.current || (row.primary && !currentIsPrimary)
                          }
                          title={
                            row.primary && !currentIsPrimary
                              ? "Primary Android app session cannot be revoked from secondary devices"
                              : undefined
                          }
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
                    );
                  })}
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
