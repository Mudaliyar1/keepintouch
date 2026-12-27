import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useTransform,
} from "framer-motion";
import {
  Check,
  CheckCheck,
  Copy,
  Download,
  Ellipsis,
  ExternalLink,
  Eye,
  FileText,
  Flag,
  Forward,
  Info,
  LoaderCircle,
  Paperclip,
  Pause,
  Pencil,
  Phone,
  PhoneIncoming,
  PhoneOutgoing,
  Play,
  Plus,
  Reply,
  RotateCcw,
  SmilePlus,
  SquareCheck,
  Trash2,
  Video,
} from "lucide-react";
import { Avatar } from "../common";
import { request, showError } from "../../store";
import {
  QUICK_EMOJIS,
  callSummary,
  fileExtLabel,
  formatFileSize,
  formatMediaDuration,
  formatMessagePreview,
  isDocumentMedia,
  isPdfMedia,
  isVoiceMedia,
  timeOf,
} from "./chatUtils";

const FLOAT_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];
const VOICE_BAR_COUNT = 24;

function formatVoiceDuration(sec) {
  const safe = Number.isFinite(sec) && sec > 0 ? sec : 0;
  const mins = Math.floor(safe / 60);
  const rem = Math.floor(safe % 60);
  return `${mins}:${String(rem).padStart(2, "0")}`;
}

function buildWaveformBars(seed, count = VOICE_BAR_COUNT) {
  const str = String(seed || "kit-voice");
  let hash = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const bars = [];
  for (let i = 0; i < count; i += 1) {
    hash ^= i * 17 + 31;
    hash = Math.imul(hash, 16777619);
    const norm = ((hash >>> 0) % 1000) / 1000;
    const envelope = 0.6 + 0.4 * Math.sin(((i + 1) / (count + 1)) * Math.PI);
    bars.push(Math.min(1, Math.max(0.22, (0.28 + norm * 0.72) * envelope)));
  }
  return bars;
}

function groupReactions(reactions = []) {
  const map = new Map();
  for (const row of reactions) {
    if (!row?.emoji) continue;
    map.set(row.emoji, (map.get(row.emoji) || 0) + 1);
  }
  return Array.from(map.entries()).map(([emoji, count]) => ({ emoji, count }));
}

const VOICE_SPEEDS = [1, 1.5, 2];

function VoiceNotePlayer({ url, mediaId, initialDuration = 0, uploading = false }) {
  const audioRef = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(initialDuration || 0);
  const [speedIndex, setSpeedIndex] = useState(0);
  const [error, setError] = useState(false);

  const speed = VOICE_SPEEDS[speedIndex];
  const bars = useMemo(() => buildWaveformBars(mediaId), [mediaId]);
  const progress = duration > 0 ? Math.min(1, current / duration) : 0;

  useEffect(() => {
    setError(false);
    setPlaying(false);
    setCurrent(0);
    setDuration(initialDuration || 0);
  }, [url, initialDuration]);

  function cycleSpeed(event) {
    event.stopPropagation();
    const nextIndex = (speedIndex + 1) % VOICE_SPEEDS.length;
    setSpeedIndex(nextIndex);
    if (audioRef.current) {
      audioRef.current.playbackRate = VOICE_SPEEDS[nextIndex];
    }
  }

  if (!url) {
    return (
      <div className="vn-player vn-skeleton" aria-label="Loading voice note">
        <span className="vn-play-btn is-loading" />
        <div className="vn-waveform" aria-hidden="true">
          {bars.map((height, i) => (
            <span
              key={i}
              className="vn-bar"
              style={{ height: `${Math.round(height * 22)}px` }}
            />
          ))}
        </div>
        <span className="vn-duration">0:00</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="vn-player vn-error" role="alert">
        <span>Unable to play voice note</span>
      </div>
    );
  }

  function togglePlay(event) {
    event.stopPropagation();
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      audio.playbackRate = speed;
      audio.play().catch(() => setError(true));
    } else {
      audio.pause();
    }
  }

  function handleSeek(event) {
    event.stopPropagation();
    const audio = audioRef.current;
    if (!audio || !duration) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    audio.currentTime = ratio * duration;
    setCurrent(ratio * duration);
  }

  return (
    <div
      className={`vn-player ${uploading ? "is-uploading" : ""}`}
      onClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <audio
        ref={audioRef}
        src={url}
        preload="metadata"
        onLoadedMetadata={(event) => {
          const d = event.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
          event.currentTarget.playbackRate = speed;
        }}
        onDurationChange={(event) => {
          const d = event.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onTimeUpdate={(event) => setCurrent(event.currentTarget.currentTime)}
        onPlay={(event) => {
          event.currentTarget.playbackRate = speed;
          setPlaying(true);
        }}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setCurrent(0);
        }}
        onError={() => setError(true)}
      />

      <button
        type="button"
        className="vn-play-btn"
        onClick={togglePlay}
        aria-label={playing ? "Pause voice message" : "Play voice message"}
      >
        {playing ? (
          <Pause size={14} fill="currentColor" strokeWidth={0} />
        ) : (
          <Play
            size={14}
            fill="currentColor"
            strokeWidth={0}
            style={{ marginLeft: 2 }}
          />
        )}
      </button>

      <div
        className="vn-waveform"
        role="slider"
        tabIndex={0}
        aria-label="Voice message playback position"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progress * 100)}
        onClick={handleSeek}
        onKeyDown={(event) => {
          const audio = audioRef.current;
          if (!audio || !duration) return;
          if (event.key === "ArrowRight") {
            event.stopPropagation();
            audio.currentTime = Math.min(duration, audio.currentTime + 2);
          } else if (event.key === "ArrowLeft") {
            event.stopPropagation();
            audio.currentTime = Math.max(0, audio.currentTime - 2);
          }
        }}
      >
        {bars.map((height, i) => {
          const played = i / VOICE_BAR_COUNT < progress;
          return (
            <span
              key={i}
              className={`vn-bar ${played ? "is-played" : ""}`}
              style={{ height: `${Math.round(height * 22)}px` }}
            />
          );
        })}
      </div>

      <span className="vn-duration">
        {formatVoiceDuration(playing || current > 0 ? current : duration)}
      </span>

      <button
        type="button"
        className={`vn-speed-pill ${speed > 1 ? "is-boosted" : ""}`}
        aria-label={`Playback speed ${speed}x`}
        title="Change playback speed"
        onClick={cycleSpeed}
      >
        {speed}×
      </button>
    </div>
  );
}

function ReplyThumb({ media }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!media?._id || !media?.mime?.startsWith("image/")) return;
    let alive = true;
    request("get", `/media/${media._id}`)
      .then((data) => {
        if (alive) setUrl(data.url);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [media?._id, media?.mime]);

  if (!url) return null;
  return <img className="reply-quote-thumb" src={url} alt="" />;
}

function VideoThumbnail({ url, media, sender, createdAt, onOpenVideo }) {
  const [duration, setDuration] = useState(0);

  if (!url) {
    return <div className="video-thumb-skeleton" aria-hidden="true" />;
  }

  return (
    <button
      type="button"
      className="video-thumb-card"
      aria-label={`Play ${media.filename || "video"}`}
      onClick={(event) => {
        event.stopPropagation();
        onOpenVideo?.({
          url,
          mediaId: media._id,
          filename: media.filename,
          sender,
          createdAt,
        });
      }}
    >
      <video
        src={url}
        muted
        playsInline
        preload="metadata"
        onLoadedMetadata={(event) => {
          const d = event.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onDurationChange={(event) => {
          const d = event.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
      />
      <span className="video-thumb-play" aria-hidden="true">
        <Play
          size={20}
          fill="currentColor"
          strokeWidth={0}
          style={{ marginLeft: 2 }}
        />
      </span>
      {duration > 0 && (
        <span className="video-thumb-duration">
          {formatMediaDuration(duration)}
        </span>
      )}
    </button>
  );
}

function openUrlExternally(url, filename) {
  const opened = window.open(url, "_blank", "noopener,noreferrer");
  if (!opened) {
    const link = document.createElement("a");
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    if (filename) link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }
}

function DocumentCard({ media, initialUrl, sender, createdAt, onOpenDocument }) {
  const [opening, setOpening] = useState(false);
  const cachedRef = useRef({ url: "", fetchedAt: 0 });
  const isPdf = isPdfMedia(media);
  const ext = fileExtLabel(media);
  const sizeText = formatFileSize(media.bytes || media.size);
  const metaLabel = [ext, sizeText].filter(Boolean).join(" · ");

  useEffect(() => {
    if (initialUrl && !cachedRef.current.url) {
      cachedRef.current = { url: initialUrl, fetchedAt: Date.now() };
    }
  }, [initialUrl]);

  async function handleOpen(event) {
    event.stopPropagation();
    if (opening) return;
    setOpening(true);
    try {
      let signedUrl = cachedRef.current.url;
      const fresh = Date.now() - cachedRef.current.fetchedAt < 90_000;
      if (!signedUrl || !fresh) {
        const data = await request("get", `/media/${media._id}`);
        signedUrl = data.url;
        cachedRef.current = { url: signedUrl, fetchedAt: Date.now() };
      }
      if (!signedUrl) return;
      if (isPdf) {
        onOpenDocument?.({
          url: signedUrl,
          mediaId: media._id,
          filename: media.filename,
          mime: media.mime,
          bytes: media.bytes || media.size,
          sender,
          createdAt,
        });
      } else {
        openUrlExternally(signedUrl, media.filename);
      }
    } catch (err) {
      showError(err);
    } finally {
      setOpening(false);
    }
  }

  return (
    <button
      type="button"
      className="doc-card"
      onClick={handleOpen}
      aria-label={`Open ${media.filename || "document"}`}
      aria-busy={opening || undefined}
      disabled={opening}
    >
      <span className={`doc-card-badge ${isPdf ? "is-pdf" : "is-file"}`}>
        {opening ? (
          <LoaderCircle size={18} className="spin" />
        ) : (
          <FileText size={19} />
        )}
      </span>
      <span className="doc-card-copy">
        <strong title={media.filename}>{media.filename || "Document"}</strong>
        <small>{metaLabel}</small>
      </span>
      <span className="doc-card-open-icon" aria-hidden="true">
        {isPdf ? <Eye size={16} /> : <ExternalLink size={15} />}
      </span>
    </button>
  );
}

export function Attachment({
  media,
  sender,
  createdAt,
  uploading = false,
  onOpenImage,
  onOpenVideo,
  onOpenDocument,
}) {
  const [url, setUrl] = useState(media.localUrl || "");
  useEffect(() => {
    if (media.localUrl) {
      setUrl(media.localUrl);
      return;
    }
    let alive = true;
    request("get", `/media/${media._id}`)
      .then((data) => {
        if (alive) setUrl(data.url);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [media._id, media.localUrl]);

  // Always check voice/audio FIRST so audio-only WebM blobs never flash as video cards
  if (isVoiceMedia(media)) {
    return (
      <div className="attachment attachment-voice-wrap">
        <VoiceNotePlayer
          url={url}
          mediaId={media._id}
          initialDuration={media.duration || 0}
          uploading={uploading}
        />
      </div>
    );
  }

  if (media.mime?.startsWith("image/")) {
    return (
      <div className="attachment attachment-image-wrap">
        {url ? (
          <button
            type="button"
            className="attachment-image-btn"
            aria-label={`Open ${media.filename || "image"}`}
            onClick={() =>
              onOpenImage?.({
                url,
                mediaId: media._id,
                filename: media.filename,
                sender,
                createdAt,
              })
            }
          >
            <img src={url} alt={media.filename || "Shared image"} />
          </button>
        ) : (
          <div className="attachment-img-skeleton" aria-hidden="true" />
        )}
      </div>
    );
  }

  if (media.mime?.startsWith("video/")) {
    return (
      <div className="attachment attachment-video-wrap">
        <VideoThumbnail
          url={url}
          media={media}
          sender={sender}
          createdAt={createdAt}
          onOpenVideo={onOpenVideo}
        />
      </div>
    );
  }

  return (
    <div className="attachment attachment-doc-wrap">
      <DocumentCard
        media={media}
        initialUrl={url}
        sender={sender}
        createdAt={createdAt}
        onOpenDocument={onOpenDocument}
      />
    </div>
  );
}

export function LocalAttachmentPreview({ file }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const value = URL.createObjectURL(file);
    setUrl(value);
    return () => URL.revokeObjectURL(value);
  }, [file]);
  if (file.type.startsWith("image/"))
    return <img className="file-preview" src={url} alt="Attachment preview" />;
  if (file.type.startsWith("video/"))
    return (
      <video
        className="file-preview"
        src={url}
        muted
        playsInline
        preload="metadata"
      />
    );
  return <Paperclip size={17} />;
}

export function MessageReceipt({
  message,
  expectedRecipients,
  isGroup = false,
}) {
  const explicitIds = Array.isArray(message.recipientIds)
    ? message.recipientIds.map(String)
    : null;
  const required =
    typeof message.recipientCount === "number"
      ? message.recipientCount
      : typeof expectedRecipients === "number"
        ? expectedRecipients
        : isGroup
          ? null
          : 1;
  const senderId = String(message.sender?._id || message.sender || "");
  const eligibleSet = explicitIds ? new Set(explicitIds) : null;
  const relevantReceipts = (message.receipts || []).filter((row) => {
    const uid = String(row.user || "");
    if (!uid || uid === senderId) return false;
    return eligibleSet ? eligibleSet.has(uid) : true;
  });
  const readUsers = new Set(
    relevantReceipts
      .filter((row) => row.readAt)
      .map((row) => String(row.user)),
  );
  const deliveredUsers = new Set(
    relevantReceipts
      .filter((row) => row.deliveredAt || row.readAt)
      .map((row) => String(row.user)),
  );
  const allRead =
    required !== null && required > 0 && readUsers.size >= required;
  const allDelivered =
    required !== null && required > 0 && deliveredUsers.size >= required;
  const status =
    message.state === "sending"
      ? "Sending"
      : message.state === "failed"
        ? "Failed"
        : allRead
          ? "Read"
          : allDelivered
            ? "Delivered"
            : "Sent";
  return (
    <span
      title={status === "Read" ? "Seen" : status}
      aria-label={status === "Read" ? "Seen" : status}
      role="img"
      className={`message-receipt ${status === "Read" ? "read-status" : ""}`}
    >
      {status === "Sending" ? (
        "…"
      ) : status === "Failed" ? (
        "!"
      ) : status === "Sent" ? (
        <Check size={14} strokeWidth={2.3} />
      ) : (
        <CheckCheck size={15} strokeWidth={2.3} />
      )}
    </span>
  );
}

function HighlightedText({ text, query }) {
  if (!text) return null;
  const trimmed = query?.trim();
  if (!trimmed) return text;
  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const parts = text.split(new RegExp(`(${escaped})`, "gi"));
  return parts.map((part, idx) =>
    part.toLowerCase() === trimmed.toLowerCase() ? (
      <mark key={idx} className="msg-highlight">
        {part}
      </mark>
    ) : (
      part
    ),
  );
}

export function CallRow({ call, userId, redial }) {
  const { name, status, own } = callSummary(call, userId);
  const Icon = call.type === "video" ? Video : Phone;
  const Direction = own ? PhoneOutgoing : PhoneIncoming;
  const missed = call.status === "missed" || call.status === "rejected";
  return (
    <motion.div
      layout="position"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      className={`message-row call-row ${own ? "own" : ""}`}
    >
      <div className="message-bubble call-bubble">
        <span className={`call-record-icon ${missed ? "call-missed" : ""}`}>
          <Icon size={18} />
        </span>
        <div className="call-record-copy">
          <strong>{name}</strong>
          <small>
            <Direction size={12} /> {own ? "Outgoing" : "Incoming"} · {status}
          </small>
        </div>
        {!["ringing", "answered"].includes(call.status) && (
          <button
            type="button"
            className="icon-button"
            onClick={redial}
            aria-label={`Call again (${name.toLowerCase()})`}
            title="Call again"
          >
            <Icon size={16} />
          </button>
        )}
      </div>
      <span className="bubble-meta">{timeOf(call.createdAt)}</span>
    </motion.div>
  );
}

export function MessageContextMenu({
  menuState,
  own,
  onClose,
  onCommand,
  onOpenDocument,
}) {
  const menuRef = useRef(null);
  const [showMoreEmojis, setShowMoreEmojis] = useState(false);
  const [coords, setCoords] = useState({
    top: -9999,
    left: -9999,
    ready: false,
    flipped: false,
  });

  useEffect(() => {
    setShowMoreEmojis(false);
  }, [menuState?.message?._id]);

  useLayoutEffect(() => {
    if (!menuState?.anchorRect || !menuRef.current) return;
    const rect = menuState.anchorRect;
    const pop = menuRef.current.getBoundingClientRect();
    const pad = 12;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let left = own ? rect.right - pop.width : rect.left;
    if (left + pop.width > vw - pad) left = vw - pop.width - pad;
    if (left < pad) left = pad;

    const spaceBelow = vh - rect.bottom - pad;
    const spaceAbove = rect.top - pad;
    let top = rect.bottom + 8;
    let flipped = false;
    if (spaceBelow < pop.height && spaceAbove > spaceBelow) {
      top = rect.top - pop.height - 8;
      flipped = true;
    }
    if (top < pad) top = pad;
    if (top + pop.height > vh - pad) top = Math.max(pad, vh - pop.height - pad);

    setCoords({ top, left, ready: true, flipped });
  }, [menuState, own, showMoreEmojis]);

  useEffect(() => {
    if (!menuState) return;
    const onPointerDown = (event) => {
      if (!menuRef.current?.contains(event.target)) onClose();
    };
    const onKey = (event) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onClose);
    document.addEventListener("scroll", onClose, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onClose);
      document.removeEventListener("scroll", onClose, true);
    };
  }, [menuState, onClose]);

  if (!menuState) return null;
  const { message } = menuState;

  async function handleOpenDoc() {
    onClose();
    if (!message.media?._id) return;
    try {
      const data = await request("get", `/media/${message.media._id}`);
      if (isPdfMedia(message.media)) {
        onOpenDocument?.({
          url: data.url,
          mediaId: message.media._id,
          filename: message.media.filename,
          mime: message.media.mime,
          bytes: message.media.bytes || message.media.size,
          sender: message.sender?.name || "You",
          createdAt: message.createdAt,
        });
      } else {
        openUrlExternally(data.url, message.media.filename);
      }
    } catch (err) {
      showError(err);
    }
  }

  async function handleDownload() {
    onClose();
    if (!message.media?._id) return;
    try {
      const data = await request(
        "get",
        `/media/${message.media._id}?download=true`,
      );
      window.open(data.url, "_blank", "noopener");
    } catch (err) {
      showError(err);
    }
  }

  return createPortal(
    <AnimatePresence>
      <motion.div
        key={message._id}
        ref={menuRef}
        className="msg-float-menu"
        role="menu"
        aria-label="Message actions"
        style={{
          top: coords.top,
          left: coords.left,
          visibility: coords.ready ? "visible" : "hidden",
        }}
        initial={{
          opacity: 0,
          scale: 0.94,
          y: coords.flipped ? 8 : -8,
        }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.94, y: coords.flipped ? 6 : -6 }}
        transition={{ type: "spring", stiffness: 460, damping: 32 }}
      >
        {!message.deletedAt && !message.state && (
          <div className="msg-float-react-wrap">
            <div className="msg-float-react-pill">
              {FLOAT_REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => onCommand(message, "react", { emoji })}
                  aria-label={`React with ${emoji}`}
                >
                  {emoji}
                </button>
              ))}
              <button
                type="button"
                className="react-plus-btn"
                aria-label="More emojis"
                onClick={() => setShowMoreEmojis((prev) => !prev)}
              >
                <Plus size={15} />
              </button>
            </div>
            {showMoreEmojis && (
              <div className="msg-float-extra-emojis">
                {QUICK_EMOJIS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => onCommand(message, "react", { emoji })}
                  >
                    {emoji}
                  </button>
                ))}
                <button
                  type="button"
                  className="react-clear-mini"
                  onClick={() => onCommand(message, "react", { emoji: "" })}
                >
                  Clear
                </button>
              </div>
            )}
          </div>
        )}

        <div className="msg-float-card">
          {message.state === "failed" ? (
            <button
              type="button"
              role="menuitem"
              onClick={() => onCommand(message, "retry")}
            >
              <RotateCcw size={15} />
              <span>Retry sending</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() => onCommand(message, "info")}
              >
                <Info size={15} />
                <span>Message info</span>
              </button>
              {!message.deletedAt && (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => onCommand(message, "reply")}
                  >
                    <Reply size={15} />
                    <span>Reply</span>
                  </button>
                  {message.media && isDocumentMedia(message.media) && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleOpenDoc}
                    >
                      {isPdfMedia(message.media) ? (
                        <Eye size={15} />
                      ) : (
                        <ExternalLink size={15} />
                      )}
                      <span>Open</span>
                    </button>
                  )}
                  {message.media && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleDownload}
                    >
                      <Download size={15} />
                      <span>Download</span>
                    </button>
                  )}
                  {message.text && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => onCommand(message, "copy")}
                    >
                      <Copy size={15} />
                      <span>Copy</span>
                    </button>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => setShowMoreEmojis((prev) => !prev)}
                  >
                    <SmilePlus size={15} />
                    <span>React</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => onCommand(message, "forward")}
                  >
                    <Forward size={15} />
                    <span>Forward</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => onCommand(message, "select")}
                  >
                    <SquareCheck size={15} />
                    <span>Select</span>
                  </button>
                  {own && message.text && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => onCommand(message, "open-edit")}
                    >
                      <Pencil size={15} />
                      <span>Edit</span>
                    </button>
                  )}
                </>
              )}
              <div className="msg-float-divider" />
              {own && !message.deletedAt && (
                <button
                  type="button"
                  role="menuitem"
                  className="is-danger"
                  onClick={() =>
                    onCommand(message, "open-delete", { mode: "delete" })
                  }
                >
                  <Trash2 size={15} />
                  <span>Delete for everyone</span>
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                className="is-danger"
                onClick={() =>
                  onCommand(message, "open-delete", { mode: "hide" })
                }
              >
                <Trash2 size={15} />
                <span>Delete for me</span>
              </button>
              {!message.deletedAt && !own && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => onCommand(message, "open-report")}
                >
                  <Flag size={15} />
                  <span>Report</span>
                </button>
              )}
            </>
          )}
        </div>
      </motion.div>
    </AnimatePresence>,
    document.body,
  );
}

function SingleSelectReactionPill({
  anchorRef,
  rowRef,
  message,
  own,
  onQuickReact,
}) {
  const pillRef = useRef(null);
  const [showMore, setShowMore] = useState(false);
  const [coords, setCoords] = useState({
    top: -9999,
    left: -9999,
    ready: false,
    placedBelow: false,
  });

  useEffect(() => {
    setShowMore(false);
  }, [message?._id]);

  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    const rowEl = rowRef?.current;
    const pill = pillRef.current;
    if (!anchor || !pill) return;

    const update = () => {
      const a = anchor.getBoundingClientRect();
      const r = rowEl ? rowEl.getBoundingClientRect() : a;
      const p = pill.getBoundingClientRect();
      const pad = 12;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const headerSafe = 96;

      let left = own ? a.right - p.width : a.left;
      if (left + p.width > vw - pad) left = vw - p.width - pad;
      if (left < pad) left = pad;

      // Anchor above the full selection band edge so it never overlaps the band
      let top = r.top - p.height - 12;
      let placedBelow = false;
      if (top < headerSafe) {
        top = r.bottom + 12;
        placedBelow = true;
      }
      if (top + p.height > vh - 86) {
        top = Math.max(headerSafe, a.top - p.height - 12);
        placedBelow = false;
      }
      setCoords({ top, left, ready: true, placedBelow });
    };

    update();
    window.addEventListener("resize", update);
    document.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      document.removeEventListener("scroll", update, true);
    };
  }, [anchorRef, rowRef, message?._id, own, showMore]);

  if (!message || message.deletedAt || message.state) return null;

  const stopEvent = (event) => {
    event.stopPropagation();
  };

  return createPortal(
    <motion.div
      ref={pillRef}
      className="msg-select-react-float"
      role="toolbar"
      aria-label="Quick reactions"
      style={{
        top: coords.top,
        left: coords.left,
        visibility: coords.ready ? "visible" : "hidden",
      }}
      initial={{ opacity: 0, scale: 0.9, y: coords.placedBelow ? -6 : 6 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.9, y: coords.placedBelow ? -4 : 4 }}
      transition={{ type: "spring", stiffness: 460, damping: 32 }}
      onClick={stopEvent}
      onPointerDown={stopEvent}
      onMouseDown={stopEvent}
      onTouchStart={stopEvent}
    >
      <div
        className="msg-float-react-pill"
        onClick={stopEvent}
        onPointerDown={stopEvent}
        onMouseDown={stopEvent}
        onTouchStart={stopEvent}
      >
        {FLOAT_REACTIONS.map((emoji) => (
          <button
            key={emoji}
            type="button"
            aria-label={`React with ${emoji}`}
            onPointerDown={stopEvent}
            onMouseDown={stopEvent}
            onTouchStart={stopEvent}
            onClick={(event) => {
              event.stopPropagation();
              onQuickReact?.(message, emoji);
            }}
          >
            {emoji}
          </button>
        ))}
        <button
          type="button"
          className="react-plus-btn"
          aria-label="More emojis"
          aria-expanded={showMore}
          onPointerDown={stopEvent}
          onMouseDown={stopEvent}
          onTouchStart={stopEvent}
          onClick={(event) => {
            event.stopPropagation();
            setShowMore((prev) => !prev);
          }}
        >
          <Plus size={15} />
        </button>
      </div>
      {showMore && (
        <div
          className="msg-float-extra-emojis"
          onClick={stopEvent}
          onPointerDown={stopEvent}
          onMouseDown={stopEvent}
          onTouchStart={stopEvent}
        >
          {QUICK_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onPointerDown={stopEvent}
              onMouseDown={stopEvent}
              onTouchStart={stopEvent}
              onClick={(event) => {
                event.stopPropagation();
                onQuickReact?.(message, emoji);
              }}
            >
              {emoji}
            </button>
          ))}
        </div>
      )}
    </motion.div>,
    document.body,
  );
}

export function MessageBubble({
  message,
  own,
  currentUserId,
  reply,
  onAction,
  onReply,
  onQuickReact,
  onJumpToMessage,
  onOpenImage,
  onOpenVideo,
  onOpenDocument,
  selected,
  selectionActive,
  showQuickReact = false,
  onSelect,
  showAuthor = true,
  showMeta = true,
  isGrouped = false,
  isHighlighted = false,
  searchQuery = "",
  isGroup = false,
  expectedRecipients,
  onOpenProfile,
}) {
  const sender = message.sender?.name || "You";
  const bubbleAnchorRef = useRef(null);
  const bandRef = useRef(null);
  const hold = useRef(null);
  const holdPoint = useRef(null);
  const heldAt = useRef(0);
  const clearHold = () => {
    clearTimeout(hold.current);
    hold.current = null;
    holdPoint.current = null;
  };
  useEffect(() => () => clearTimeout(hold.current), []);
  const startSelection = () => {
    if (message.state) return;
    heldAt.current = Date.now();
    navigator.vibrate?.(12);
    onSelect(message._id);
  };
  const openActions = (element) => {
    if (message.state) return;
    heldAt.current = Date.now();
    navigator.vibrate?.(10);
    if (selectionActive) {
      onSelect(message._id);
      return;
    }
    onAction(message, element.getBoundingClientRect(), own);
  };
  const canSwipeReply =
    !selectionActive && !message.deletedAt && !message.state && Boolean(onReply);
  const swipeX = useMotionValue(0);
  const [armed, setArmed] = useState(false);
  const armedRef = useRef(false);
  const replyOpacity = useTransform(swipeX, [6, 36, 52], [0, 0.85, 1]);
  const replyScale = useTransform(swipeX, [6, 48, 64], [0.65, 1, 1.08]);

  const isImageOnly =
    !message.deletedAt &&
    message.media?.mime?.startsWith("image/") &&
    !message.text &&
    !message.forwarded;

  const isVoiceOnly =
    !message.deletedAt &&
    isVoiceMedia(message.media) &&
    !message.text &&
    !message.forwarded;

  const isVideoOnly =
    !message.deletedAt &&
    !isVoiceMedia(message.media) &&
    message.media?.mime?.startsWith("video/") &&
    !message.text &&
    !message.forwarded;

  const isDocOnly =
    !message.deletedAt &&
    isDocumentMedia(message.media) &&
    !message.text &&
    !message.forwarded;

  const hasReactions = Boolean(message.reactions?.length);
  const groupedReactions = useMemo(
    () => (hasReactions ? groupReactions(message.reactions) : []),
    [hasReactions, message.reactions],
  );

  const replyTargetName = reply?.sender?.name || "";
  const replySenderId =
    reply?.sender?._id || reply?.sender?.id || reply?.sender || "";
  const msgSenderId =
    message.sender?._id || message.sender?.id || message.sender || "";
  const replyToCurrentUser =
    Boolean(currentUserId) &&
    Boolean(replySenderId) &&
    String(replySenderId) === String(currentUserId);
  const replyToSelf =
    Boolean(replySenderId) &&
    Boolean(msgSenderId) &&
    String(replySenderId) === String(msgSenderId);

  const replyCaption = message.replyTo
    ? own
      ? replyToCurrentUser || replyToSelf
        ? "You replied to yourself"
        : replyTargetName
          ? `You replied to ${replyTargetName}`
          : "You replied"
      : replyToCurrentUser
        ? "Replied to you"
        : replyToSelf
          ? "Replied to themselves"
          : replyTargetName
            ? `Replied to ${replyTargetName}`
            : "Replied"
    : "";

  return (
    <>
      <div
        ref={bandRef}
        className={`msg-select-band ${selected ? "is-selected" : ""} ${selectionActive ? "is-selection-mode" : ""}`}
      onClickCapture={(event) => {
        if (!selectionActive || message.state) return;
        if (Date.now() - heldAt.current < 450) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        onSelect(message._id);
      }}
    >
      <motion.div
        layout="position"
        data-message-id={message._id}
        initial={{ opacity: 0, y: 10, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
        className={`message-row ${own ? "own" : ""} ${isGroup && !own && !message.system ? "has-group-avatar" : ""} ${isGrouped ? "is-grouped" : ""} ${hasReactions ? "has-reactions" : ""} ${selected ? "message-selected" : ""} ${isHighlighted ? "is-jump-highlight" : ""}`}
      >
      <div className={isGroup && !own && !message.system ? "group-msg-layout" : "group-msg-plain"}>
        {isGroup && !own && !message.system && (
          <div className="group-msg-avatar-col">
            {showAuthor ? (
              <button
                type="button"
                className="group-msg-avatar-btn"
                onClick={(event) => {
                  event.stopPropagation();
                  onOpenProfile?.(message.sender);
                }}
                aria-label={`View ${sender}'s profile`}
                title={`View ${sender}`}
              >
                <Avatar person={message.sender} size={30} />
              </button>
            ) : (
              <span className="group-msg-avatar-spacer" aria-hidden="true" />
            )}
          </div>
        )}
        <div className="group-msg-content-col">
      {!own && showAuthor && sender && !message.replyTo && (
        isGroup && onOpenProfile ? (
          <button
            type="button"
            className="message-author is-clickable"
            onClick={(event) => {
              event.stopPropagation();
              onOpenProfile(message.sender);
            }}
          >
            {sender}
          </button>
        ) : (
          <span className="message-author">{sender}</span>
        )
      )}
      {!message.deletedAt && message.replyTo && (
        <div className={`ig-reply-stack ${own ? "own" : ""}`}>
          <span className="ig-reply-caption">{replyCaption}</span>
          <button
            type="button"
            className="ig-reply-pill"
            onClick={() => onJumpToMessage?.(message.replyTo)}
            title="Jump to original message"
          >
            {reply?.media?.mime?.startsWith("image/") && (
              <ReplyThumb media={reply.media} />
            )}
            <span>
              {reply
                ? formatMessagePreview(reply).text
                : "Attachment or earlier message"}
            </span>
          </button>
        </div>
      )}
      <div className="msg-swipe-stage">
        {canSwipeReply && (
          <motion.span
            className={`msg-swipe-reply-icon ${armed ? "is-armed" : ""}`}
            style={{ opacity: replyOpacity, scale: replyScale }}
            aria-hidden="true"
          >
            <Reply size={16} />
          </motion.span>
        )}
        <motion.div
          className="bubble-wrap"
          style={canSwipeReply ? { x: swipeX, touchAction: "pan-y" } : undefined}
          drag={canSwipeReply ? "x" : false}
          dragDirectionLock
          dragConstraints={{ left: 0, right: 64 }}
          dragElastic={{ left: 0, right: 0.25 }}
          dragSnapToOrigin
          onDrag={(_, info) => {
            const nextArmed = info.offset.x >= 48;
            if (nextArmed !== armedRef.current) {
              armedRef.current = nextArmed;
              setArmed(nextArmed);
            }
          }}
          onDragEnd={(_, info) => {
            const shouldReply = info.offset.x >= 48;
            armedRef.current = false;
            setArmed(false);
            if (shouldReply) {
              navigator.vibrate?.(12);
              onReply(message);
            }
          }}
        >
          <div className="bubble-anchor" ref={bubbleAnchorRef}>
            <div
              className={`message-bubble ${isImageOnly ? "has-image-only" : ""} ${isVideoOnly ? "has-video-only" : ""} ${isVoiceOnly ? "has-voice-only" : ""} ${isDocOnly ? "has-doc-only" : ""} ${!message.deletedAt && message.media?.mime?.startsWith("image/") && !isImageOnly ? "has-image-with-text" : ""} ${!message.deletedAt && !isVoiceMedia(message.media) && message.media?.mime?.startsWith("video/") && !isVideoOnly ? "has-video-with-text" : ""}`}
              onPointerDown={(event) => {
                if (event.button !== 0 || message.state) return;
                clearHold();
                holdPoint.current = { x: event.clientX, y: event.clientY };
                hold.current = setTimeout(startSelection, 450);
              }}
              onPointerMove={(event) => {
                const point = holdPoint.current;
                if (
                  point &&
                  Math.hypot(event.clientX - point.x, event.clientY - point.y) >
                    10
                )
                  clearHold();
              }}
              onPointerUp={clearHold}
              onPointerCancel={clearHold}
              onPointerLeave={clearHold}
              onContextMenu={(event) => {
                event.preventDefault();
                clearHold();
                if (Date.now() - heldAt.current > 600)
                  openActions(event.currentTarget);
              }}
            >
              {message.deletedAt ? (
                <i className="muted">Message deleted</i>
              ) : (
                <>
                  {message.forwarded && (
                    <small className="bubble-flag">Forwarded</small>
                  )}
                  {message.media && (
                    <Attachment
                      media={message.media}
                      sender={sender}
                      createdAt={message.createdAt}
                      uploading={message.state === "sending"}
                      onOpenImage={onOpenImage}
                      onOpenVideo={onOpenVideo}
                      onOpenDocument={onOpenDocument}
                    />
                  )}
                  {message.text && (
                    <span className="message-text">
                      <HighlightedText text={message.text} query={searchQuery} />
                    </span>
                  )}
                  {message.editedAt && (
                    <small className="bubble-flag">Edited</small>
                  )}
                </>
              )}
            </div>
            {hasReactions && (
              <button
                type="button"
                className="msg-reactions"
                aria-label="Message reactions"
                onClick={(event) => {
                  event.stopPropagation();
                  if (message.state) return;
                  onAction(
                    message,
                    event.currentTarget.getBoundingClientRect(),
                    own,
                  );
                }}
              >
                {groupedReactions.map(({ emoji, count }) => (
                  <span key={emoji} className="msg-reaction-item">
                    <span>{emoji}</span>
                    {count > 1 && <small>{count}</small>}
                  </span>
                ))}
              </button>
            )}
          </div>
          {!message.state && !selectionActive && (
            <button
              type="button"
              className="message-menu icon-button"
              onClick={(event) => {
                const anchorRect = event.currentTarget.getBoundingClientRect();
                onAction(message, anchorRect, own);
              }}
              aria-label="Message actions"
            >
              <Ellipsis size={17} />
            </button>
          )}
        </motion.div>
      </div>
      {(showMeta || (own && !message.deletedAt) || message.state === "failed") && (
        <div className="bubble-meta">
          <span>{timeOf(message.createdAt)}</span>
          {own && !message.deletedAt && (
            <MessageReceipt
              message={message}
              isGroup={isGroup}
              expectedRecipients={expectedRecipients}
            />
          )}
          {message.state === "failed" && (
            <button
              type="button"
              className="text-link retry-link"
              onClick={(event) =>
                onAction(
                  message,
                  event.currentTarget.getBoundingClientRect(),
                  own,
                )
              }
            >
              Retry
            </button>
          )}
        </div>
      )}
        </div>
      </div>
      </motion.div>
    </div>
    <AnimatePresence>
      {showQuickReact && selected && (
        <SingleSelectReactionPill
          anchorRef={bubbleAnchorRef}
          rowRef={bandRef}
          message={message}
          own={own}
          onQuickReact={onQuickReact}
        />
      )}
    </AnimatePresence>
    </>
  );
}
