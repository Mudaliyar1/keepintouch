import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useSelector } from "react-redux";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Copy,
  Forward,
  Info,
  MessageCircle,
  MoreVertical,
  Pencil,
  Phone,
  Reply,
  Search,
  Trash2,
  Video,
  X,
} from "lucide-react";
import { Avatar, Busy, Empty } from "../components/common";
import {
  NotificationsDrawer,
  isNotificationVisible,
  readClearedNotificationsAt,
  readDismissedNotificationIds,
} from "../components/NotificationsDrawer";
import { useCalls } from "../components/callContext";
import { useData, action } from "../hooks/useData";
import { readCachedValue, writeCachedValue } from "../services/localCache";
import {
  addLocalNotification,
  emit,
  normalizeShareUrl,
  refresh,
  request,
  showError,
  socket,
  store,
  toast,
} from "../store";
import { prefetchAvatars, resolveAvatarUrl } from "../avatarCache";
import { ChatSidebar } from "../components/chat/ChatSidebar";
import { MessageTimeline } from "../components/chat/MessageTimeline";
import { MessageContextMenu } from "../components/chat/MessageBubble";
import { ChatComposer } from "../components/chat/ChatComposer";
import { DetailsDrawer } from "../components/chat/DetailsDrawer";
import { ChatModals } from "../components/chat/ChatModals";
import { ImageLightbox } from "../components/chat/ImageLightbox";
import { VideoLightbox } from "../components/chat/VideoLightbox";
import { DocumentLightbox } from "../components/chat/DocumentLightbox";
import {
  formatMessagePreview,
  formatMuteTooltip,
  isConversationMuted,
  mergeMessage,
  mergeMessages,
  nameOf,
  newClientId,
  setConversationMuteUntil,
  syncExpiredMutes,
} from "../components/chat/chatUtils";

export function Chats({ groupsOnly = false }) {
  const { id } = useParams();
  const user = useSelector((state) => state.user);
  const navigate = useNavigate();
  const calls = useCalls();
  const listings = useData("/chat/conversations");
  const connections = useData("/users/connections");
  const notifications = useData("/users/notifications", []);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [messages, setMessages] = useState([]);
  const [callHistory, setCallHistory] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [historyError, setHistoryError] = useState("");
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [text, setText] = useState("");
  const [typingByConvo, setTypingByConvo] = useState({});
  const [reply, setReply] = useState(null);
  const [modal, setModal] = useState(null);
  const [contextMenu, setContextMenu] = useState(null);
  const [lightboxImage, setLightboxImage] = useState(null);
  const [lightboxVideo, setLightboxVideo] = useState(null);
  const [lightboxDoc, setLightboxDoc] = useState(null);
  const [lastReactionByConvo, setLastReactionByConvo] = useState({});
  const [actionPending, setActionPending] = useState(false);
  const [openingUserId, setOpeningUserId] = useState(null);
  const [details, setDetails] = useState(false);
  const [infoNotice, setInfoNotice] = useState("");
  const infoNoticeTimer = useRef(null);
  const [notifOpen, setNotifOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [file, setFile] = useState(null);
  const [progress, setProgress] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [messageQuery, setMessageQuery] = useState("");
  const [activeSearch, setActiveSearch] = useState("");
  const [searchMatches, setSearchMatches] = useState([]);
  const [searchIndex, setSearchIndex] = useState(-1);
  const [searchingChat, setSearchingChat] = useState(false);
  const [searchNotFound, setSearchNotFound] = useState(false);
  const searchReqRef = useRef(null);
  const [selected, setSelected] = useState([]);
  const [selMenuOpen, setSelMenuOpen] = useState(false);
  const selMenuRef = useRef(null);
  const [emoji, setEmoji] = useState(false);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [unreadIncoming, setUnreadIncoming] = useState(0);
  const listRef = useRef(null);
  const innerRef = useRef(null);
  const fileRef = useRef(null);
  const composerInputRef = useRef(null);
  const searchInputRef = useRef(null);
  const highlightTimer = useRef(null);
  const [highlightedId, setHighlightedId] = useState(null);
  const abortRef = useRef(null);
  const typingTimers = useRef({});
  const searchTimer = useRef(null);
  const messageRef = useRef([]);
  const reactionsByMsgRef = useRef(new Map());
  const listingsRef = useRef([]);
  const connectionsRef = useRef([]);
  const groupMembersRef = useRef([]);
  const groupMembersReloadRef = useRef(null);
  const sharedReloadRef = useRef(null);
  const detailsRef = useRef(false);
  const modalRef = useRef(null);
  const historyRequest = useRef(null);
  const appliedSearch = useRef("");
  const readIds = useRef(new Set());
  const outgoingTyping = useRef(0);
  const stickToBottomRef = useRef(true);
  const initialPositionedRef = useRef(false);
  const pendingScrollRef = useRef(null);
  const prependSnapshotRef = useRef(null);
  const lastScrollTopRef = useRef(0);
  const loadedIdRef = useRef(null);
  const current = useRef(id);
  current.current = id;

  const conversation = listings.data.find((row) => row._id === id);
  const peerRelation = conversation?.peer
    ? connections.data.find((row) => row.user?._id === conversation.peer._id)
    : null;
  const directDisconnected =
    conversation?.type === "direct" &&
    (conversation.canMessage === false ||
      (conversation.canMessage === undefined &&
        conversation.connected === false));
  const groupMembers = useData(
    id && conversation?.type === "group" ? `/chat/${id}/members` : null,
  );
  const shared = useData(id && details ? `/chat/${id}/shared` : null, {
    attachments: [],
    links: [],
  });
  const [notifSyncTick, setNotifSyncTick] = useState(0);
  useEffect(() => {
    const onSync = () => setNotifSyncTick((tick) => tick + 1);
    window.addEventListener("kit:notifications-changed", onSync);
    return () =>
      window.removeEventListener("kit:notifications-changed", onSync);
  }, []);
  const localNotifications = useSelector(
    (state) => state.localNotifications || [],
  );
  const unreadNotifications = (() => {
    void notifSyncTick;
    const clearedAt = readClearedNotificationsAt();
    const dismissedSet = new Set(readDismissedNotificationIds());
    const serverUnread = notifications.data.filter(
      (row) => !row.readAt && isNotificationVisible(row, clearedAt, dismissedSet),
    ).length;
    const localUnread = localNotifications.filter(
      (row) => !row.readAt && isNotificationVisible(row, clearedAt, dismissedSet),
    ).length;
    return serverUnread + localUnread;
  })();

  listingsRef.current = listings.data;
  connectionsRef.current = connections.data;
  groupMembersRef.current = groupMembers.data;
  groupMembersReloadRef.current = groupMembers.reload;
  sharedReloadRef.current = shared.reload;
  detailsRef.current = details;
  modalRef.current = modal;

  const showInfoNotice = (text) => {
    clearTimeout(infoNoticeTimer.current);
    setInfoNotice(text);
    infoNoticeTimer.current = setTimeout(() => setInfoNotice(""), 5000);
  };

  useEffect(() => {
    if (!details) {
      clearTimeout(infoNoticeTimer.current);
      setInfoNotice("");
    } else if (id) {
      sharedReloadRef.current?.();
      groupMembersReloadRef.current?.();
    }
  }, [details, id]);
  groupMembersRef.current = groupMembers.data;

  // Auto-expire timed conversation mutes on mount, every 30s, on tab refocus, and on expiry events
  useEffect(() => {
    const runSync = () => {
      syncExpiredMutes({
        conversations: listingsRef.current,
        onUnmuted: (expiredIds) => {
          const set = new Set(expiredIds);
          listings.setData((rows) =>
            rows.map((row) =>
              set.has(row._id)
                ? { ...row, settings: { ...row.settings, muted: false } }
                : row,
            ),
          );
        },
        patchSetting: (convoId) =>
          request("patch", `/chat/${convoId}/settings`, {
            muted: false,
            mutedUntil: null,
          }),
      });
    };
    const onVisibility = () => {
      if (!document.hidden) runSync();
    };
    const onMuteExpired = () => runSync();

    runSync();
    const timer = setInterval(runSync, 30_000);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("kit:mute-expired", onMuteExpired);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("kit:mute-expired", onMuteExpired);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listings.data.length]);

  const selectedMessages = messages.filter((row) => selected.includes(row._id));
  const singleSelected =
    selectedMessages.length === 1 ? selectedMessages[0] : null;
  const singleOwn = Boolean(
    singleSelected && singleSelected.sender?._id === user._id,
  );
  const canReplySelected = Boolean(
    singleSelected && !singleSelected.deletedAt && !singleSelected.state,
  );
  const canEditSelected = Boolean(
    singleSelected &&
      singleOwn &&
      !singleSelected.deletedAt &&
      singleSelected.text,
  );
  const canCopySelected = selectedMessages.some(
    (row) => !row.deletedAt && row.text,
  );
  const canForwardSelected = selectedMessages.some((row) => !row.deletedAt);

  useEffect(() => {
    if (selected.length === 0) {
      setSelMenuOpen(false);
      return;
    }
    const onKey = (event) => {
      if (event.key === "Escape") {
        if (selMenuOpen) setSelMenuOpen(false);
        else setSelected([]);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [selected.length, selMenuOpen]);

  useEffect(() => {
    if (!selMenuOpen) return;
    const onDown = (event) => {
      if (!selMenuRef.current?.contains(event.target)) setSelMenuOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [selMenuOpen]);

  const timeline = [
    ...messages.map((row) => ({ ...row, kind: "message" })),
    ...callHistory.map((row) => ({ ...row, kind: "call" })),
  ].sort(
    (a, b) =>
      new Date(a.createdAt) - new Date(b.createdAt) ||
      String(a._id).localeCompare(String(b._id)),
  );

  const updateMessages = (rows) => {
    setMessages((old) => {
      const next = rows(old);
      messageRef.current = next;
      if (user?._id && id) {
        const snapshot = next.filter((m) => !m?.state).slice(-80);
        writeCachedValue(user._id, `chat:${id}`, {
          messages: snapshot,
          calls: callHistory.slice(-40),
          cursor,
          more,
          updatedAt: Date.now(),
        });
      }
      return next;
    });
  };

  const scrollBottom = (behavior = "auto") => {
    const el = listRef.current;
    if (!el) return;
    if (
      behavior === "smooth" &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    } else {
      el.scrollTop = el.scrollHeight;
    }
    lastScrollTopRef.current = el.scrollTop;
  };

  const requestScroll = (behavior = "auto") => {
    pendingScrollRef.current =
      pendingScrollRef.current === "auto" ? "auto" : behavior;
  };

  function markRead(rows, conversationId = id) {
    if (document.hidden || !conversationId) return;
    const ids = rows
      .filter(
        (row) =>
          row.sender?._id &&
          row.sender._id !== user._id &&
          !row.state &&
          !readIds.current.has(row._id),
      )
      .map((row) => row._id);
    if (!ids.length) return;
    for (const messageId of ids) readIds.current.add(messageId);
    const marked = readIds.current;
    for (let offset = 0; offset < ids.length; offset += 100) {
      const batch = ids.slice(offset, offset + 100);
      request("post", `/chat/${conversationId}/read`, { messages: batch })
        .then(() => {
          listings.setData((rows) =>
            rows.map((row) =>
              row._id === conversationId
                ? {
                    ...row,
                    unreadCount: 0,
                    settings: { ...row.settings, unread: false },
                  }
                : row,
            ),
          );
        })
        .catch(() => batch.forEach((messageId) => marked.delete(messageId)));
    }
  }

  async function load(
    before,
    search = "",
    background = false,
    replace = false,
  ) {
    if (!id) return;
    const activeId = id;
    const key = `${id}:${before || "latest"}:${search}`;
    if (historyRequest.current?.key === key) return;
    historyRequest.current?.controller.abort();
    const ticket = { key, controller: new AbortController() };
    historyRequest.current = ticket;
    setHistoryError("");
    if (!background) setLoading(true);
    try {
      const data = await request("get", `/chat/${id}/messages`, null, {
        params: { before, q: search || undefined },
        signal: ticket.controller.signal,
      });
      if (current.current !== activeId || historyRequest.current !== ticket)
        return;
      if (before && listRef.current) {
        prependSnapshotRef.current = {
          prevHeight: listRef.current.scrollHeight,
          prevTop: listRef.current.scrollTop,
        };
      } else if (!background) {
        loadedIdRef.current = activeId;
        stickToBottomRef.current = true;
        initialPositionedRef.current = false;
        setShowScrollBottom(false);
        setUnreadIncoming(0);
        requestScroll("auto");
      } else if (
        stickToBottomRef.current &&
        (data.messages.length || data.calls?.length)
      ) {
        loadedIdRef.current = activeId;
        requestScroll("auto");
      } else {
        loadedIdRef.current = activeId;
      }
      for (const row of data.messages) {
        if (row?._id) {
          reactionsByMsgRef.current.set(
            row._id,
            Array.isArray(row.reactions) ? row.reactions : [],
          );
        }
      }
      updateMessages((old) =>
        mergeMessages(
          replace ? old.filter((row) => row.state) : old,
          data.messages,
        ),
      );
      setCallHistory((old) => [
        ...new Map(
          [...(replace ? [] : old), ...(data.calls || [])].map((call) => [
            call._id,
            call,
          ]),
        ).values(),
      ]);
      setCursor((old) =>
        background && old
          ? old
          : data.nextCursor || (data.hasMore ? data.messages[0]?._id : null),
      );
      setMore((old) => (background && old ? old : data.hasMore));
      if (!before && !search && user?._id) {
        writeCachedValue(user._id, `chat:${activeId}`, {
          messages: mergeMessages(
            replace ? [] : messageRef.current.filter((m) => !m?.state),
            data.messages,
          ).slice(-80),
          calls: (data.calls || []).slice(-40),
          cursor: data.nextCursor || (data.hasMore ? data.messages[0]?._id : null),
          more: Boolean(data.hasMore),
          updatedAt: Date.now(),
        });
      }
      markRead(data.messages, activeId);
    } catch (err) {
      if (!ticket.controller.signal.aborted && current.current === activeId) {
        setHistoryError("Unable to load messages. Try again.");
        if (!background) showError(err);
      }
    } finally {
      if (historyRequest.current === ticket) {
        historyRequest.current = null;
        setLoading(false);
      }
    }
  }

  useEffect(() => {
    setReply(null);
    setFile(null);
    setSelected([]);
    setMessageQuery("");
    setActiveSearch("");
    setSearchMatches([]);
    setSearchIndex(-1);
    setSearchingChat(false);
    setSearchNotFound(false);
    searchReqRef.current?.abort();
    setSearchOpen(false);
    setDetails(false);
    setMessages([]);
    setCallHistory([]);
    setCursor(null);
    setMore(false);
    setHistoryError("");
    setModal(null);
    setContextMenu(null);
    setShowScrollBottom(false);
    setUnreadIncoming(0);
    stickToBottomRef.current = true;
    initialPositionedRef.current = false;
    pendingScrollRef.current = null;
    prependSnapshotRef.current = null;
    lastScrollTopRef.current = 0;
    loadedIdRef.current = null;
    messageRef.current = [];
    readIds.current = new Set();
    appliedSearch.current = "";
    let cancelled = false;
    if (id && user?._id) {
      readCachedValue(user._id, `chat:${id}`).then((cached) => {
        if (cancelled || current.current !== id) return;
        if (cached && (cached.messages?.length || cached.calls?.length)) {
          const cachedMsgs = cached.messages || [];
          messageRef.current = cachedMsgs;
          setMessages(cachedMsgs);
          setCallHistory(cached.calls || []);
          setCursor(cached.cursor || null);
          setMore(Boolean(cached.more));
          loadedIdRef.current = id;
          setLoading(false);
          requestScroll("auto");
          load(undefined, "", true, true);
        } else {
          load();
        }
      });
    } else {
      load();
    }
    return () => {
      cancelled = true;
      historyRequest.current?.controller.abort();
      historyRequest.current = null;
      clearTimeout(searchTimer.current);
    };
  }, [id]);

  useEffect(() => {
    if (searchOpen) {
      requestAnimationFrame(() => searchInputRef.current?.focus());
    }
  }, [searchOpen]);

  useEffect(() => {
    const visible = () => {
      if (!document.hidden && id) markRead(messageRef.current);
    };
    document.addEventListener("visibilitychange", visible);
    return () => document.removeEventListener("visibilitychange", visible);
  }, [id]);

  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el) return;
    if (prependSnapshotRef.current) {
      const { prevHeight, prevTop } = prependSnapshotRef.current;
      prependSnapshotRef.current = null;
      el.scrollTop = prevTop + (el.scrollHeight - prevHeight);
      lastScrollTopRef.current = el.scrollTop;
      return;
    }
    if (!initialPositionedRef.current && !loading && loadedIdRef.current === id) {
      el.scrollTop = el.scrollHeight;
      lastScrollTopRef.current = el.scrollTop;
      initialPositionedRef.current = true;
      stickToBottomRef.current = true;
      pendingScrollRef.current = null;
      setShowScrollBottom(false);
      setUnreadIncoming(0);
      return;
    }
    if (pendingScrollRef.current) {
      const behavior = pendingScrollRef.current;
      pendingScrollRef.current = null;
      scrollBottom(behavior);
    }
  }, [id, conversation?._id, timeline.length, loading]);

  useEffect(() => {
    const el = listRef.current;
    const inner = innerRef.current;
    if (!el || !inner || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (
        initialPositionedRef.current &&
        stickToBottomRef.current &&
        !prependSnapshotRef.current
      ) {
        el.scrollTop = el.scrollHeight;
        lastScrollTopRef.current = el.scrollTop;
      }
    });
    observer.observe(inner);
    observer.observe(el);
    return () => observer.disconnect();
  }, [id, conversation?._id]);

  useEffect(() => {
    const receive = (message) => {
      if (message?._id) {
        reactionsByMsgRef.current.set(
          message._id,
          Array.isArray(message.reactions) ? message.reactions : [],
        );
      }
      listings.reload();
      if (message.conversation) {
        clearTimeout(typingTimers.current[message.conversation]);
        setTypingByConvo((prev) => {
          if (!prev[message.conversation]) return prev;
          const next = { ...prev };
          delete next[message.conversation];
          return next;
        });
      }
      if (message.conversation !== id) return;
      const own = message.sender?._id === user._id;
      if (own || stickToBottomRef.current) {
        stickToBottomRef.current = true;
        requestScroll("smooth");
      } else {
        setUnreadIncoming((count) => count + 1);
      }
      updateMessages((old) => mergeMessages(old, [message]));
      markRead([message]);
      if (detailsRef.current) sharedReloadRef.current?.();
    };
    const changed = (message) => {
      if (message?._id) {
        const cached = reactionsByMsgRef.current.get(message._id);
        const existingMsg = messageRef.current.find(
          (row) => row._id === message._id,
        );
        const prevReactions = cached || existingMsg?.reactions || [];
        const nextReactions = Array.isArray(message.reactions)
          ? message.reactions
          : [];
        reactionsByMsgRef.current.set(message._id, nextReactions);

        const senderId = String(
          message.sender?._id || message.sender?.id || message.sender || "",
        );
        const isOwnMessage = senderId === String(user._id);

        if (isOwnMessage && !message.deletedAt && nextReactions.length > 0) {
          const added = nextReactions.find(
            (next) =>
              next?.user &&
              next?.emoji &&
              String(next.user) !== String(user._id) &&
              !prevReactions.some(
                (prev) =>
                  String(prev.user) === String(next.user) &&
                  prev.emoji === next.emoji,
              ),
          );
          if (added) {
            const reactorId = String(added.user);
            const fromMember = groupMembersRef.current.find(
              (m) => String(m.user?._id) === reactorId,
            )?.user?.name;
            const fromListing = listingsRef.current.find(
              (c) => String(c.peer?._id) === reactorId,
            )?.peer?.name;
            const fromConnection = connectionsRef.current.find(
              (c) => String(c.user?._id) === reactorId,
            )?.user?.name;
            const reactorName =
              fromMember || fromListing || fromConnection || "Someone";
            const nowIso = new Date().toISOString();
            const previewText =
              formatMessagePreview(message).text || "Your message";
            const title = `${reactorName} reacted ${added.emoji} to your message`;
            const link = `/app/chats/${message.conversation}`;

            const targetConv = listingsRef.current.find(
              (c) => c._id === message.conversation,
            );
            const muted = isConversationMuted(targetConv);

            setLastReactionByConvo((prev) => ({
              ...prev,
              [message.conversation]: {
                emoji: added.emoji,
                reactorName,
                at: nowIso,
                messageId: message._id,
              },
            }));

            if (!muted) {
              store.dispatch(
                toast({
                  title,
                  body: previewText,
                  link,
                  kind: "reaction",
                }),
              );
            }
            store.dispatch(
              addLocalNotification({
                _id: `react-${message._id}-${reactorId}-${added.emoji}-${Date.now()}`,
                kind: "reaction",
                title,
                body: previewText,
                link,
                createdAt: nowIso,
                readAt: muted ? nowIso : null,
                isLocal: true,
              }),
            );
          }
        }
      }

      listings.reload();
      if (message.conversation === id) {
        updateMessages((old) =>
          old.map((row) =>
            row._id === message._id ? mergeMessage(row, message) : row,
          ),
        );
        if (detailsRef.current) sharedReloadRef.current?.();
      }
    };
    const receipt = (row) => {
      updateMessages((old) =>
        old.map((message) =>
          message._id === row.message
            ? mergeMessage(message, { receipts: [row] })
            : message,
        ),
      );
      listings.setData((rows) =>
        rows.map((item) =>
          item.last?._id === row.message
            ? { ...item, last: mergeMessage(item.last, { receipts: [row] }) }
            : item,
        ),
      );
    };
    const typingEvent = (row) => {
      if (!row?.conversation || row.user === user._id) return;
      clearTimeout(typingTimers.current[row.conversation]);
      if (row.typing) {
        setTypingByConvo((prev) => ({
          ...prev,
          [row.conversation]: { user: row.user, name: row.name },
        }));
        if (row.conversation === id && stickToBottomRef.current) {
          requestScroll("smooth");
        }
        typingTimers.current[row.conversation] = setTimeout(() => {
          setTypingByConvo((prev) => {
            if (!prev[row.conversation]) return prev;
            const next = { ...prev };
            delete next[row.conversation];
            return next;
          });
        }, 3500);
      } else {
        setTypingByConvo((prev) => {
          if (!prev[row.conversation]) return prev;
          const next = { ...prev };
          delete next[row.conversation];
          return next;
        });
      }
    };
    const sync = () => {
      listings.reload();
      if (!appliedSearch.current) load(undefined, "", true);
    };
    const hidden = (row) => {
      if (row.conversation === id) {
        updateMessages((old) =>
          old.filter((message) => message._id !== row._id),
        );
        if (detailsRef.current) sharedReloadRef.current?.();
      }
      listings.reload();
    };
    const callChanged = (row) => {
      if (row.conversation === id && !appliedSearch.current) {
        if (stickToBottomRef.current) requestScroll("smooth");
        setCallHistory((old) => [
          ...new Map([...old, row].map((call) => [call._id, call])).values(),
        ]);
      }
      listings.reload();
    };
    const bindings = {
      message: receive,
      "message:update": changed,
      "message:hidden": hidden,
      "call:history": callChanged,
      receipt,
      typing: typingEvent,
      conversation: () => {
        listings.reload();
        connections.reload();
        groupMembersReloadRef.current?.();
        sharedReloadRef.current?.();
        if (id && !appliedSearch.current) load(undefined, "", true);
        if (modalRef.current?.type === "memberChanges" && id) {
          request("get", `/chat/${id}/member-changes`)
            .then((events) =>
              setModal((old) =>
                old?.type === "memberChanges" ? { ...old, events } : old,
              ),
            )
            .catch(() => {});
        }
      },
      connect: sync,
      notification: () => {
        listings.reload();
        connections.reload();
        notifications.reload();
      },
      presence: (presence) => {
        listings.setData((rows) =>
          rows.map((row) =>
            row.peer?._id === presence.user
              ? {
                  ...row,
                  peer: {
                    ...row.peer,
                    online: presence.online,
                    lastSeen: presence.lastSeen,
                  },
                }
              : row,
          ),
        );
        connections.setData((rows) =>
          rows.map((row) =>
            row.user?._id === presence.user
              ? {
                  ...row,
                  user: {
                    ...row.user,
                    online: presence.online,
                    lastSeen: presence.lastSeen,
                  },
                }
              : row,
          ),
        );
      },
    };
    Object.entries(bindings).forEach(([event, fn]) => socket.on(event, fn));
    return () =>
      Object.entries(bindings).forEach(([event, fn]) => socket.off(event, fn));
  }, [id, user._id]);

  function type(value) {
    setText(value);
    if (id && (!value || Date.now() - outgoingTyping.current > 1500)) {
      outgoingTyping.current = Date.now();
      emit("typing", { conversation: id, typing: Boolean(value) }).catch(
        () => {},
      );
    }
  }

  async function jumpToSearchMatch(targetId) {
    if (!targetId || !id) return;
    stickToBottomRef.current = false;
    setShowScrollBottom(true);
    const alreadyLoaded = messageRef.current.some((row) => row._id === targetId);
    if (!alreadyLoaded) {
      const oldestLoadedId = messageRef.current[0]?._id;
      try {
        const data = await request("get", `/chat/${id}/messages`, null, {
          params: {
            ...(oldestLoadedId && { before: oldestLoadedId }),
            until: targetId,
          },
        });
        if (current.current !== id) return;
        updateMessages((old) => mergeMessages(old, data.messages || []));
        setCallHistory((old) => [
          ...new Map(
            [...old, ...(data.calls || [])].map((call) => [call._id, call]),
          ).values(),
        ]);
        setCursor(data.nextCursor || null);
        setMore(Boolean(data.hasMore));
        requestAnimationFrame(() => {
          setTimeout(() => handleJumpToMessage(targetId), 30);
        });
        return;
      } catch (err) {
        showError(err);
        return;
      }
    }
    handleJumpToMessage(targetId);
  }

  function stepSearch(delta) {
    if (!searchMatches.length) return;
    const base = searchIndex < 0 ? 0 : searchIndex;
    const nextIdx = Math.max(
      0,
      Math.min(searchMatches.length - 1, base + delta),
    );
    setSearchIndex(nextIdx);
    jumpToSearchMatch(searchMatches[nextIdx]);
  }

  function handleSearchChange(value) {
    setMessageQuery(value);
    const trimmed = value.trim();
    setActiveSearch(trimmed);
    clearTimeout(searchTimer.current);
    searchReqRef.current?.abort();
    if (!trimmed) {
      setSearchMatches([]);
      setSearchIndex(-1);
      setSearchingChat(false);
      setSearchNotFound(false);
      return;
    }
    setSearchingChat(true);
    setSearchNotFound(false);
    const targetConversation = id;
    searchTimer.current = setTimeout(async () => {
      const controller = new AbortController();
      searchReqRef.current = controller;
      try {
        const res = await request("get", `/chat/${targetConversation}/search`, null, {
          params: { q: trimmed },
          signal: controller.signal,
        });
        if (controller.signal.aborted || current.current !== targetConversation)
          return;
        const matches = Array.isArray(res?.matches) ? res.matches : [];
        setSearchMatches(matches);
        if (!matches.length) {
          setSearchIndex(-1);
          setSearchNotFound(true);
        } else {
          setSearchNotFound(false);
          setSearchIndex(0);
          jumpToSearchMatch(matches[0]);
        }
      } catch (err) {
        if (!controller.signal.aborted) showError(err);
      } finally {
        if (searchReqRef.current === controller) {
          searchReqRef.current = null;
          setSearchingChat(false);
        }
      }
    }, 240);
  }

  function clearSearch() {
    clearTimeout(searchTimer.current);
    searchReqRef.current?.abort();
    setMessageQuery("");
    setActiveSearch("");
    setSearchMatches([]);
    setSearchIndex(-1);
    setSearchingChat(false);
    setSearchNotFound(false);
    appliedSearch.current = "";
  }

  async function sendPayload(payload) {
    if (!socket.connected) {
      if (store.getState().token) socket.connect();
      return request("post", "/chat/messages", payload);
    }
    try {
      return await emit("message:send", payload);
    } catch (err) {
      if (
        !["Connection unavailable", "Session expired", "Unauthorized"].includes(
          err?.message,
        )
      )
        throw err;
      if (err?.message !== "Connection unavailable")
        await refresh().catch(() => {});
      return request("post", "/chat/messages", payload);
    }
  }

  async function send(input, existing) {
    const payload = {
      conversation: id,
      clientId: existing?.clientId || newClientId(),
      text: input.text || "",
      ...(input.media && { media: input.media._id }),
      ...(input.replyTo && { replyTo: input.replyTo }),
      ...(input.forward && { forward: input.forward }),
    };
    const optimistic = {
      ...payload,
      _id: payload.clientId,
      sender: { _id: user._id, name: user.name },
      createdAt: new Date().toISOString(),
      media: input.media,
      state: "sending",
    };
    stickToBottomRef.current = true;
    setShowScrollBottom(false);
    setUnreadIncoming(0);
    requestScroll("smooth");
    updateMessages((old) =>
      existing
        ? old.map((row) => (row._id === existing._id ? optimistic : row))
        : [...old, optimistic],
    );
    try {
      const row = await sendPayload(payload);
      updateMessages((old) =>
        old.map((message) =>
          message.clientId === payload.clientId
            ? mergeMessage(message, { ...row, state: undefined })
            : message,
        ),
      );
      listings.reload();
    } catch (err) {
      updateMessages((old) =>
        old.map((message) =>
          message.clientId === payload.clientId && message.state === "sending"
            ? { ...message, state: "failed" }
            : message,
        ),
      );
      showError(err);
    }
  }

  async function upload(value, category = "attachment", meta = null) {
    // Voice notes reset the composer immediately and show an optimistic audio bubble while uploading
    if (category === "voice") {
      const clientId = newClientId();
      const localUrl = URL.createObjectURL(value);
      const replyId = reply?._id;
      const nowIso = new Date().toISOString();
      const audioMime = value.type?.startsWith("audio/")
        ? value.type
        : meta?.mimeType || "audio/webm";
      const optimistic = {
        _id: clientId,
        clientId,
        conversation: id,
        sender: { _id: user._id, name: user.name, avatar: user.avatar },
        text: "",
        media: {
          _id: `local-${clientId}`,
          localUrl,
          filename: value.name || `voice-note-${Date.now()}.webm`,
          mime: audioMime,
          mimeType: audioMime,
          kind: "audio",
          resourceType: "audio",
          category: "voice",
          isVoiceNote: true,
          duration: meta?.duration || 0,
        },
        replyTo: replyId || null,
        reactions: [],
        receipts: [],
        createdAt: nowIso,
        state: "sending",
      };

      setReply(null);
      stickToBottomRef.current = true;
      updateMessages((old) => [...old, optimistic]);
      requestScroll("smooth");

      try {
        const form = new FormData();
        form.append("conversation", id);
        form.append("category", "voice");
        form.append("file", value);
        const result = await request("post", "/media", form);
        const mediaPayload = {
          ...result,
          category: "voice",
          kind: "audio",
          resourceType: "audio",
          isVoiceNote: true,
          mime: result.mime?.startsWith("audio/") ? result.mime : audioMime,
          mimeType: audioMime,
        };
        const saved = await emit("message:send", {
          conversation: id,
          clientId,
          text: "",
          media: result._id || result,
          ...(replyId && { replyTo: replyId }),
        }).catch(async () => {
          return request("post", `/chat/${id}/messages`, {
            clientId,
            text: "",
            media: result._id || result,
            ...(replyId && { replyTo: replyId }),
          });
        });

        updateMessages((old) =>
          old.map((row) =>
            row.clientId === clientId
              ? mergeMessage(row, {
                  ...(saved && typeof saved === "object" ? saved : {}),
                  media: {
                    ...mediaPayload,
                    ...(saved?.media && typeof saved.media === "object"
                      ? saved.media
                      : {}),
                    localUrl,
                    isVoiceNote: true,
                    kind: "audio",
                    category: "voice",
                  },
                  state: undefined,
                })
              : row,
          ),
        );
        listings.reload();
        setTimeout(() => URL.revokeObjectURL(localUrl), 60_000);
      } catch (err) {
        updateMessages((old) =>
          old.map((row) =>
            row.clientId === clientId ? { ...row, state: "failed" } : row,
          ),
        );
        showError(err);
      }
      return;
    }

    setUploading(true);
    setProgress(0);
    abortRef.current = new AbortController();
    try {
      const form = new FormData();
      form.append("conversation", id);
      form.append("category", category);
      form.append("file", value);
      const result = await request("post", "/media", form, {
        signal: abortRef.current.signal,
        onUploadProgress: (event) =>
          setProgress(Math.round((event.progress || 0) * 100)),
      });
      await send({ text: text.trim(), media: result, replyTo: reply?._id });
      setText("");
      setReply(null);
      setFile(null);
    } catch (err) {
      showError(err);
      throw err;
    } finally {
      setUploading(false);
    }
  }

  function submit(event) {
    event.preventDefault();
    if (uploading) return;
    composerInputRef.current?.focus({ preventScroll: true });
    if (file) {
      upload(file).catch(() => {});
      return;
    }
    if (!text.trim()) return;
    send({ text: text.trim(), replyTo: reply?._id });
    setText("");
    setReply(null);
    emit("typing", { conversation: id, typing: false }).catch(() => {});
  }

  const select = (messageId) =>
    setSelected((old) =>
      old.includes(messageId)
        ? old.filter((value) => value !== messageId)
        : [...old, messageId],
    );

  async function bulkDeleteMessages(mode = "hide", targetIds = selected) {
    const ids = Array.isArray(targetIds) ? [...targetIds] : [];
    if (!ids.length) return;
    setActionPending(true);
    const succeeded = [];
    const updatedRows = new Map();
    const failed = [];
    for (const messageId of ids) {
      try {
        const res = await request("patch", `/chat/messages/${messageId}`, {
          action: mode === "delete" ? "delete" : "hide",
        });
        succeeded.push(messageId);
        if (mode === "delete" && res?._id) {
          updatedRows.set(messageId, res);
        }
      } catch {
        failed.push(messageId);
      }
    }
    if (succeeded.length) {
      if (mode === "delete") {
        updateMessages((old) =>
          old.map((row) =>
            updatedRows.has(row._id)
              ? mergeMessage(row, updatedRows.get(row._id))
              : row,
          ),
        );
      } else {
        updateMessages((old) =>
          old.filter((row) => !succeeded.includes(row._id)),
        );
      }
      listings.reload();
    }
    setSelected(failed);
    setModal(null);
    setActionPending(false);
    if (failed.length) {
      store.dispatch(
        toast(`Deleted ${succeeded.length}; ${failed.length} failed`),
      );
    } else if (mode === "delete") {
      store.dispatch(
        toast(
          succeeded.length === 1
            ? "Message deleted for everyone"
            : `${succeeded.length} messages deleted for everyone`,
        ),
      );
    } else {
      store.dispatch(
        toast(
          succeeded.length === 1
            ? "Message deleted for you"
            : `${succeeded.length} messages deleted for you`,
        ),
      );
    }
  }

  async function messageAction(message, kind, value) {
    try {
      if (kind === "reply") {
        setReply(message);
        setModal(null);
        requestAnimationFrame(() => composerInputRef.current?.focus());
        return;
      }
      if (kind === "copy") {
        await navigator.clipboard.writeText(message.text);
        store.dispatch(toast("Message copied"));
        setModal(null);
        return;
      }
      if (kind === "select") {
        select(message._id);
        setModal(null);
        return;
      }
      if (kind === "forward") {
        setModal({ type: "forward", message });
        return;
      }
      if (kind === "retry") {
        await send(
          {
            text: message.text,
            media: message.media,
            replyTo: message.replyTo,
          },
          message,
        );
        setModal(null);
        return;
      }
      setActionPending(true);
      const result = await request("patch", `/chat/messages/${message._id}`, {
        action: kind,
        ...value,
      });
      if (kind === "hide")
        updateMessages((old) => old.filter((row) => row._id !== message._id));
      else
        updateMessages((old) =>
          old.map((row) =>
            row._id === message._id ? mergeMessage(row, result) : row,
          ),
        );
      setModal(null);
      listings.reload();
    } catch (err) {
      showError(err);
    } finally {
      setActionPending(false);
    }
  }

  async function toggleSetting(key) {
    try {
      await action(
        "patch",
        `/chat/${id}/settings`,
        { [key]: !conversation.settings[key] },
        listings.reload,
      );
    } catch {}
  }

  async function createGroup(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      const row = await action(
        "post",
        "/chat/groups",
        {
          name: form.get("name"),
          description: form.get("description"),
          members: form.getAll("members"),
        },
        listings.reload,
      );
      setModal(null);
      navigate(`/app/chats/${row._id}`);
    } catch {}
  }

  async function startDirect(targetUserId) {
    if (!targetUserId) return;
    const targetKey = String(targetUserId);
    const existing = listings.data.find(
      (row) =>
        row.type === "direct" &&
        (String(row.peer?._id || "") === targetKey ||
          (Array.isArray(row.members) &&
            row.members.some(
              (m) => String(m?._id || m?.user || m) === targetKey,
            ))),
    );
    if (existing) {
      setModal(null);
      navigate(`/app/chats/${existing._id}`);
      return;
    }
    if (openingUserId === targetKey) return;
    setOpeningUserId(targetKey);
    try {
      const value = await request("post", "/chat/direct", {
        user: targetUserId,
      });
      setModal(null);
      navigate(`/app/chats/${value._id}`);
      listings.reload();
    } catch (err) {
      showError(err);
    } finally {
      setOpeningUserId((prev) => (prev === targetKey ? null : prev));
    }
  }

  async function applyMute(ids, { muted, until, label }) {
    try {
      for (const convoId of ids) {
        setConversationMuteUntil(convoId, muted ? until : null);
      }
      await Promise.all(
        ids.map((convoId) =>
          request("patch", `/chat/${convoId}/settings`, {
            muted,
            mutedUntil:
              muted && typeof until === "number"
                ? new Date(until).toISOString()
                : null,
          }),
        ),
      );
      await listings.reload();
      if (!muted) {
        store.dispatch(
          toast(
            ids.length > 1
              ? `Notifications unmuted for ${ids.length} chats`
              : "Notifications unmuted",
          ),
        );
      } else {
        const suffix =
          label === "Always" ? "always" : `for ${label.toLowerCase()}`;
        store.dispatch(
          toast(
            ids.length > 1
              ? `Muted ${ids.length} chats ${suffix}`
              : `Muted ${suffix}`,
          ),
        );
      }
    } catch (err) {
      showError(err);
    }
  }

  const archivedCount = listings.data.filter(
    (row) => (!groupsOnly || row.type === "group") && row.settings.archived,
  ).length;

  const filtered = listings.data.filter(
    (row) =>
      (!groupsOnly || row.type === "group") &&
      (filter === "archived"
        ? row.settings.archived
        : !row.settings.archived) &&
      (filter !== "unread" || row.unreadCount || row.settings.unread) &&
      nameOf(row).toLowerCase().includes(query.toLowerCase()),
  );

  const activeTyping = id ? typingByConvo[id] || null : null;

  useEffect(() => {
    if (activeTyping && stickToBottomRef.current) {
      requestAnimationFrame(() => scrollBottom("smooth"));
    }
  }, [activeTyping?.user]);

  const onlineStatus = conversation?.peer?.online
    ? "Online"
    : conversation?.peer?.availability
      ? conversation.peer.availability
      : conversation?.description || "Group conversation";

  useEffect(() => {
    const ids = [];
    if (user?.avatar) ids.push(user.avatar);
    for (const row of listings.data || []) {
      if (row.peer?.avatar) ids.push(row.peer.avatar);
      if (row.avatar) ids.push(row.avatar);
    }
    for (const row of connections.data || []) {
      if (row.user?.avatar) ids.push(row.user.avatar);
    }
    for (const row of groupMembers.data || []) {
      if (row.user?.avatar) ids.push(row.user.avatar);
    }
    if (ids.length) prefetchAvatars(ids);
  }, [user?.avatar, listings.data, connections.data, groupMembers.data]);

  async function openAvatarPreview(target) {
    if (!target) return;
    if (target.avatar) {
      try {
        const url = await resolveAvatarUrl(target.avatar, { full: true });
        if (!url) return;
        setLightboxImage({
          url,
          filename: target.name || "Profile photo",
          sender: target.name || "Profile photo",
          mediaId: target.avatar,
        });
      } catch (err) {
        showError(err);
      }
    }
  }

  function handleOpenGroupProfile(sender) {
    if (!sender?._id) return;
    const memberRow = groupMembers.data.find(
      (m) => String(m.user?._id || "") === String(sender._id),
    );
    setModal({
      type: "profile",
      kind: "user",
      person: memberRow?.user || sender,
      role: memberRow?.role,
    });
  }

  function handleJumpToMessage(messageId) {
    if (!messageId) return;
    const node = listRef.current?.querySelector(
      `[data-message-id="${messageId}"]`,
    );
    if (!node) return;
    node.scrollIntoView({ behavior: "smooth", block: "center" });
    setHighlightedId(messageId);
    clearTimeout(highlightTimer.current);
    highlightTimer.current = setTimeout(() => setHighlightedId(null), 1500);
  }

  function handleQuickReply(message) {
    setReply(message);
    requestAnimationFrame(() => composerInputRef.current?.focus());
  }

  function handleContextCommand(message, kind, extra) {
    setContextMenu(null);
    if (kind === "info") {
      setModal({ type: "info", message });
      return;
    }
    if (kind === "open-edit") {
      setModal({ type: "edit", message });
      return;
    }
    if (kind === "open-delete") {
      setModal({ type: "delete", mode: extra?.mode || "hide", message });
      return;
    }
    if (kind === "open-report") {
      setModal({ type: "report", message });
      return;
    }
    messageAction(message, kind, extra);
  }

  return (
    <div className={`chat-layout ${id ? "has-conversation" : ""}`}>
      <ChatSidebar
        user={user}
        groupsOnly={groupsOnly}
        activeId={id}
        listings={listings}
        filtered={filtered}
        connections={connections.data}
        query={query}
        onQueryChange={setQuery}
        filter={filter}
        onFilterChange={setFilter}
        archivedCount={archivedCount}
        unreadNotifications={unreadNotifications}
        typingByConvo={typingByConvo}
        lastReactionByConvo={lastReactionByConvo}
        onOpenNotifications={() => setNotifOpen(true)}
        onNewChat={() => setModal({ type: groupsOnly ? "group" : "new" })}
        onNewGroup={() => setModal({ type: "group" })}
        onOpenDirect={startDirect}
        onOpenAvatar={(row) => {
          if (row.type === "group") {
            setModal({ type: "profile", kind: "group", conversation: row });
          } else if (row.peer) {
            setModal({ type: "profile", kind: "user", person: row.peer });
          }
        }}
        openingUserId={openingUserId}
        onBulkSetting={async (ids, payload) => {
          try {
            await Promise.all(
              ids.map((convoId) =>
                request("patch", `/chat/${convoId}/settings`, payload),
              ),
            );
            await listings.reload();
            const label =
              "pinned" in payload
                ? payload.pinned
                  ? "Pinned"
                  : "Unpinned"
                : "muted" in payload
                  ? payload.muted
                    ? "Muted"
                    : "Unmuted"
                  : "archived" in payload
                    ? payload.archived
                      ? "Archived"
                      : "Unarchived"
                    : "unread" in payload
                      ? payload.unread
                        ? "Marked as unread"
                        : "Marked as read"
                      : "Updated";
            store.dispatch(
              toast(
                ids.length > 1 ? `${label} ${ids.length} chats` : label,
              ),
            );
          } catch (err) {
            showError(err);
          }
        }}
        onBulkMute={applyMute}
        onBulkDelete={async (ids) => {
          try {
            await Promise.all(
              ids.map((convoId) =>
                request("patch", `/chat/${convoId}/settings`, { delete: true }),
              ),
            );
            if (id && ids.includes(id)) {
              clearSearch();
              navigate("/app/chats");
            }
            listings.setData((rows) =>
              rows.filter((row) => !ids.includes(row._id)),
            );
            await listings.reload();
            store.dispatch(
              toast(
                ids.length > 1
                  ? `Deleted ${ids.length} chats`
                  : "Chat deleted from your list",
              ),
            );
          } catch (err) {
            showError(err);
          }
        }}
      />

      <section className="active-chat">
        {!conversation ? (
          id && listings.loading ? (
            <Busy />
          ) : (
            <div className="empty-chat-panel">
              <div className="empty-chat-obsidian" aria-hidden="true" />
              <div className="empty-chat-sheet">
                <Empty title="Start a real conversation" Icon={MessageCircle}>
                  Select a chat on the left or tap an active friend above to
                  jump right in.
                </Empty>
                <button
                  type="button"
                  className="cream-pill-btn mt-3"
                  onClick={() => setModal({ type: "new" })}
                >
                  New conversation
                </button>
              </div>
            </div>
          )
        ) : (
          <>
            {/* Dark Obsidian Chat Header (swaps to Selection Action Bar when messages selected) */}
            <header
              className={`chat-header-obsidian ${selected.length > 0 ? "is-selecting" : ""}`}
            >
              <AnimatePresence mode="wait" initial={false}>
                {selected.length > 0 ? (
                  <motion.div
                    key="msg-selection-bar"
                    className="chat-selection-bar"
                    initial={{ opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                  >
                    <div className="sidebar-sel-left">
                      <button
                        type="button"
                        className="dark-circle-btn sel-icon-btn"
                        aria-label="Exit message selection"
                        onClick={() => {
                          setSelected([]);
                          setSelMenuOpen(false);
                        }}
                      >
                        <ArrowLeft size={18} />
                      </button>
                      <span className="sidebar-sel-count">
                        {selected.length}
                      </span>
                    </div>

                    <div className="sidebar-sel-actions">
                      {canReplySelected && (
                        <button
                          type="button"
                          className="dark-circle-btn sel-icon-btn"
                          aria-label="Reply"
                          title="Reply"
                          onClick={() => {
                            handleQuickReply(singleSelected);
                            setSelected([]);
                          }}
                        >
                          <Reply size={17} />
                        </button>
                      )}
                      {canEditSelected && (
                        <button
                          type="button"
                          className="dark-circle-btn sel-icon-btn"
                          aria-label="Edit message"
                          title="Edit"
                          onClick={() => {
                            setModal({ type: "edit", message: singleSelected });
                            setSelected([]);
                          }}
                        >
                          <Pencil size={16} />
                        </button>
                      )}
                      <button
                        type="button"
                        className="dark-circle-btn sel-icon-btn is-danger"
                        aria-label="Delete selected messages"
                        title="Delete"
                        disabled={actionPending}
                        onClick={() => {
                          if (singleSelected) {
                            setModal({
                              type: "delete",
                              mode: singleOwn ? "delete" : "hide",
                              message: singleSelected,
                            });
                          } else if (selectedMessages.length > 1) {
                            const canEveryone = selectedMessages.every(
                              (row) =>
                                String(row.sender?._id || row.sender) ===
                                  String(user._id) &&
                                !row.deletedAt &&
                                !row.state,
                            );
                            setModal({
                              type: "bulk-delete",
                              messages: selectedMessages,
                              canEveryone,
                            });
                          }
                        }}
                      >
                        <Trash2 size={17} />
                      </button>
                      {canForwardSelected && (
                        <button
                          type="button"
                          className="dark-circle-btn sel-icon-btn"
                          aria-label="Forward selected messages"
                          title="Forward"
                          onClick={() => {
                            const forwardable = selectedMessages.filter(
                              (row) => !row.deletedAt,
                            );
                            if (forwardable.length === 1) {
                              setModal({
                                type: "forward",
                                message: forwardable[0],
                              });
                            } else if (forwardable.length > 1) {
                              setModal({
                                type: "forward",
                                message: forwardable[0],
                                messageIds: forwardable.map((r) => r._id),
                              });
                            }
                          }}
                        >
                          <Forward size={17} />
                        </button>
                      )}

                      {(canCopySelected || singleSelected) && (
                        <div className="sidebar-menu-wrap" ref={selMenuRef}>
                          <button
                            type="button"
                            className={`dark-circle-btn sel-icon-btn ${selMenuOpen ? "is-active" : ""}`}
                            aria-label="More message actions"
                            aria-expanded={selMenuOpen}
                            aria-haspopup="menu"
                            onClick={() => setSelMenuOpen((open) => !open)}
                          >
                            <MoreVertical size={17} />
                          </button>
                          <AnimatePresence>
                            {selMenuOpen && (
                              <motion.div
                                className="sidebar-dropdown"
                                role="menu"
                                aria-label="Selected message options"
                                initial={{ opacity: 0, scale: 0.94, y: -6 }}
                                animate={{ opacity: 1, scale: 1, y: 0 }}
                                exit={{ opacity: 0, scale: 0.94, y: -6 }}
                                transition={{
                                  type: "spring",
                                  stiffness: 460,
                                  damping: 32,
                                }}
                              >
                                {canCopySelected && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={async () => {
                                      setSelMenuOpen(false);
                                      const copied = selectedMessages
                                        .filter(
                                          (row) => !row.deletedAt && row.text,
                                        )
                                        .map((row) => row.text)
                                        .join("\n\n");
                                      try {
                                        await navigator.clipboard.writeText(
                                          copied,
                                        );
                                        store.dispatch(
                                          toast(
                                            selectedMessages.length > 1
                                              ? "Messages copied"
                                              : "Message copied",
                                          ),
                                        );
                                      } catch (err) {
                                        showError(err);
                                      }
                                      setSelected([]);
                                    }}
                                  >
                                    <Copy size={16} />
                                    <span>Copy</span>
                                  </button>
                                )}
                                {singleSelected && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                      setSelMenuOpen(false);
                                      setModal({
                                        type: "info",
                                        message: singleSelected,
                                      });
                                      setSelected([]);
                                    }}
                                  >
                                    <Info size={16} />
                                    <span>Message info</span>
                                  </button>
                                )}
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </div>
                      )}
                    </div>
                  </motion.div>
                ) : (
                  <motion.div
                    key="chat-default-header"
                    className="chat-header-row"
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 4 }}
                    transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                  >
                    <button
                      type="button"
                      className="dark-circle-btn mobile-back"
                      aria-label="Back to conversations"
                      onClick={() => navigate("/app/chats")}
                    >
                      <ArrowLeft size={18} />
                    </button>

                    <button
                      type="button"
                      className="chat-header-trigger"
                      onClick={() => setDetails(!details)}
                      aria-label={`Open info for ${nameOf(conversation)}`}
                      title="Conversation info"
                    >
                      <span className="chat-header-avatar-outer">
                        <span className="chat-header-avatar-ring">
                          <Avatar
                            person={conversation.peer || conversation}
                            size={38}
                          />
                        </span>
                        {conversation.peer?.online && (
                          <i className="header-online-dot" />
                        )}
                      </span>

                      <span className="chat-header-person">
                        <strong>{nameOf(conversation)}</strong>
                        <AnimatePresence mode="wait" initial={false}>
                          {activeTyping ? (
                            <motion.small
                              key="typing"
                              className="typing-text header-typing-indicator"
                              initial={{ opacity: 0, y: 3 }}
                              animate={{ opacity: 1, y: 0 }}
                              exit={{ opacity: 0, y: -3 }}
                              transition={{ duration: 0.16 }}
                            >
                              <span>
                                {conversation.type === "group" &&
                                activeTyping.name
                                  ? `${activeTyping.name.split(" ")[0]} typing`
                                  : "typing"}
                              </span>
                              <span
                                className="mini-typing-dots"
                                aria-hidden="true"
                              >
                                <i className="kit-typing-dot mini" />
                                <i className="kit-typing-dot mini" />
                                <i className="kit-typing-dot mini" />
                              </span>
                            </motion.small>
                          ) : (
                            <motion.small
                              key="status"
                              initial={{ opacity: 0, y: 3 }}
                              animate={{ opacity: 1, y: 0 }}
                              exit={{ opacity: 0, y: -3 }}
                              transition={{ duration: 0.16 }}
                            >
                              {onlineStatus}
                            </motion.small>
                          )}
                        </AnimatePresence>
                      </span>
                    </button>

                    <div className="chat-header-actions">
                      <button
                        type="button"
                        className={`dark-circle-btn ${searchOpen ? "is-active" : ""}`}
                        aria-label="Search messages"
                        title="Search messages"
                        onClick={() => {
                          if (searchOpen) {
                            clearSearch();
                            setSearchOpen(false);
                          } else {
                            setSearchOpen(true);
                          }
                        }}
                      >
                        <Search size={17} />
                      </button>
                      {["direct", "group"].includes(conversation.type) && (() => {
                        const callDisabled =
                          conversation.type === "direct"
                            ? directDisconnected
                            : Boolean(conversation.activeCall) ||
                              (conversation.permissions?.send === "admins" &&
                                conversation.settings?.role !== "admin");
                        const callPeer =
                          conversation.type === "group"
                            ? {
                                _id: conversation._id,
                                name: conversation.name,
                                avatar: conversation.avatar,
                                group: true,
                              }
                            : conversation.peer;
                        return (
                          <>
                            <button
                              type="button"
                              className="dark-circle-btn"
                              disabled={callDisabled}
                              onClick={() => calls.start(id, "voice", callPeer)}
                              aria-label="Voice call"
                              title={
                                conversation.activeCall
                                  ? "Call already in progress — tap Join"
                                  : "Voice call"
                              }
                            >
                              <Phone size={17} />
                            </button>
                            <button
                              type="button"
                              className="dark-circle-btn"
                              disabled={callDisabled}
                              onClick={() => calls.start(id, "video", callPeer)}
                              aria-label="Video call"
                              title={
                                conversation.activeCall
                                  ? "Call already in progress — tap Join"
                                  : "Video call"
                              }
                            >
                              <Video size={17} />
                            </button>
                          </>
                        );
                      })()}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              <AnimatePresence>
                {searchOpen && (
                  <motion.div
                    className="header-search-bar"
                    initial={{ opacity: 0, height: 0, marginTop: 0 }}
                    animate={{ opacity: 1, height: "auto", marginTop: 10 }}
                    exit={{ opacity: 0, height: 0, marginTop: 0 }}
                    transition={{ duration: 0.18 }}
                  >
                    <div className="header-search-inner">
                      <Search size={15} />
                      <input
                        ref={searchInputRef}
                        value={messageQuery}
                        onChange={(event) =>
                          handleSearchChange(event.target.value)
                        }
                        onKeyDown={(event) => {
                          if (event.key === "Escape") {
                            clearSearch();
                            setSearchOpen(false);
                          } else if (event.key === "Enter" && searchMatches.length) {
                            event.preventDefault();
                            stepSearch(event.shiftKey ? -1 : 1);
                          }
                        }}
                        placeholder="Search in this conversation…"
                        aria-label="Search messages in conversation"
                      />
                      {messageQuery.trim() && (
                        <>
                          {searchingChat ? (
                            <span className="header-search-status">…</span>
                          ) : searchNotFound ? (
                            <span className="header-search-status is-empty">
                              Not found
                            </span>
                          ) : searchMatches.length > 0 ? (
                            <>
                              <span className="header-search-status">
                                {searchIndex + 1}/{searchMatches.length}
                              </span>
                              <button
                                type="button"
                                className="header-search-nav"
                                disabled={searchIndex >= searchMatches.length - 1}
                                onClick={() => stepSearch(1)}
                                aria-label="Older match"
                                title="Previous match"
                              >
                                <ChevronUp size={15} />
                              </button>
                              <button
                                type="button"
                                className="header-search-nav"
                                disabled={searchIndex <= 0}
                                onClick={() => stepSearch(-1)}
                                aria-label="Newer match"
                                title="Next match"
                              >
                                <ChevronDown size={15} />
                              </button>
                            </>
                          ) : null}
                        </>
                      )}
                      {messageQuery && (
                        <button
                          type="button"
                          className="header-search-clear"
                          aria-label="Clear search"
                          onClick={clearSearch}
                        >
                          <X size={14} />
                        </button>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
              {conversation.type === "group" && conversation.activeCall && (
                <div className="live-call-banner" role="region" aria-label="Ongoing group call">
                  <div className="live-call-banner-info">
                    <span className="live-call-banner-icon" aria-hidden="true">
                      {conversation.activeCall.type === "video" ? (
                        <Video size={15} />
                      ) : (
                        <Phone size={15} />
                      )}
                    </span>
                    <div className="live-call-banner-copy">
                      <strong>
                        {conversation.activeCall.type === "video"
                          ? "Video call in progress"
                          : "Voice call in progress"}
                      </strong>
                      <small>
                        {Math.max(1, conversation.activeCall.joined?.length || 1)}{" "}
                        {(conversation.activeCall.joined?.length || 1) === 1
                          ? "participant"
                          : "participants"}
                      </small>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="live-call-join-btn"
                    onClick={() =>
                      calls.currentId === conversation.activeCall._id
                        ? calls.open()
                        : calls.join(conversation.activeCall, conversation)
                    }
                  >
                    {calls.currentId === conversation.activeCall._id
                      ? "Return to call"
                      : "Join"}
                  </button>
                </div>
              )}
            </header>

            {/* Overlapping Rounded White Chat Sheet */}
            <div className="chat-sheet">
              <MessageTimeline
                timeline={timeline}
                messages={messages}
                user={user}
                conversation={conversation}
                listRef={listRef}
                innerRef={innerRef}
                onScroll={() => {
                  const el = listRef.current;
                  if (!el) return;
                  const distanceFromBottom =
                    el.scrollHeight - el.scrollTop - el.clientHeight;
                  const scrolledUp = el.scrollTop < lastScrollTopRef.current - 2;
                  lastScrollTopRef.current = el.scrollTop;
                  if (distanceFromBottom <= 80) {
                    stickToBottomRef.current = true;
                    setShowScrollBottom(false);
                    setUnreadIncoming(0);
                  } else if (scrolledUp) {
                    stickToBottomRef.current = false;
                    setShowScrollBottom(true);
                  }
                  if (
                    initialPositionedRef.current &&
                    el.scrollTop < 35 &&
                    more &&
                    !loading &&
                    cursor
                  )
                    load(cursor, appliedSearch.current);
                }}
                more={more}
                cursor={cursor}
                loading={loading}
                historyError={historyError}
                onLoadOlder={() => load(cursor, appliedSearch.current)}
                onRetryHistory={() => load(undefined, appliedSearch.current)}
                onAction={(message, anchorRect, own) =>
                  setContextMenu({ message, anchorRect, own })
                }
                onReply={handleQuickReply}
                onQuickReact={async (message, emoji) => {
                  const prevReactions = Array.isArray(message.reactions)
                    ? message.reactions
                    : [];
                  const alreadySame = prevReactions.some(
                    (row) =>
                      String(row.user) === String(user._id) &&
                      row.emoji === emoji,
                  );
                  const nextReactions = prevReactions.filter(
                    (row) => String(row.user) !== String(user._id),
                  );
                  if (!alreadySame && emoji) {
                    nextReactions.push({ user: user._id, emoji });
                  }
                  const nextEmoji = alreadySame ? "" : emoji;

                  // Optimistically render reaction pill immediately on the bubble
                  updateMessages((old) =>
                    old.map((row) =>
                      row._id === message._id
                        ? { ...row, reactions: nextReactions }
                        : row,
                    ),
                  );
                  setSelected([]);
                  try {
                    const result = await request(
                      "patch",
                      `/chat/messages/${message._id}`,
                      {
                        action: "react",
                        emoji: nextEmoji,
                      },
                    );
                    updateMessages((old) =>
                      old.map((row) =>
                        row._id === message._id
                          ? mergeMessage(row, result)
                          : row,
                      ),
                    );
                    listings.reload();
                  } catch (err) {
                    // Roll back optimistic reaction on failure
                    updateMessages((old) =>
                      old.map((row) =>
                        row._id === message._id
                          ? { ...row, reactions: prevReactions }
                          : row,
                      ),
                    );
                    showError(err);
                  }
                }}
                onJumpToMessage={handleJumpToMessage}
                highlightedId={highlightedId}
                onOpenImage={(image) => setLightboxImage(image)}
                onOpenVideo={(video) => setLightboxVideo(video)}
                onOpenDocument={(doc) => setLightboxDoc(doc)}
                selected={selected}
                onSelect={select}
                onRedial={(type, peer) => calls.start(id, type, peer)}
                showScrollBottom={showScrollBottom}
                unreadIncoming={unreadIncoming}
                onScrollBottom={() => {
                  stickToBottomRef.current = true;
                  setShowScrollBottom(false);
                  setUnreadIncoming(0);
                  scrollBottom("smooth");
                }}
                searchQuery={activeSearch}
                isGroup={conversation.type === "group"}
                typingUser={activeTyping}
                onOpenProfile={handleOpenGroupProfile}
              />

              <ChatComposer
                text={text}
                textareaRef={composerInputRef}
                currentUserId={user._id}
                onType={type}
                onSubmit={submit}
                reply={reply}
                onClearReply={() => setReply(null)}
                file={file}
                fileRef={fileRef}
                onFileChange={(event) => {
                  setFile(event.target.files[0]);
                  event.target.value = "";
                }}
                onClearFile={() => setFile(null)}
                uploading={uploading}
                progress={progress}
                onCancelUpload={() => abortRef.current?.abort()}
                emoji={emoji}
                onToggleEmoji={() => setEmoji(!emoji)}
                onPickEmoji={(value) => {
                  type(text + value);
                  setEmoji(false);
                }}
                onUploadVoice={upload}
                directDisconnected={directDisconnected}
                peerRelation={peerRelation}
                conversationName={nameOf(conversation)}
                onAcceptRequest={() =>
                  action(
                    "patch",
                    `/users/connections/${peerRelation._id}`,
                    { action: "accept" },
                    () => Promise.all([connections.reload(), listings.reload()]),
                  ).catch(() => {})
                }
                onReconnect={() =>
                  action(
                    "post",
                    "/users/connections",
                    { user: conversation.peer._id },
                    () => Promise.all([connections.reload(), listings.reload()]),
                  )
                    .then(() =>
                      store.dispatch(toast("Connection request sent")),
                    )
                    .catch(() => {})
                }
              />
            </div>
          </>
        )}
      </section>

      <DetailsDrawer
        open={details && Boolean(conversation)}
        conversation={conversation}
        user={user}
        shared={shared}
        groupMembers={groupMembers}
        directDisconnected={directDisconnected}
        muted={conversation ? isConversationMuted(conversation) : false}
        muteLabel={
          conversation
            ? formatMuteTooltip(conversation._id, conversation.settings?.muted)
            : ""
        }
        infoNotice={infoNotice}
        onDismissInfoNotice={() => setInfoNotice("")}
        onToggleMute={() => {
          if (!conversation) return;
          if (isConversationMuted(conversation)) {
            applyMute([id], { muted: false, until: null });
          } else {
            setModal({
              type: "mute",
              conversationId: id,
              title: `Mute ${nameOf(conversation)}`,
            });
          }
        }}
        onClose={() => setDetails(false)}
        onOpenImage={(image) => setLightboxImage(image)}
        onOpenVideo={(video) => setLightboxVideo(video)}
        onOpenDocument={(doc) => setLightboxDoc(doc)}
        onStartCall={(type) =>
          calls.start(
            id,
            type,
            conversation.type === "group"
              ? {
                  _id: conversation._id,
                  name: conversation.name,
                  avatar: conversation.avatar,
                  group: true,
                }
              : conversation.peer,
          )
        }
        onOpenSearch={() => setSearchOpen(true)}
        onClearHistory={() => {
          if (confirm("Clear your conversation history?"))
            action("patch", `/chat/${id}/settings`, { clear: true }, () => {
              clearSearch();
              load(undefined, "", false, true);
              listings.reload();
            }).catch(() => {});
        }}
        onReport={() => setModal({ type: "report" })}
        onBlock={() => {
          if (confirm("Block this user?"))
            action(
              "post",
              "/users/blocks",
              { user: conversation.peer._id },
              listings.reload,
            )
              .then(() => navigate("/app/chats"))
              .catch(() => {});
        }}
        onChangeRole={(row) =>
          setModal({
            type: "confirmMemberAction",
            actionType: row.role === "admin" ? "demote" : "promote",
            row,
          })
        }
        onRemoveMember={(row) =>
          setModal({
            type: "confirmMemberAction",
            actionType: "remove",
            row,
          })
        }
        onAddMember={() => {
          const allowedToAdd =
            conversation?.settings?.role === "admin" ||
            conversation?.permissions?.add === "members";
          if (!allowedToAdd) {
            showInfoNotice(
              "You can't add members. Only group admins have permission to add members.",
            );
            return;
          }
          setModal({ type: "addMember" });
        }}
        onCopyInvite={async () => {
          const allowedToInvite =
            conversation?.settings?.role === "admin" ||
            conversation?.permissions?.invite === "members";
          if (!allowedToInvite) {
            showInfoNotice(
              "You can't share the invite link. Only group admins have permission to manage invite links.",
            );
            return;
          }
          try {
            const data = await request("post", "/users/invitations", {
              conversation: id,
            });
            await navigator.clipboard.writeText(normalizeShareUrl(data.url));
            store.dispatch(toast("Invitation link copied"));
          } catch (err) {
            showInfoNotice(err?.response?.data?.error || err?.message || "Failed to copy invite link");
          }
        }}
        onEditGroup={() => {
          const allowedToEdit =
            conversation?.settings?.role === "admin" ||
            conversation?.permissions?.edit === "members";
          if (!allowedToEdit) {
            showInfoNotice(
              "You can't edit group settings. Only group admins can edit group info and permissions.",
            );
            return;
          }
          setModal({ type: "groupEdit" });
        }}
        onViewMemberChanges={async () => {
          try {
            const events = await request("get", `/chat/${id}/member-changes`);
            setModal({ type: "memberChanges", events });
          } catch (err) {
            showError(err);
          }
        }}
        onLeaveGroup={() =>
          action(
            "delete",
            `/chat/${id}/members/${user._id}`,
            null,
            listings.reload,
          )
            .then(() => navigate("/app/chats"))
            .catch(() => {})
        }
        onOpenHeroAvatar={() => {
          const hero = conversation.peer || conversation;
          if (hero.avatar) {
            openAvatarPreview(hero);
          } else if (conversation.type === "group") {
            setModal({
              type: "profile",
              kind: "group",
              conversation,
            });
          } else if (conversation.peer) {
            setModal({
              type: "profile",
              kind: "user",
              person: conversation.peer,
            });
          }
        }}
        onOpenMemberProfile={(row) => {
          if (!row?.user) return;
          setModal({
            type: "profile",
            kind: "user",
            person: row.user,
            role: row.role,
          });
        }}
      />

      <MessageContextMenu
        menuState={contextMenu}
        own={Boolean(contextMenu?.own)}
        onClose={() => setContextMenu(null)}
        onCommand={handleContextCommand}
        onOpenDocument={(doc) => setLightboxDoc(doc)}
      />

      <ImageLightbox
        image={lightboxImage}
        onClose={() => setLightboxImage(null)}
      />

      <VideoLightbox
        video={lightboxVideo}
        onClose={() => setLightboxVideo(null)}
      />

      <DocumentLightbox
        doc={lightboxDoc}
        onClose={() => setLightboxDoc(null)}
      />

      <NotificationsDrawer
        open={notifOpen}
        onClose={() => {
          setNotifOpen(false);
          notifications.reload();
        }}
      />

      <ChatModals
        modal={modal}
        onClose={() => setModal(null)}
        setModal={setModal}
        user={user}
        conversation={conversation}
        listings={listings.data}
        connections={connections.data}
        groupMembers={groupMembers.data}
        actionPending={actionPending}
        onStartDirect={startDirect}
        onCreateGroup={createGroup}
        onUpdateGroup={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          action(
            "patch",
            `/chat/${id}/group`,
            {
              name: form.get("name"),
              description: form.get("description"),
              ...(conversation.settings.role === "admin" && {
                permissions: Object.fromEntries(
                  ["send", "edit", "add", "invite"].map((key) => [
                    key,
                    form.get(key),
                  ]),
                ),
              }),
            },
            listings.reload,
          )
            .then(() => setModal(null))
            .catch(() => {});
        }}
        onUploadGroupAvatar={async (event) => {
          const value = event.target.files[0];
          if (!value) return;
          const form = new FormData();
          form.append("file", value);
          form.append("category", "group-avatar");
          form.append("conversation", id);
          try {
            await request("post", "/media", form);
            await listings.reload();
            store.dispatch(toast("Group photo updated"));
          } catch (error) {
            showError(error);
          }
        }}
        onAddMember={(userIds, shareHistory = false) => {
          const list = Array.isArray(userIds) ? userIds : [userIds];
          if (!list.length) return;
          setActionPending(true);
          action(
            "post",
            `/chat/${id}/members`,
            { users: list, shareHistory: Boolean(shareHistory) },
            groupMembers.reload,
          )
            .then(() => {
              setModal(null);
              store.dispatch(
                toast(
                  list.length === 1
                    ? "Member added to group"
                    : `${list.length} members added to group`,
                ),
              );
            })
            .catch(() => {})
            .finally(() => setActionPending(false));
        }}
        onConfirmMemberAction={(actionType, row) => {
          setActionPending(true);
          const done =
            actionType === "remove"
              ? action(
                  "delete",
                  `/chat/${id}/members/${row.user._id}`,
                  null,
                  groupMembers.reload,
                )
              : action(
                  "patch",
                  `/chat/${id}/members/${row.user._id}`,
                  { role: actionType === "promote" ? "admin" : "member" },
                  groupMembers.reload,
                );
          done
            .then(() => setModal(null))
            .catch(() => {})
            .finally(() => setActionPending(false));
        }}
        onMute={async (convoId, opts) => {
          setModal(null);
          await applyMute([convoId], opts);
        }}
        onMessageAction={(message, kind, value) =>
          messageAction(message, kind, value).then(() => setSelected([]))
        }
        onBulkDeleteMessages={bulkDeleteMessages}
        onForward={(targetConversationId, messageIds) => {
          const ids = Array.isArray(messageIds) ? messageIds : [messageIds];
          return Promise.all(
            ids.map((mid) =>
              sendPayload({
                conversation: targetConversationId,
                clientId: newClientId(),
                forward: mid,
              }),
            ),
          )
            .then(() => {
              setModal(null);
              setSelected([]);
              store.dispatch(
                toast(
                  ids.length > 1
                    ? `Forwarded ${ids.length} messages`
                    : "Message forwarded",
                ),
              );
            })
            .catch(showError);
        }}
        onSubmitReport={(event) => {
          event.preventDefault();
          const data = Object.fromEntries(new FormData(event.currentTarget));
          action("post", "/users/reports", {
            ...data,
            conversation: id,
            ...(conversation.peer && { target: conversation.peer._id }),
            ...(modal.message && { message: modal.message._id }),
          })
            .then(() => {
              setModal(null);
              store.dispatch(toast("Report submitted"));
            })
            .catch(() => {});
        }}
        onViewPhoto={openAvatarPreview}
        onSendRequest={async (targetId) => {
          setActionPending(true);
          try {
            await request("post", "/users/connections", { user: targetId });
            await Promise.all([
              connections.reload(),
              groupMembers.reload(),
            ]);
            store.dispatch(toast("Connection request sent"));
            return request("get", `/users/card/${targetId}`);
          } catch (err) {
            showError(err);
            throw err;
          } finally {
            setActionPending(false);
          }
        }}
        onAcceptRequest={async (connId, targetId) => {
          setActionPending(true);
          try {
            await request("patch", `/users/connections/${connId}`, {
              action: "accept",
            });
            await Promise.all([
              connections.reload(),
              groupMembers.reload(),
              listings.reload(),
            ]);
            store.dispatch(toast("Connection request accepted"));
            return request("get", `/users/card/${targetId}`);
          } catch (err) {
            showError(err);
            throw err;
          } finally {
            setActionPending(false);
          }
        }}
        onStartDirectCall={(convoId, callType, peer) =>
          calls.start(convoId, callType, peer)
        }
      />
    </div>
  );
}
