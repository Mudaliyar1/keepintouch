import React, { useEffect, useMemo, useState } from "react";
import { useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
  Bell,
  CheckCheck,
  ChevronDown,
  Heart,
  Megaphone,
  MessageCircle,
  Phone,
  Users,
  X,
} from "lucide-react";
import { useData } from "../hooks/useData";
import {
  markLocalNotificationsRead,
  request,
  showError,
  socket,
  store,
  toast,
} from "../store";
import { dateText } from "./common";

function iconForKind(kind) {
  if (kind === "reaction") return Heart;
  if (kind === "calls") return Phone;
  if (kind === "requests") return Users;
  if (kind === "announcement") return Megaphone;
  return MessageCircle;
}

function isSameDay(a, b) {
  const da = new Date(a);
  const db = new Date(b);
  return (
    da.getFullYear() === db.getFullYear() &&
    da.getMonth() === db.getMonth() &&
    da.getDate() === db.getDate()
  );
}

function isToday(value) {
  return value ? isSameDay(value, new Date()) : false;
}

function isMessageNotice(row) {
  return (
    row.kind === "personal" ||
    row.kind === "group" ||
    /^new message from /i.test(row.title || "")
  );
}

function extractSenderName(title = "") {
  const match = title.match(/^new message from\s+(.+)$/i);
  return match ? match[1].trim() : title;
}

function dayKey(value) {
  if (!value) return "";
  const d = new Date(value);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

/**
 * Collapses 2+ consecutive message notifications from the same sender/title
 * on the same calendar day into a single expandable group entry.
 */
function groupConsecutiveMessages(rows) {
  const groups = [];
  for (const row of rows) {
    const canGroup = isMessageNotice(row);
    const key = canGroup ? `${row.title}::${dayKey(row.createdAt)}` : null;
    const prev = groups[groups.length - 1];
    if (canGroup && prev && prev.type === "group" && prev.key === key) {
      prev.items.push(row);
      prev.unreadCount += row.readAt ? 0 : 1;
    } else if (canGroup && prev && prev.type === "single" && prev.key === key) {
      groups[groups.length - 1] = {
        type: "group",
        key,
        id: `grp-${prev.item._id}`,
        title: prev.item.title,
        sender: extractSenderName(prev.item.title),
        kind: prev.item.kind,
        link: prev.item.link,
        latestAt: prev.item.createdAt,
        items: [prev.item, row],
        unreadCount: (prev.item.readAt ? 0 : 1) + (row.readAt ? 0 : 1),
      };
    } else {
      groups.push({
        type: "single",
        key,
        id: row._id,
        item: row,
      });
    }
  }
  return groups;
}

function NotificationRow({ row, onOpen }) {
  const Icon = iconForKind(row.kind);
  return (
    <button
      type="button"
      className={`notif-item ${!row.readAt ? "is-unread" : ""}`}
      onClick={() => onOpen(row)}
    >
      <span className={`notif-item-icon kind-${row.kind || "default"}`}>
        <Icon size={16} />
      </span>
      <span className="notif-item-copy">
        <strong>{row.title}</strong>
        {row.body && <span className="notif-body">{row.body}</span>}
        <small>{dateText(row.createdAt)}</small>
      </span>
      {!row.readAt && <span className="notif-dot" aria-label="Unread" />}
    </button>
  );
}

function NotificationGroupCard({ group, onOpenItem }) {
  const [expanded, setExpanded] = useState(false);
  const Icon = iconForKind(group.kind);
  const hasUnread = group.unreadCount > 0;

  return (
    <div className={`notif-group-card ${hasUnread ? "is-unread" : ""}`}>
      <button
        type="button"
        className="notif-group-head"
        aria-expanded={expanded}
        onClick={() => setExpanded((prev) => !prev)}
      >
        <span className={`notif-item-icon kind-${group.kind || "default"}`}>
          <Icon size={16} />
        </span>
        <span className="notif-item-copy">
          <span className="notif-group-title-row">
            <strong>
              {group.sender} · {group.items.length} messages
            </strong>
            <span className="notif-count-pill">{group.items.length}</span>
          </span>
          <small>{dateText(group.latestAt)}</small>
        </span>
        {hasUnread && <span className="notif-dot" aria-label="Unread" />}
        <motion.span
          className="notif-chevron"
          initial={false}
          animate={{ rotate: expanded ? 180 : 0 }}
          transition={{ duration: 0.2 }}
        >
          <ChevronDown size={16} />
        </motion.span>
      </button>

      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            className="notif-group-body"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="notif-group-items">
              {group.items.map((item) => (
                <button
                  key={item._id}
                  type="button"
                  className={`notif-sub-item ${!item.readAt ? "is-unread" : ""}`}
                  onClick={() => onOpenItem(item)}
                >
                  <span className="notif-sub-copy">
                    {item.body ? (
                      <span className="notif-body">{item.body}</span>
                    ) : (
                      <span>{item.title}</span>
                    )}
                    <small>{dateText(item.createdAt)}</small>
                  </span>
                  {!item.readAt && (
                    <span className="notif-dot small" aria-label="Unread" />
                  )}
                </button>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function NotificationsList({ onNavigate, onClose, darkDrawer = false }) {
  const { data, loading, error, reload, setData } = useData(
    "/users/notifications",
    [],
  );
  const localNotifications = useSelector(
    (state) => state.localNotifications || [],
  );
  const navigate = useNavigate();
  const [earlierOpen, setEarlierOpen] = useState(false);

  const combined = useMemo(() => {
    const merged = [...localNotifications, ...data];
    return merged.sort(
      (a, b) => new Date(b.createdAt) - new Date(a.createdAt),
    );
  }, [localNotifications, data]);

  const unreadCount = combined.filter((row) => !row.readAt).length;

  useEffect(() => {
    const onNotice = () => reload();
    socket.on("notification", onNotice);
    return () => socket.off("notification", onNotice);
  }, [reload]);

  const { newGroups, earlierGroups, earlierCount } = useMemo(() => {
    const recent = [];
    const earlier = [];
    for (const row of combined) {
      if (!row.readAt || isToday(row.createdAt)) recent.push(row);
      else earlier.push(row);
    }
    return {
      newGroups: groupConsecutiveMessages(recent),
      earlierGroups: groupConsecutiveMessages(earlier),
      earlierCount: earlier.length,
    };
  }, [combined]);

  async function markAllRead() {
    try {
      store.dispatch(markLocalNotificationsRead());
      await request("post", "/users/notifications/read");
      setData((rows) =>
        rows.map((row) => ({
          ...row,
          readAt: row.readAt || new Date().toISOString(),
        })),
      );
      store.dispatch(toast("All notifications marked as read"));
    } catch (err) {
      showError(err);
    }
  }

  function handleOpen(row) {
    const target = row.link || "/app/chats";
    if (!row.readAt) {
      if (row.isLocal) {
        store.dispatch(markLocalNotificationsRead());
      } else {
        request("post", "/users/notifications/read").catch(() => {});
      }
    }
    onNavigate?.();
    navigate(target);
  }

  function renderEntries(entries) {
    return entries.map((entry) =>
      entry.type === "group" ? (
        <NotificationGroupCard
          key={entry.id}
          group={entry}
          onOpenItem={handleOpen}
        />
      ) : (
        <NotificationRow key={entry.id} row={entry.item} onOpen={handleOpen} />
      ),
    );
  }

  return (
    <div className={`notif-panel ${darkDrawer ? "is-dark-drawer" : ""}`}>
      {/* Single crisp sticky header */}
      <header className={darkDrawer ? "notif-sticky-bar" : "notif-panel-head"}>
        <div>
          {darkDrawer ? <h2>Notifications</h2> : <h3>Recent activity</h3>}
          <small className={darkDrawer ? "notif-sub" : "muted"}>
            {unreadCount ? `${unreadCount} unread` : "You’re all caught up"}
          </small>
        </div>
        <div className="notif-head-actions">
          {unreadCount > 0 && (
            <button
              type="button"
              className="cream-pill-btn btn-sm-pill"
              onClick={markAllRead}
            >
              <CheckCheck size={14} /> Mark all read
            </button>
          )}
          {darkDrawer && onClose && (
            <button
              type="button"
              className="dark-circle-btn"
              aria-label="Close notifications"
              onClick={onClose}
            >
              <X size={18} />
            </button>
          )}
        </div>
      </header>

      <div className={darkDrawer ? "notif-drawer-scroll" : "notif-list-body"}>
        {loading && !combined.length ? (
          <div className="skeleton-list">
            {[0, 1, 2].map((idx) => (
              <div className="skeleton-row" key={idx}>
                <span className="skeleton-circle" />
                <div className="skeleton-lines">
                  <span className="skeleton-bar w-60" />
                  <span className="skeleton-bar w-40" />
                </div>
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="chat-history-error">
            {error}{" "}
            <button type="button" className="text-link" onClick={reload}>
              Retry
            </button>
          </div>
        ) : !combined.length ? (
          <div className="notif-empty">
            <span className="notif-empty-icon">
              <Bell size={22} />
            </span>
            <strong>No notifications yet</strong>
            <p className={darkDrawer ? "notif-sub" : "muted"}>
              Messages, requests, and updates appear here.
            </p>
          </div>
        ) : (
          <div className="notif-sections">
            {/* Unread / New (Expanded by default) */}
            {newGroups.length > 0 ? (
              <div className="notif-section">
                <div className="notif-section-label">
                  <span>{unreadCount ? "New & Today" : "Today"}</span>
                  {unreadCount > 0 && (
                    <span className="notif-count-pill is-accent">
                      {unreadCount}
                    </span>
                  )}
                </div>
                <div className="notif-list">{renderEntries(newGroups)}</div>
              </div>
            ) : (
              earlierCount > 0 && (
                <div className="notif-caught-up">
                  <span className="notif-caught-up-icon">
                    <CheckCheck size={16} />
                  </span>
                  <span>No new notifications today</span>
                </div>
              )
            )}

            {/* Earlier / Read (Collapsed dropdown by default) */}
            {earlierCount > 0 && (
              <div className="notif-section">
                <button
                  type="button"
                  className="notif-accordion-btn"
                  aria-expanded={earlierOpen}
                  onClick={() => setEarlierOpen((prev) => !prev)}
                >
                  <span className="notif-accordion-label">
                    <span>Earlier notifications</span>
                    <span className="notif-count-pill">{earlierCount}</span>
                  </span>
                  <motion.span
                    className="notif-chevron"
                    initial={false}
                    animate={{ rotate: earlierOpen ? 180 : 0 }}
                    transition={{ duration: 0.22 }}
                  >
                    <ChevronDown size={17} />
                  </motion.span>
                </button>

                <AnimatePresence initial={false}>
                  {earlierOpen && (
                    <motion.div
                      className="notif-accordion-body"
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
                    >
                      <div className="notif-list notif-earlier-list">
                        {renderEntries(earlierGroups)}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function NotificationsDrawer({ open, onClose }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="drawer-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) onClose();
          }}
        >
          <motion.aside
            className="notif-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Notifications"
            initial={{ x: "100%", opacity: 0.92 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: "100%", opacity: 0.92 }}
            transition={{ type: "spring", stiffness: 360, damping: 34 }}
          >
            <NotificationsList
              darkDrawer
              onClose={onClose}
              onNavigate={onClose}
            />
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
