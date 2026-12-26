import React, { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  ArrowLeft,
  Bell,
  BellOff,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Flag,
  History,
  LoaderCircle,
  LogOut,
  Pencil,
  Phone,
  Play,
  Search,
  ShieldBan,
  ShieldCheck,
  ShieldMinus,
  Trash2,
  UserPlus,
  Video,
  X,
} from "lucide-react";
import { request, showError } from "../../store";
import { Avatar } from "../common";
import {
  fileExtLabel,
  formatFileSize,
  isPdfMedia,
  isVoiceMedia,
  nameOf,
} from "./chatUtils";

function MediaThumb({ media, onOpenImage, onOpenVideo, onOpenDocument }) {
  const [url, setUrl] = useState("");
  const [opening, setOpening] = useState(false);
  useEffect(() => {
    let alive = true;
    request("get", `/media/${media._id}`)
      .then((data) => {
        if (alive) setUrl(data.url);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [media._id]);

  const isImg = media.mime?.startsWith("image/");
  const isVideo = media.mime?.startsWith("video/");
  const isPdf = isPdfMedia(media);

  if (isImg && url) {
    return (
      <button
        type="button"
        className="media-thumb-tile"
        title={media.filename}
        onClick={() =>
          onOpenImage?.({
            url,
            mediaId: media._id,
            filename: media.filename,
          })
        }
      >
        <img src={url} alt={media.filename} />
      </button>
    );
  }

  if (isVideo && url) {
    return (
      <button
        type="button"
        className="media-thumb-tile is-video-tile"
        title={media.filename}
        aria-label={`Play ${media.filename || "video"}`}
        onClick={() =>
          onOpenVideo?.({
            url,
            mediaId: media._id,
            filename: media.filename,
          })
        }
      >
        <video src={`${url}#t=0.1`} muted playsInline preload="metadata" />
        <span className="media-thumb-play-badge" aria-hidden="true">
          <Play
            size={14}
            fill="currentColor"
            strokeWidth={0}
            style={{ marginLeft: 1 }}
          />
        </span>
      </button>
    );
  }

  async function handleOpenFile() {
    if (opening) return;
    setOpening(true);
    try {
      const signedUrl =
        url || (await request("get", `/media/${media._id}`))?.url;
      if (!signedUrl) return;
      if (isPdf) {
        onOpenDocument?.({
          url: signedUrl,
          mediaId: media._id,
          filename: media.filename,
          mime: media.mime,
          bytes: media.bytes || media.size,
        });
      } else {
        window.open(signedUrl, "_blank", "noopener,noreferrer");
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
      className="shared-doc-row"
      title={media.filename}
      aria-label={`Open ${media.filename || "document"}`}
      onClick={handleOpenFile}
      disabled={opening}
    >
      <span className="shared-doc-badge">
        {opening ? (
          <LoaderCircle size={15} className="spin" />
        ) : (
          <FileText size={16} />
        )}
        <small>{fileExtLabel(media)}</small>
      </span>
      <span className="shared-doc-meta">
        <strong>{media.filename || "Document"}</strong>
        <small>{formatFileSize(media.bytes || media.size) || fileExtLabel(media)}</small>
      </span>
      <Download size={15} className="shared-doc-action" />
    </button>
  );
}

export function DetailsDrawer({
  open,
  conversation,
  user,
  shared,
  groupMembers,
  directDisconnected,
  muted = false,
  muteLabel = "",
  infoNotice = "",
  onDismissInfoNotice,
  onToggleMute,
  onClose,
  onOpenImage,
  onOpenVideo,
  onOpenDocument,
  onStartCall,
  onOpenSearch,
  onClearHistory,
  onReport,
  onBlock,
  onChangeRole,
  onRemoveMember,
  onAddMember,
  onCopyInvite,
  onEditGroup,
  onViewMemberChanges,
  onLeaveGroup,
  onOpenHeroAvatar,
  onOpenMemberProfile,
}) {
  const [showAllMedia, setShowAllMedia] = useState(false);
  const [sharedTab, setSharedTab] = useState("all");

  useEffect(() => {
    setShowAllMedia(false);
    setSharedTab("all");
  }, [conversation?._id, open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const rawAttachments = (shared?.data?.attachments || []).filter(
    (item) => item && !isVoiceMedia(item),
  );
  const photos = rawAttachments.filter((item) => item.mime?.startsWith("image/"));
  const videos = rawAttachments.filter((item) => item.mime?.startsWith("video/"));
  const docs = rawAttachments.filter(
    (item) =>
      !item.mime?.startsWith("image/") && !item.mime?.startsWith("video/"),
  );
  const visualMedia = rawAttachments.filter(
    (item) =>
      item.mime?.startsWith("image/") || item.mime?.startsWith("video/"),
  );
  const links = shared?.data?.links || [];
  const totalShared = rawAttachments.length + links.length;
  const limit = showAllMedia ? Infinity : 6;
  const callDisabled =
    conversation?.type === "direct"
      ? directDisconnected
      : Boolean(conversation?.activeCall) ||
        (conversation?.permissions?.send === "admins" &&
          conversation?.settings?.role !== "admin");

  return (
    <AnimatePresence>
      {open && conversation && (
        <>
          <motion.div
            className="drawer-backdrop info-drawer-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onClose}
          />
          <motion.aside
            className="details-panel"
            role="dialog"
            aria-label="Conversation info"
            initial={{ x: "100%", opacity: 0.94 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: "100%", opacity: 0.94 }}
            transition={{ type: "spring", stiffness: 360, damping: 34 }}
          >
            {/* Sticky Clean Top Bar with Back Arrow */}
            <header className="info-drawer-bar">
              <div className="info-bar-left">
                <button
                  type="button"
                  className="dark-circle-btn info-back-btn"
                  onClick={onClose}
                  aria-label="Back to chat"
                >
                  <ArrowLeft size={19} />
                </button>
                <h2>Info</h2>
              </div>
            </header>

            {infoNotice && (
              <div className="info-inline-banner" role="alert">
                <AlertCircle size={16} />
                <span>{infoNotice}</span>
                <button
                  type="button"
                  onClick={onDismissInfoNotice}
                  aria-label="Dismiss notice"
                >
                  <X size={13} />
                </button>
              </div>
            )}

            <div className="info-drawer-scroll">
              {/* Profile Hero Card */}
              <section className="info-hero-card">
                <button
                  type="button"
                  className="info-hero-avatar is-clickable"
                  onClick={() => onOpenHeroAvatar?.()}
                  aria-label="View profile photo"
                  title="View photo"
                >
                  <Avatar
                    person={conversation.peer || conversation}
                    size={84}
                  />
                </button>
                <h3>{nameOf(conversation)}</h3>
                {conversation.peer?.username && (
                  <span className="info-handle-pill">
                    @{conversation.peer.username}
                  </span>
                )}
                {(conversation.peer?.about || conversation.description) && (
                  <p className="info-hero-bio">
                    {conversation.peer?.about || conversation.description}
                  </p>
                )}

                <div className="info-quick-actions">
                  {["direct", "group"].includes(conversation.type) && (
                    <>
                      <button
                        type="button"
                        className="info-action-pill"
                        disabled={callDisabled}
                        onClick={() => onStartCall("voice")}
                      >
                        <span className="info-action-circle">
                          <Phone size={18} />
                        </span>
                        <small>Voice</small>
                      </button>
                      <button
                        type="button"
                        className="info-action-pill"
                        disabled={callDisabled}
                        onClick={() => onStartCall("video")}
                      >
                        <span className="info-action-circle">
                          <Video size={18} />
                        </span>
                        <small>Video</small>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className="info-action-pill"
                    onClick={() => {
                      onClose();
                      onOpenSearch();
                    }}
                  >
                    <span className="info-action-circle">
                      <Search size={18} />
                    </span>
                    <small>Search</small>
                  </button>
                </div>
              </section>

              {/* Shared Media & Links Card */}
              {totalShared > 0 && (
                <section className="info-card">
                  <div className="info-card-head">
                    <h4>Shared media & links</h4>
                    {(visualMedia.length > 6 ||
                      docs.length > 4 ||
                      links.length > 4) && (
                      <button
                        type="button"
                        className="text-link info-see-all"
                        onClick={() => setShowAllMedia((v) => !v)}
                      >
                        {showAllMedia ? "Show less" : "See all"}
                      </button>
                    )}
                  </div>

                  <div className="shared-tabs" role="tablist">
                    {[
                      ["all", "All", totalShared],
                      ["photos", "Photos", photos.length],
                      ["videos", "Videos", videos.length],
                      ["docs", "Docs", docs.length],
                      ["links", "Links", links.length],
                    ].map(([key, label, count]) => (
                      <button
                        key={key}
                        type="button"
                        role="tab"
                        aria-selected={sharedTab === key}
                        className={`shared-tab ${sharedTab === key ? "is-active" : ""}`}
                        onClick={() => setSharedTab(key)}
                      >
                        <span>{label}</span>
                        {count > 0 && <small>{count}</small>}
                      </button>
                    ))}
                  </div>

                  {(sharedTab === "all" ||
                    sharedTab === "photos" ||
                    sharedTab === "videos") && (() => {
                    const gridItems =
                      sharedTab === "photos"
                        ? photos
                        : sharedTab === "videos"
                          ? videos
                          : visualMedia;
                    if (!gridItems.length) {
                      return sharedTab !== "all" ? (
                        <p className="shared-empty">
                          No {sharedTab} shared yet.
                        </p>
                      ) : null;
                    }
                    return (
                      <div className="info-media-grid">
                        {gridItems.slice(0, limit).map((media, index) => (
                          <MediaThumb
                            key={`${media._id}-${index}`}
                            media={media}
                            onOpenImage={onOpenImage}
                            onOpenVideo={onOpenVideo}
                            onOpenDocument={onOpenDocument}
                          />
                        ))}
                      </div>
                    );
                  })()}

                  {(sharedTab === "all" || sharedTab === "docs") &&
                    (docs.length ? (
                      <div className="shared-doc-list">
                        {docs
                          .slice(0, showAllMedia || sharedTab === "docs" ? docs.length : 3)
                          .map((media, index) => (
                            <MediaThumb
                              key={`doc-${media._id}-${index}`}
                              media={media}
                              onOpenDocument={onOpenDocument}
                            />
                          ))}
                      </div>
                    ) : (
                      sharedTab === "docs" && (
                        <p className="shared-empty">No documents shared yet.</p>
                      )
                    ))}

                  {(sharedTab === "all" || sharedTab === "links") &&
                    (links.length ? (
                      <div className="info-links-list">
                        {links
                          .slice(0, showAllMedia || sharedTab === "links" ? links.length : 4)
                          .map((link) => (
                            <a
                              className="info-link-row"
                              key={link}
                              href={link}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              <ExternalLink size={14} />
                              <span>{link}</span>
                            </a>
                          ))}
                      </div>
                    ) : (
                      sharedTab === "links" && (
                        <p className="shared-empty">No links shared yet.</p>
                      )
                    ))}
                </section>
              )}

              {/* Notifications Card (Direct & Group: Members & Admins) */}
              <section className="info-card">
                <div
                  className="info-toggle-row"
                  role="button"
                  tabIndex={0}
                  onClick={() => onToggleMute?.()}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      onToggleMute?.();
                    }
                  }}
                >
                  <div className="info-toggle-label">
                    <span className="info-row-icon">
                      {muted ? <BellOff size={15} /> : <Bell size={15} />}
                    </span>
                    <div>
                      <div>Mute notifications</div>
                      <small style={{ color: "var(--obsidian-muted)", fontSize: 11 }}>
                        {muted ? muteLabel || "Muted" : "Notifications on"}
                      </small>
                    </div>
                  </div>
                  <span
                    className={`kit-switch ${muted ? "is-on" : ""}`}
                    aria-checked={muted}
                    role="switch"
                  >
                    <span className="kit-switch-thumb" />
                  </span>
                </div>
              </section>

              {/* Group Members Card */}
              {conversation.type === "group" && (
                <section className="info-card">
                  <div className="info-card-head">
                    <h4>Members ({groupMembers.data.length})</h4>
                  </div>
                  <div className="detail-members">
                    {groupMembers.data.map((row) => (
                      <div
                        className="mini-person is-clickable"
                        key={row.user._id}
                        role="button"
                        tabIndex={0}
                        onClick={() => onOpenMemberProfile?.(row)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            onOpenMemberProfile?.(row);
                          }
                        }}
                      >
                        <Avatar person={row.user} size={36} />
                        <span className="mini-person-meta">
                          <strong>
                            {row.user.name}
                            {row.role === "admin" && (
                              <span className="member-admin-badge">Admin</span>
                            )}
                          </strong>
                          <small>
                            {row.user._id === user._id
                              ? "You"
                              : row.user.username
                                ? `@${row.user.username}`
                                : row.role === "admin"
                                  ? "Group admin"
                                  : "Member"}
                          </small>
                        </span>
                        {conversation.settings.role === "admin" &&
                          row.user._id !== user._id && (
                            <div
                              className="member-row-actions"
                              onClick={(event) => event.stopPropagation()}
                            >
                              <button
                                type="button"
                                className="member-role-btn"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  onChangeRole(row);
                                }}
                                title={
                                  row.role === "admin"
                                    ? "Change role to member"
                                    : "Promote to group admin"
                                }
                              >
                                {row.role === "admin" ? (
                                  <>
                                    <ShieldMinus size={13} />
                                    <span>Remove admin</span>
                                  </>
                                ) : (
                                  <>
                                    <ShieldCheck size={13} />
                                    <span>Make admin</span>
                                  </>
                                )}
                              </button>
                              <button
                                type="button"
                                className="icon-button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  onRemoveMember(row);
                                }}
                                aria-label="Remove member"
                                title="Remove from group"
                              >
                                <X size={15} />
                              </button>
                            </div>
                          )}
                      </div>
                    ))}
                  </div>
                  <div className="detail-group-buttons">
                    <button
                      type="button"
                      className="cream-pill-btn w-100"
                      onClick={onAddMember}
                    >
                      <UserPlus size={15} /> Add members
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline w-100"
                      onClick={onCopyInvite}
                    >
                      <Copy size={15} /> Copy invite link
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline w-100"
                      onClick={onEditGroup}
                    >
                      <Pencil size={15} /> Group info & permissions
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline w-100"
                      onClick={onViewMemberChanges}
                    >
                      <History size={15} /> View member changes
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline danger-text w-100"
                      onClick={onLeaveGroup}
                    >
                      <LogOut size={15} /> Leave group
                    </button>
                  </div>
                </section>
              )}

              {/* Safety / Danger Card */}
              <section className="info-card info-danger-card">
                <button
                  type="button"
                  className="info-danger-row"
                  onClick={onClearHistory}
                >
                  <Trash2 size={16} />
                  <span>Clear history</span>
                </button>
                <button
                  type="button"
                  className="info-danger-row"
                  onClick={onReport}
                >
                  <Flag size={16} />
                  <span>Report conversation</span>
                </button>
                {conversation.peer && (
                  <button
                    type="button"
                    className="info-danger-row is-critical"
                    onClick={onBlock}
                  >
                    <ShieldBan size={16} />
                    <span>Block user</span>
                  </button>
                )}
              </section>
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
