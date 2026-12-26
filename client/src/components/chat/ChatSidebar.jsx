import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate } from "react-router-dom";
import {
  AnimatePresence,
  motion,
  useMotionValue,
  animate,
} from "framer-motion";
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Bell,
  BellOff,
  Check,
  CheckCheck,
  FileText,
  Heart,
  Image,
  MailCheck,
  MailOpen,
  MessageCircle,
  MessageSquarePlus,
  Mic,
  Moon,
  MoreVertical,
  Phone,
  Pin,
  PinOff,
  Plus,
  Search,
  Settings,
  Sun,
  Sunset,
  Trash2,
  Users,
  Video,
} from "lucide-react";
import { Avatar, Empty } from "../common";
import { MessageReceipt } from "./MessageBubble";
import {
  avatarToneClass,
  callSummary,
  firstNameOf,
  formatMessagePreview,
  formatMuteTooltip,
  isConversationMuted,
  nameOf,
  timeOf,
} from "./chatUtils";

const MUTE_OPTIONS = [
  { key: "1h", label: "1 hour", durationMs: 1 * 60 * 60 * 1000 },
  { key: "3h", label: "3 hours", durationMs: 3 * 60 * 60 * 1000 },
  { key: "6h", label: "6 hours", durationMs: 6 * 60 * 60 * 1000 },
  { key: "always", label: "Always", durationMs: null },
];

function getTimeGreeting(hour) {
  if (hour >= 5 && hour < 12) {
    return { text: "Good morning", Icon: Sun, tone: "is-cream" };
  }
  if (hour >= 12 && hour < 17) {
    return { text: "Good afternoon", Icon: Sun, tone: "is-cream" };
  }
  if (hour >= 17 && hour < 21) {
    return { text: "Good evening", Icon: Sunset, tone: "is-lav" };
  }
  return { text: "Good night", Icon: Moon, tone: "is-lav" };
}

const SHEET_SPRING = {
  type: "spring",
  stiffness: 260,
  damping: 28,
  mass: 0.85,
};

function SolidChatPlusIcon() {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M5 4.5H19C20.38 4.5 21.5 5.62 21.5 7V15.5C21.5 16.88 20.38 18 19 18H9.2L4.6 21.3C4.02 21.72 3.2 21.3 3.2 20.58V7C3.2 5.62 4.32 4.5 5.7 4.5H5Z"
        fill="#110B09"
      />
      <path
        d="M12.35 8.2V14.3M9.3 11.25H15.4"
        stroke="#FFF3D1"
        strokeWidth="2.3"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function ChatSidebar({
  user,
  groupsOnly,
  activeId,
  listings,
  filtered,
  connections,
  query,
  onQueryChange,
  filter,
  onFilterChange,
  unreadNotifications,
  typingByConvo = {},
  lastReactionByConvo = {},
  onOpenNotifications,
  onNewChat,
  onNewGroup,
  onOpenDirect,
  onOpenAvatar,
  openingUserId = null,
  onBulkSetting,
  onBulkMute,
  onBulkDelete,
}) {
  const navigate = useNavigate();
  const [activeOpen, setActiveOpen] = useState(false);
  const [fabOpen, setFabOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);
  const [selMenuOpen, setSelMenuOpen] = useState(false);
  const [menuPos, setMenuPos] = useState({ top: 0, right: 16 });
  const [selMenuPos, setSelMenuPos] = useState({ top: 0, right: 16 });
  const [muteModalTargets, setMuteModalTargets] = useState(null);
  const [muteChoice, setMuteChoice] = useState("1h");
  const [hourTick, setHourTick] = useState(() => new Date().getHours());

  useEffect(() => {
    const id = setInterval(() => {
      const next = new Date().getHours();
      setHourTick((prev) => (prev === next ? prev : next));
    }, 60_000);
    return () => clearInterval(id);
  }, []);

  const greeting = getTimeGreeting(hourTick);
  const GreetingIcon = greeting.Icon;
  const scrollRef = useRef(null);
  const dragStartY = useRef(null);
  const dragStartX = useRef(null);
  const draggingRef = useRef(false);
  const fabWrapRef = useRef(null);
  const menuWrapRef = useRef(null);
  const menuBtnRef = useRef(null);
  const menuPortalRef = useRef(null);
  const selMenuRef = useRef(null);
  const selMenuBtnRef = useRef(null);
  const selMenuPortalRef = useRef(null);
  const holdTimerRef = useRef(null);
  const holdPointRef = useRef(null);
  const holdStartedAtRef = useRef(0);
  const didLongPressRef = useRef(false);
  const sheetY = useMotionValue(0);

  const selectionMode = selectedIds.length > 0;
  const selectedRows = filtered.filter((row) => selectedIds.includes(row._id));
  const allPinned =
    selectedRows.length > 0 &&
    selectedRows.every((row) => Boolean(row.settings?.pinned));
  const allMuted =
    selectedRows.length > 0 &&
    selectedRows.every((row) => isConversationMuted(row));
  const allArchived =
    selectedRows.length > 0 &&
    selectedRows.every((row) => Boolean(row.settings?.archived));
  const allUnread =
    selectedRows.length > 0 &&
    selectedRows.every(
      (row) => Boolean(row.settings?.unread) || (row.unreadCount || 0) > 0,
    );

  function clearHold() {
    clearTimeout(holdTimerRef.current);
    holdTimerRef.current = null;
    holdPointRef.current = null;
  }

  function startHold(convoId, clientX, clientY) {
    const now = Date.now();
    // Deduplicate when both touchstart and pointerdown fire for the same press
    if (holdTimerRef.current && now - holdStartedAtRef.current < 80) return;
    clearHold();
    didLongPressRef.current = false;
    holdStartedAtRef.current = now;
    holdPointRef.current = { x: clientX, y: clientY };
    holdTimerRef.current = setTimeout(() => {
      didLongPressRef.current = true;
      navigator.vibrate?.(15);
      toggleSelect(convoId);
      clearHold();
    }, 420);
  }

  function moveHold(clientX, clientY) {
    const pt = holdPointRef.current;
    if (pt && Math.hypot(clientX - pt.x, clientY - pt.y) > 10) {
      clearHold();
    }
  }

  function exitSelection() {
    setSelectedIds([]);
    setSelMenuOpen(false);
  }

  function toggleSelect(convoId) {
    setSelectedIds((prev) =>
      prev.includes(convoId)
        ? prev.filter((item) => item !== convoId)
        : [...prev, convoId],
    );
  }

  useEffect(() => () => clearTimeout(holdTimerRef.current), []);

  // Clear selection when switching filter tabs
  useEffect(() => {
    setSelectedIds([]);
    setSelMenuOpen(false);
  }, [filter]);

  // Close mute modal on Escape
  useEffect(() => {
    if (!muteModalTargets) return;
    const onKey = (event) => {
      if (event.key === "Escape") setMuteModalTargets(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [muteModalTargets]);

  // Escape key exits selection mode or closes selection overflow menu
  useEffect(() => {
    if (!selectionMode || muteModalTargets) return;
    const onKey = (event) => {
      if (event.key === "Escape") {
        if (selMenuOpen) setSelMenuOpen(false);
        else exitSelection();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [selectionMode, selMenuOpen, muteModalTargets]);

  // Close selection overflow menu on outside click
  useEffect(() => {
    if (!selMenuOpen) return;
    const onDocDown = (event) => {
      if (
        !selMenuRef.current?.contains(event.target) &&
        !selMenuPortalRef.current?.contains(event.target)
      ) {
        setSelMenuOpen(false);
      }
    };
    const onClose = () => setSelMenuOpen(false);
    document.addEventListener("pointerdown", onDocDown);
    window.addEventListener("resize", onClose);
    return () => {
      document.removeEventListener("pointerdown", onDocDown);
      window.removeEventListener("resize", onClose);
    };
  }, [selMenuOpen]);

  const acceptedConnections = (connections || []).filter(
    (row) => row.state === "accepted" && row.user,
  );
  const activeStrip = [...acceptedConnections].sort(
    (a, b) => Number(Boolean(b.user?.online)) - Number(Boolean(a.user?.online)),
  );

  // Close header three-dots menu on outside click or Escape
  useEffect(() => {
    if (!menuOpen) return;
    const onDocDown = (event) => {
      if (
        !menuWrapRef.current?.contains(event.target) &&
        !menuPortalRef.current?.contains(event.target)
      ) {
        setMenuOpen(false);
      }
    };
    const onKey = (event) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    const onResize = () => setMenuOpen(false);
    document.addEventListener("pointerdown", onDocDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("pointerdown", onDocDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
    };
  }, [menuOpen]);

  // Close FAB popover on outside click or Escape
  useEffect(() => {
    if (!fabOpen) return;
    const onDocDown = (event) => {
      if (!fabWrapRef.current?.contains(event.target)) setFabOpen(false);
    };
    const onKey = (event) => {
      if (event.key === "Escape") setFabOpen(false);
    };
    document.addEventListener("pointerdown", onDocDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDocDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [fabOpen]);

  function settleSheet() {
    animate(sheetY, 0, SHEET_SPRING);
  }

  function startPull(clientY, clientX = 0, checkScrollTop = false) {
    if (checkScrollTop && (scrollRef.current?.scrollTop || 0) > 0) return;
    dragStartY.current = clientY;
    dragStartX.current = clientX;
    draggingRef.current = true;
  }

  function movePull(clientY, clientX = 0) {
    if (!draggingRef.current || dragStartY.current === null) return;
    const rawY = clientY - dragStartY.current;
    const rawX = clientX - (dragStartX.current ?? clientX);
    if (Math.abs(rawX) > Math.abs(rawY) && Math.abs(rawX) > 10) {
      cancelPull();
      return;
    }
    const threshold = 32;
    if (!activeOpen && rawY > 0) {
      const damped =
        rawY <= threshold
          ? rawY
          : threshold + Math.min((rawY - threshold) * 0.65, 58);
      sheetY.set(damped);
    } else if (activeOpen && rawY < 0) {
      const absY = Math.abs(rawY);
      const damped =
        absY <= threshold
          ? -absY
          : -(threshold + Math.min((absY - threshold) * 0.65, 42));
      sheetY.set(damped);
    }
  }

  function endPull(clientY) {
    if (!draggingRef.current || dragStartY.current === null) return;
    const delta = clientY - dragStartY.current;
    dragStartY.current = null;
    dragStartX.current = null;
    draggingRef.current = false;
    settleSheet();
    if (!activeOpen && delta > 44) setActiveOpen(true);
    else if (activeOpen && delta < -30) setActiveOpen(false);
  }

  function cancelPull() {
    if (!draggingRef.current) return;
    dragStartY.current = null;
    dragStartX.current = null;
    draggingRef.current = false;
    settleSheet();
  }

  return (
    <aside className="conversation-list">
      {/* Dark Obsidian Espresso Header */}
      <div className={`sidebar-obsidian ${selectionMode ? "is-selecting" : ""}`}>
        <AnimatePresence mode="wait" initial={false}>
          {selectionMode ? (
            <motion.header
              key="selection-bar"
              className="sidebar-selection-bar"
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            >
              <div className="sidebar-sel-left">
                <button
                  type="button"
                  className="dark-circle-btn sel-icon-btn"
                  aria-label="Exit selection"
                  onClick={exitSelection}
                >
                  <ArrowLeft size={18} />
                </button>
                <span className="sidebar-sel-count">{selectedIds.length}</span>
              </div>

              <div className="sidebar-sel-actions">
                <button
                  type="button"
                  className="dark-circle-btn sel-icon-btn"
                  aria-label={allPinned ? "Unpin selected" : "Pin selected"}
                  title={allPinned ? "Unpin" : "Pin"}
                  onClick={async () => {
                    await onBulkSetting?.(selectedIds, { pinned: !allPinned });
                    exitSelection();
                  }}
                >
                  {allPinned ? <PinOff size={17} /> : <Pin size={17} />}
                </button>
                <button
                  type="button"
                  className="dark-circle-btn sel-icon-btn"
                  aria-label={allMuted ? "Unmute selected" : "Mute selected"}
                  title={allMuted ? "Unmute" : "Mute"}
                  onClick={async () => {
                    if (allMuted) {
                      await onBulkMute?.(selectedIds, {
                        muted: false,
                        until: null,
                        label: "",
                      });
                      exitSelection();
                    } else {
                      const single =
                        selectedRows.length === 1 ? selectedRows[0] : null;
                      setMuteChoice("1h");
                      setMuteModalTargets({
                        ids: [...selectedIds],
                        title: single
                          ? `Mute ${nameOf(single)}`
                          : "Mute notifications",
                      });
                    }
                  }}
                >
                  {allMuted ? <Bell size={17} /> : <BellOff size={17} />}
                </button>
                <button
                  type="button"
                  className="dark-circle-btn sel-icon-btn"
                  aria-label={
                    allArchived ? "Unarchive selected" : "Archive selected"
                  }
                  title={allArchived ? "Unarchive" : "Archive"}
                  onClick={async () => {
                    await onBulkSetting?.(selectedIds, {
                      archived: !allArchived,
                    });
                    exitSelection();
                  }}
                >
                  {allArchived ? (
                    <ArchiveRestore size={17} />
                  ) : (
                    <Archive size={17} />
                  )}
                </button>
                <button
                  type="button"
                  className="dark-circle-btn sel-icon-btn is-danger"
                  aria-label="Delete selected chats"
                  title="Delete chat"
                  onClick={async () => {
                    const label =
                      selectedIds.length === 1
                        ? "Delete this chat and clear its history from your side? They will stay in your friends list."
                        : `Delete ${selectedIds.length} chats and clear their history from your side? Friends will stay connected.`;
                    if (!confirm(label)) return;
                    await onBulkDelete?.(selectedIds);
                    exitSelection();
                  }}
                >
                  <Trash2 size={17} />
                </button>

                <div className="sidebar-menu-wrap" ref={selMenuRef}>
                  <button
                    ref={selMenuBtnRef}
                    type="button"
                    className={`dark-circle-btn sel-icon-btn ${selMenuOpen ? "is-active" : ""}`}
                    aria-label="More selection actions"
                    aria-expanded={selMenuOpen}
                    aria-haspopup="menu"
                    onClick={() => {
                      const rect =
                        selMenuBtnRef.current?.getBoundingClientRect();
                      if (rect) {
                        setSelMenuPos({
                          top: rect.bottom + 8,
                          right: Math.max(12, window.innerWidth - rect.right),
                        });
                      }
                      setSelMenuOpen((open) => !open);
                    }}
                  >
                    <MoreVertical size={17} />
                  </button>
                  {createPortal(
                    <AnimatePresence>
                      {selMenuOpen && (
                        <motion.div
                          ref={selMenuPortalRef}
                          className="sidebar-dropdown sidebar-dropdown-portal"
                          role="menu"
                          aria-label="Bulk chat actions"
                          style={{
                            top: selMenuPos.top,
                            right: selMenuPos.right,
                          }}
                          initial={{ opacity: 0, scale: 0.94, y: -6 }}
                          animate={{ opacity: 1, scale: 1, y: 0 }}
                          exit={{ opacity: 0, scale: 0.94, y: -6 }}
                          transition={{
                            type: "spring",
                            stiffness: 460,
                            damping: 32,
                          }}
                        >
                          <button
                            type="button"
                            role="menuitem"
                            onClick={async () => {
                              setSelMenuOpen(false);
                              await onBulkSetting?.(selectedIds, {
                                unread: !allUnread,
                              });
                              exitSelection();
                            }}
                          >
                            {allUnread ? (
                              <>
                                <MailOpen size={16} />
                                <span>Mark as read</span>
                              </>
                            ) : (
                              <>
                                <MailCheck size={16} />
                                <span>Mark as unread</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setSelMenuOpen(false);
                              setSelectedIds(filtered.map((row) => row._id));
                            }}
                          >
                            <CheckCheck size={16} />
                            <span>Select all</span>
                          </button>
                        </motion.div>
                      )}
                    </AnimatePresence>,
                    document.body,
                  )}
                </div>
              </div>
            </motion.header>
          ) : (
            <motion.header
              key="default-bar"
              className="sidebar-top-row"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 4 }}
              transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            >
              <div className="sidebar-greeting">
                <h1 className="sidebar-brand-title">
                  <span className="kit-brand-mark">
                    {groupsOnly ? "Groups" : "Kit"}
                    <span className="kit-brand-dot" aria-hidden="true" />
                  </span>
                </h1>
                <span className="greeting-eyebrow">
                  <GreetingIcon
                    size={13}
                    className={`greeting-icon ${greeting.tone}`}
                    aria-hidden="true"
                  />
                  <span>
                    {greeting.text}, {firstNameOf(user)}
                  </span>
                </span>
              </div>
              <div className="sidebar-menu-wrap" ref={menuWrapRef}>
                <button
                  ref={menuBtnRef}
                  type="button"
                  className={`dark-circle-btn notif-trigger ${menuOpen ? "is-active" : ""}`}
                  aria-label="More options"
                  aria-expanded={menuOpen}
                  aria-haspopup="menu"
                  onClick={() => {
                    const rect = menuBtnRef.current?.getBoundingClientRect();
                    if (rect) {
                      setMenuPos({
                        top: rect.bottom + 10,
                        right: Math.max(12, window.innerWidth - rect.right),
                      });
                    }
                    setMenuOpen((open) => !open);
                  }}
                >
                  <MoreVertical size={18} />
                  {unreadNotifications > 0 && !menuOpen && (
                    <span className="notif-trigger-dot" />
                  )}
                </button>
                {createPortal(
                  <AnimatePresence>
                    {menuOpen && (
                      <motion.div
                        ref={menuPortalRef}
                        className="sidebar-dropdown sidebar-dropdown-portal"
                        role="menu"
                        aria-label="Chat options"
                        style={{
                          top: menuPos.top,
                          right: menuPos.right,
                        }}
                        initial={{ opacity: 0, scale: 0.94, y: -6 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.94, y: -6 }}
                        transition={{
                          type: "spring",
                          stiffness: 460,
                          damping: 32,
                        }}
                      >
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMenuOpen(false);
                            onNewGroup();
                          }}
                        >
                          <Users size={16} />
                          <span>New group</span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMenuOpen(false);
                            onOpenNotifications();
                          }}
                        >
                          <Bell size={16} />
                          <span>Notifications</span>
                          {unreadNotifications > 0 && (
                            <span
                              className="dropdown-lav-dot"
                              aria-label={`${unreadNotifications} unread`}
                            />
                          )}
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMenuOpen(false);
                            navigate("/app/settings");
                          }}
                        >
                          <Settings size={16} />
                          <span>Settings</span>
                        </button>
                      </motion.div>
                    )}
                  </AnimatePresence>,
                  document.body,
                )}
              </div>
            </motion.header>
          )}
        </AnimatePresence>

        {/* Silky GPU-friendly grid-template-rows reveal for Active strip */}
        <div
          className={`story-collapse ${activeOpen ? "is-open" : ""}`}
          aria-hidden={!activeOpen}
        >
          <div className="story-collapse-inner">
            <motion.div
              className="story-strip-content"
              initial={false}
              animate={
                activeOpen
                  ? { opacity: 1, scale: 1, y: 0 }
                  : { opacity: 0, scale: 0.96, y: -12 }
              }
              transition={SHEET_SPRING}
            >
              <div className="story-strip-header">
                <span>Active</span>
                <Link to="/app/connections" tabIndex={activeOpen ? 0 : -1}>
                  See all
                </Link>
              </div>
              <div
                className="story-strip"
                role="list"
                aria-label="Active connections"
              >
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.94 }}
                  className="story-item story-add"
                  onClick={onNewChat}
                  role="listitem"
                  aria-label="New conversation"
                  tabIndex={activeOpen ? 0 : -1}
                >
                  <span className="story-ring story-ring-add">
                    <Plus size={20} />
                  </span>
                  <small>New</small>
                </motion.button>

                {activeStrip.slice(0, 12).map((row) => {
                  const person = row.user;
                  const isOpening =
                    openingUserId !== null &&
                    String(openingUserId) === String(person._id);
                  return (
                    <motion.button
                      key={row._id}
                      type="button"
                      whileTap={{ scale: 0.94 }}
                      className={`story-item ${isOpening ? "is-opening" : ""}`}
                      role="listitem"
                      disabled={isOpening}
                      aria-busy={isOpening || undefined}
                      tabIndex={activeOpen ? 0 : -1}
                      onPointerDown={(event) => event.stopPropagation()}
                      onTouchStart={(event) => event.stopPropagation()}
                      onClick={() => onOpenDirect(person._id)}
                      title={person.name}
                    >
                      <span
                        className={`story-ring ${avatarToneClass(person._id)} ${person.online ? "is-online" : ""} ${isOpening ? "is-opening" : ""}`}
                      >
                        <Avatar person={person} size={46} />
                        {person.online && !isOpening && (
                          <i className="story-online-dot" />
                        )}
                      </span>
                      <small>{person.name.split(" ")[0]}</small>
                    </motion.button>
                  );
                })}
              </div>
            </motion.div>
          </div>
        </div>
      </div>

      {/* Overlapping Rounded White Sheet */}
      <motion.div
        className="sidebar-sheet"
        style={{ y: sheetY }}
        onTouchStart={(event) =>
          startPull(event.touches[0].clientY, event.touches[0].clientX, true)
        }
        onTouchMove={(event) =>
          movePull(event.touches[0].clientY, event.touches[0].clientX)
        }
        onTouchEnd={(event) => endPull(event.changedTouches[0].clientY)}
        onTouchCancel={cancelPull}
      >
        {/* Subtle Drag Handle Pill (pull down or click to toggle Active strip) */}
        <div
          className="sheet-grab-area"
          onPointerDown={(event) => {
            if (event.button > 0) return;
            event.currentTarget.setPointerCapture?.(event.pointerId);
            startPull(event.clientY, event.clientX, false);
          }}
          onPointerMove={(event) => movePull(event.clientY, event.clientX)}
          onPointerUp={(event) => {
            const moved =
              dragStartY.current !== null &&
              Math.abs(event.clientY - dragStartY.current) > 8;
            endPull(event.clientY);
            if (!moved) setActiveOpen((open) => !open);
          }}
          onPointerCancel={cancelPull}
        >
          <button
            type="button"
            className="sheet-handle-btn"
            aria-expanded={activeOpen}
            aria-label={
              activeOpen ? "Hide active contacts" : "Show active contacts"
            }
            onClick={(event) => {
              // Keyboard click (detail === 0) toggles cleanly
              if (event.detail === 0) setActiveOpen((open) => !open);
            }}
          >
            <span className="sheet-handle-pill" />
          </button>
        </div>

        <div className="sheet-header-row">
          <h2>
            {filter === "archived"
              ? "Archived"
              : groupsOnly
                ? "Your Groups"
                : "Recent Chat"}
          </h2>
        </div>

        <div className="search-box pill-search">
          <Search size={16} />
          <input
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder="Search conversations…"
            aria-label="Search conversations"
          />
        </div>

        <div
          className="chat-filters pill-tabs"
          role="tablist"
          aria-label="Conversation filters"
        >
          {[
            ["all", "All"],
            ["unread", "Unread"],
            ["archived", "Archived"],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={filter === key}
              className={filter === key ? "active" : ""}
              onClick={() => onFilterChange(key)}
            >
              {filter === key && (
                <motion.span
                  layoutId={groupsOnly ? "groupFilterPill" : "chatFilterPill"}
                  className="pill-tab-bg"
                  transition={{ type: "spring", stiffness: 450, damping: 34 }}
                />
              )}
              <span className="pill-tab-label">{label}</span>
            </button>
          ))}
        </div>

        <div
          ref={scrollRef}
          className="conversation-scroll chat-list-scroll"
          onScroll={() => {
            if (activeOpen && (scrollRef.current?.scrollTop || 0) > 16) {
              setActiveOpen(false);
            }
          }}
        >
          {listings.loading && !listings.data.length ? (
            <div className="skeleton-list">
              {[0, 1, 2, 3, 4].map((idx) => (
                <div className="skeleton-row" key={idx}>
                  <span className="skeleton-circle" />
                  <div className="skeleton-lines">
                    <span className="skeleton-bar w-60" />
                    <span className="skeleton-bar w-80" />
                  </div>
                </div>
              ))}
            </div>
          ) : listings.error && !listings.data.length ? (
            <div className="chat-history-error">
              Unable to load conversations.{" "}
              <button
                type="button"
                className="text-link"
                onClick={listings.reload}
              >
                Retry
              </button>
            </div>
          ) : filtered.length ? (
            filtered.map((row, idx) => {
              const lastCall =
                row.lastCall &&
                (!row.last ||
                  new Date(row.lastCall.createdAt) >
                    new Date(row.last.createdAt))
                  ? row.lastCall
                  : null;
              const latestActivityAt =
                lastCall?.createdAt || row.last?.createdAt || 0;
              const recentReaction = lastReactionByConvo[row._id];
              const showReactionPreview =
                recentReaction &&
                new Date(recentReaction.at) >= new Date(latestActivityAt);
              const previewInfo = formatMessagePreview(row.last);
              const PreviewIcon =
                previewInfo.kind === "video"
                  ? Video
                  : previewInfo.kind === "image"
                    ? Image
                    : previewInfo.kind === "voice"
                      ? Mic
                      : previewInfo.kind === "file"
                        ? FileText
                        : null;
              const tone = avatarToneClass(row.peer?._id || row._id);
              const unread = row.unreadCount || (row.settings.unread ? 1 : 0);
              const isSelected = selectedIds.includes(row._id);
              return (
                <motion.div
                  key={row._id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{
                    duration: 0.22,
                    delay: Math.min(idx * 0.025, 0.2),
                  }}
                >
                  <Link
                    to={`/app/chats/${row._id}`}
                    draggable={false}
                    className={`conversation-item chat-row ${activeId === row._id && !selectionMode ? "active" : ""} ${isSelected ? "is-selected" : ""}`}
                    aria-selected={selectionMode ? isSelected : undefined}
                    onTouchStart={(event) => {
                      const touch = event.touches[0];
                      if (!touch) return;
                      startHold(row._id, touch.clientX, touch.clientY);
                    }}
                    onTouchMove={(event) => {
                      const touch = event.touches[0];
                      if (!touch) return;
                      moveHold(touch.clientX, touch.clientY);
                    }}
                    onTouchEnd={clearHold}
                    onTouchCancel={clearHold}
                    onPointerDown={(event) => {
                      if (event.pointerType === "touch") return;
                      if (event.button > 0) return;
                      startHold(row._id, event.clientX, event.clientY);
                    }}
                    onPointerMove={(event) => {
                      if (event.pointerType === "touch") return;
                      moveHold(event.clientX, event.clientY);
                    }}
                    onPointerUp={clearHold}
                    onPointerCancel={clearHold}
                    onPointerLeave={clearHold}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      clearHold();
                      if (!didLongPressRef.current) toggleSelect(row._id);
                    }}
                    onClick={(event) => {
                      if (didLongPressRef.current) {
                        event.preventDefault();
                        event.stopPropagation();
                        didLongPressRef.current = false;
                        return;
                      }
                      if (selectionMode) {
                        event.preventDefault();
                        event.stopPropagation();
                        toggleSelect(row._id);
                      }
                    }}
                  >
                    <span
                      className={`convo-avatar-wrap ${tone} ${!selectionMode && onOpenAvatar ? "is-clickable" : ""}`}
                      role={!selectionMode && onOpenAvatar ? "button" : undefined}
                      tabIndex={!selectionMode && onOpenAvatar ? 0 : undefined}
                      title={!selectionMode && onOpenAvatar ? "View photo & profile" : undefined}
                      onClick={(event) => {
                        if (!selectionMode && onOpenAvatar) {
                          event.preventDefault();
                          event.stopPropagation();
                          onOpenAvatar(row);
                        }
                      }}
                      onKeyDown={(event) => {
                        if (
                          !selectionMode &&
                          onOpenAvatar &&
                          (event.key === "Enter" || event.key === " ")
                        ) {
                          event.preventDefault();
                          event.stopPropagation();
                          onOpenAvatar(row);
                        }
                      }}
                    >
                      <Avatar person={row.peer || row} size={46} />
                      {isSelected ? (
                        <span
                          className="convo-select-badge"
                          aria-label="Selected"
                        >
                          <Check size={12} strokeWidth={3} />
                        </span>
                      ) : (
                        row.peer?.online && <i className="avatar-online-dot" />
                      )}
                    </span>
                    <div className="convo-body">
                      <div className="convo-top">
                        <strong>{nameOf(row)}</strong>
                        <small className="convo-time">
                          {timeOf(
                            showReactionPreview
                              ? recentReaction.at
                              : lastCall?.createdAt || row.last?.createdAt,
                          )}
                        </small>
                      </div>
                      <div className="convo-bottom">
                        {row.activeCall ? (
                          <span className="sidebar-live-call">
                            <span className="live-dot" aria-hidden="true" />
                            {row.activeCall.type === "video" ? (
                              <Video size={13} />
                            ) : (
                              <Phone size={13} />
                            )}
                            <span>
                              {row.activeCall.type === "video"
                                ? "Video call"
                                : "Voice call"}{" "}
                              ·{" "}
                              {Math.max(1, row.activeCall.joined?.length || 1)}{" "}
                              in call
                            </span>
                          </span>
                        ) : typingByConvo[row._id] ? (
                          <span className="sidebar-typing-preview">
                            <span>
                              {row.type === "group" &&
                              typingByConvo[row._id].name
                                ? `${typingByConvo[row._id].name.split(" ")[0]} typing`
                                : "typing"}
                            </span>
                            <span className="mini-typing-dots" aria-hidden="true">
                              <i className="kit-typing-dot mini" />
                              <i className="kit-typing-dot mini" />
                              <i className="kit-typing-dot mini" />
                            </span>
                          </span>
                        ) : showReactionPreview ? (
                          <span className="conversation-preview preview-with-icon is-reaction">
                            <Heart size={12} fill="currentColor" strokeWidth={0} />
                            <span>
                              Reacted {recentReaction.emoji} to your message
                            </span>
                          </span>
                        ) : lastCall ? (
                          <span className="conversation-preview">
                            {`${callSummary(lastCall, user._id).name} · ${callSummary(lastCall, user._id).status}`}
                          </span>
                        ) : row.last ? (
                          <span className="conversation-preview preview-with-icon">
                            {PreviewIcon && <PreviewIcon size={13} />}
                            <span>{previewInfo.text}</span>
                          </span>
                        ) : (
                          <span className="conversation-preview">
                            Start a conversation
                          </span>
                        )}
                        <span className="convo-indicators">
                          {isConversationMuted(row) && (
                            <span
                              className="convo-muted-icon"
                              title={formatMuteTooltip(
                                row._id,
                                row.settings?.muted,
                              )}
                              aria-label={formatMuteTooltip(
                                row._id,
                                row.settings?.muted,
                              )}
                            >
                              <BellOff size={12} />
                            </span>
                          )}
                          {row.settings.pinned && <Pin size={12} />}
                          {!lastCall &&
                            row.last?.sender?._id === user._id &&
                            !row.last.deletedAt && (
                              <MessageReceipt
                                message={row.last}
                                isGroup={row.type === "group"}
                                expectedRecipients={
                                  row.type === "group"
                                    ? typeof row.memberCount === "number"
                                      ? Math.max(0, row.memberCount - 1)
                                      : undefined
                                    : 1
                                }
                              />
                            )}
                          {unread > 0 && (
                            <span className="unread-count">{unread}</span>
                          )}
                        </span>
                      </div>
                    </div>
                  </Link>
                </motion.div>
              );
            })
          ) : (
            <Empty
              title={
                filter === "archived"
                  ? "No archived chats"
                  : query?.trim()
                    ? "No matching chats"
                    : "No conversations yet"
              }
              Icon={MessageCircle}
            >
              {filter === "archived"
                ? "Archived conversations will appear here."
                : query?.trim()
                  ? "Try a different name or message keyword."
                  : "Tap the + button below to start a chat or create a group."}
            </Empty>
          )}
        </div>

      </motion.div>

      {/* Floating Circular New Chat / Group FAB (anchored outside sliding sheet) */}
      <div className="chat-fab-wrap" ref={fabWrapRef}>
        <AnimatePresence>
          {fabOpen && (
            <motion.div
              className="chat-fab-menu"
              initial={{ opacity: 0, y: 10, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.94 }}
              transition={{ type: "spring", stiffness: 460, damping: 32 }}
            >
              <button
                type="button"
                onClick={() => {
                  setFabOpen(false);
                  onNewChat();
                }}
              >
                <MessageSquarePlus size={16} />
                <span>New chat</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setFabOpen(false);
                  onNewGroup();
                }}
              >
                <Users size={16} />
                <span>Create a group</span>
              </button>
            </motion.div>
          )}
        </AnimatePresence>
        <motion.button
          type="button"
          className={`chat-fab ${fabOpen ? "is-open" : ""}`}
          whileTap={{ scale: 0.92 }}
          aria-label="New conversation"
          aria-expanded={fabOpen}
          title="New chat or group"
          onClick={() => setFabOpen((open) => !open)}
        >
          <SolidChatPlusIcon />
        </motion.button>
      </div>

      {/* Mute Duration Picker Modal */}
      {createPortal(
        <AnimatePresence>
          {muteModalTargets && (
            <motion.div
              className="mute-modal-backdrop"
              role="dialog"
              aria-modal="true"
              aria-label={muteModalTargets.title}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onClick={(event) => {
                if (event.target === event.currentTarget)
                  setMuteModalTargets(null);
              }}
            >
              <motion.div
                className="mute-modal-card"
                initial={{ opacity: 0, scale: 0.94, y: 12 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.94, y: 8 }}
                transition={{ type: "spring", stiffness: 420, damping: 32 }}
              >
                <h3>{muteModalTargets.title}</h3>
                <p className="mute-modal-sub">
                  Choose how long to silence alerts for{" "}
                  {muteModalTargets.ids.length === 1
                    ? "this chat."
                    : `${muteModalTargets.ids.length} chats.`}
                </p>

                <div className="mute-option-list" role="radiogroup">
                  {MUTE_OPTIONS.map((opt) => {
                    const selected = muteChoice === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        className={`mute-option-row ${selected ? "is-selected" : ""}`}
                        onClick={() => setMuteChoice(opt.key)}
                      >
                        <span>{opt.label}</span>
                        <span
                          className={`mute-radio ${selected ? "is-checked" : ""}`}
                          aria-hidden="true"
                        >
                          {selected && <i />}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="mute-modal-actions">
                  <button
                    type="button"
                    className="mute-cancel-btn"
                    onClick={() => setMuteModalTargets(null)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="cream-pill-btn mute-confirm-btn"
                    onClick={async () => {
                      const opt =
                        MUTE_OPTIONS.find((item) => item.key === muteChoice) ||
                        MUTE_OPTIONS[0];
                      const until =
                        opt.durationMs === null
                          ? "always"
                          : Date.now() + opt.durationMs;
                      const ids = muteModalTargets.ids;
                      setMuteModalTargets(null);
                      await onBulkMute?.(ids, {
                        muted: true,
                        until,
                        label: opt.label,
                      });
                      exitSelection();
                    }}
                  >
                    Mute
                  </button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </aside>
  );
}
