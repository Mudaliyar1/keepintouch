import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Check,
  CheckCheck,
  Copy,
  Eye,
  Flag,
  Forward,
  MessageCircle,
  Paperclip,
  Pencil,
  Phone,
  Reply,
  RotateCcw,
  Search,
  SquareCheck,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  Video,
} from "lucide-react";
import { request } from "../../store";
import { Avatar, Field, Modal, dateText } from "../common";
import { REACTION_EMOJIS, nameOf, timeOf } from "./chatUtils";

const MUTE_OPTIONS = [
  { key: "1h", label: "1 hour", durationMs: 1 * 60 * 60 * 1000 },
  { key: "3h", label: "3 hours", durationMs: 3 * 60 * 60 * 1000 },
  { key: "6h", label: "6 hours", durationMs: 6 * 60 * 60 * 1000 },
  { key: "always", label: "Always", durationMs: null },
];

export function ChatModals({
  modal,
  onClose,
  setModal,
  user,
  conversation,
  listings,
  connections,
  groupMembers,
  actionPending,
  onStartDirect,
  onCreateGroup,
  onUpdateGroup,
  onUploadGroupAvatar,
  onAddMember,
  onConfirmMemberAction,
  onMute,
  onMessageAction,
  onBulkDeleteMessages,
  onForward,
  onSubmitReport,
  onViewPhoto,
  onSendRequest,
  onAcceptRequest,
  onStartDirectCall,
}) {
  const [groupSearch, setGroupSearch] = useState("");
  const [selectedGroupMembers, setSelectedGroupMembers] = useState([]);
  const [addSearch, setAddSearch] = useState("");
  const [selectedAddMembers, setSelectedAddMembers] = useState([]);
  const [shareHistory, setShareHistory] = useState(false);
  const [muteChoice, setMuteChoice] = useState("1h");
  const [profileCard, setProfileCard] = useState(null);
  const [profileLoading, setProfileLoading] = useState(false);

  useEffect(() => {
    setGroupSearch("");
    setSelectedGroupMembers([]);
    setAddSearch("");
    setSelectedAddMembers([]);
    setShareHistory(false);
    setMuteChoice("1h");
  }, [modal?.type, conversation?._id]);

  useEffect(() => {
    if (modal?.type !== "profile" || modal?.kind === "group" || !modal?.person?._id) {
      setProfileCard(null);
      setProfileLoading(false);
      return;
    }
    let active = true;
    setProfileCard(null);
    setProfileLoading(true);
    request("get", `/users/card/${modal.person._id}`)
      .then((data) => {
        if (active) setProfileCard(data);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setProfileLoading(false);
      });
    return () => {
      active = false;
    };
  }, [modal?.type, modal?.kind, modal?.person?._id]);

  if (!modal) return null;

  const titles = {
    message: "Message actions",
    info: "Message info",
    edit: "Edit message",
    delete: "Delete message?",
    "bulk-delete":
      modal.messages?.length > 1
        ? `Delete ${modal.messages.length} messages?`
        : "Delete message?",
    group: "Create a group",
    new: "New conversation",
    forward: "Forward message",
    report: "Report",
    profile:
      modal.kind === "group"
        ? modal.conversation?.name || "Group profile"
        : modal.person?.name || "Profile",
    groupEdit: "Group information",
    addMember: "Add members",
    memberChanges: "Member changes",
    mute: modal.title || "Mute notifications",
    confirmMemberAction:
      modal.actionType === "remove"
        ? "Remove member?"
        : modal.actionType === "promote"
          ? "Make group admin?"
          : "Remove admin role?",
  };

  const acceptedConnections = connections.filter(
    (row) => row.state === "accepted" && row.user,
  );
  // Filter already-joined members out of addMember modal
  const memberIds = new Set(groupMembers.map((row) => row.user?._id));
  const addableConnections = acceptedConnections.filter(
    (row) => !memberIds.has(row.user._id),
  );
  const matchesQuery = (u, q) => {
    const clean = q.trim().toLowerCase().replace(/^@/, "");
    if (!clean) return true;
    return (
      u.name?.toLowerCase().includes(clean) ||
      u.username?.toLowerCase().includes(clean)
    );
  };
  const filteredCreateConnections = acceptedConnections.filter((row) =>
    matchesQuery(row.user, groupSearch),
  );
  const filteredAddable = addableConnections.filter((row) =>
    matchesQuery(row.user, addSearch),
  );
  // Filter archived and disconnected direct chats out of forward modal
  const forwardTargets = listings.filter(
    (row) =>
      !row.settings?.archived &&
      (row.type !== "direct" || row.connected !== false),
  );

  return (
    <Modal
      title={titles[modal.type] || "Actions"}
      close={onClose}
      className={modal.type === "info" ? "kit-modal-obsidian" : ""}
    >
      {modal.type === "new" && (
        <div className="modal-stack">
          <button
            type="button"
            className="cream-pill-btn w-100"
            onClick={() => setModal({ type: "group" })}
          >
            <Users size={16} /> Create a group
          </button>
          <div className="modal-person-list">
            {acceptedConnections.map((row) => (
              <button
                type="button"
                className="person-button"
                key={row._id}
                onClick={() => onStartDirect(row.user._id)}
              >
                <Avatar person={row.user} size={40} />
                <div>
                  <strong>{row.user.name}</strong>
                  <small>@{row.user.username}</small>
                </div>
              </button>
            ))}
            {!acceptedConnections.length && (
              <p className="muted text-center py-2">
                No connections yet.
              </p>
            )}
          </div>
          <Link
            to="/app/connections"
            className="text-link justify-content-center"
            onClick={onClose}
          >
            Find connections →
          </Link>
        </div>
      )}

      {modal.type === "group" && (
        <form onSubmit={onCreateGroup} className="modal-form">
          <Field label="Group name" name="name" required />
          <Field label="Description" name="description" />
          <div className="d-flex align-items-center justify-content-between mt-2 mb-1">
            <h4 className="m-0">Add connections</h4>
            {selectedGroupMembers.length > 0 && (
              <small className="muted">{selectedGroupMembers.length} selected</small>
            )}
          </div>
          <div className="modal-search-box">
            <Search size={15} />
            <input
              type="search"
              placeholder="Search connections by name or @username"
              value={groupSearch}
              onChange={(event) => setGroupSearch(event.target.value)}
            />
          </div>
          {selectedGroupMembers.map((uid) => (
            <input key={uid} type="hidden" name="members" value={uid} />
          ))}
          <div className="modal-check-list">
            {filteredCreateConnections.map((row) => {
              const checked = selectedGroupMembers.includes(row.user._id);
              return (
                <label className="setting-row compact-row" key={row._id}>
                  <span className="d-flex align-items-center gap-2 min-w-0">
                    <Avatar person={row.user} size={32} />
                    <span className="text-truncate">
                      {row.user.name}
                      {row.user.username && (
                        <small className="muted ms-1">@{row.user.username}</small>
                      )}
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(event) => {
                      const uid = row.user._id;
                      setSelectedGroupMembers((old) =>
                        event.target.checked
                          ? [...new Set([...old, uid])]
                          : old.filter((id) => id !== uid),
                      );
                    }}
                  />
                </label>
              );
            })}
            {!acceptedConnections.length ? (
              <p className="muted text-center py-2">Connect with friends to add them.</p>
            ) : (
              !filteredCreateConnections.length && (
                <p className="muted text-center py-2">No matching connections found.</p>
              )
            )}
          </div>
          <button type="submit" className="obsidian-pill-btn w-100 mt-3">
            Create group
          </button>
        </form>
      )}

      {modal.type === "groupEdit" && conversation && (
        <form onSubmit={onUpdateGroup} className="modal-form">
          <Field
            name="name"
            label="Name"
            defaultValue={conversation.name}
            required
          />
          <Field
            name="description"
            label="Description"
            defaultValue={conversation.description}
          />
          <Field label="Group photo">
            <input
              type="file"
              className="form-control"
              accept="image/jpeg,image/png,image/webp"
              onChange={onUploadGroupAvatar}
            />
          </Field>
          {conversation.settings.role === "admin" &&
            [
              ["send", "Send messages"],
              ["edit", "Edit group information"],
              ["add", "Add members"],
              ["invite", "Manage invitation links"],
            ].map(([key, label]) => (
              <Field label={label} key={key}>
                <select
                  className="form-select"
                  name={key}
                  defaultValue={conversation.permissions[key]}
                >
                  <option value="members">All members</option>
                  <option value="admins">Administrators</option>
                </select>
              </Field>
            ))}
          <button type="submit" className="obsidian-pill-btn w-100 mt-2">
            Save changes
          </button>
        </form>
      )}

      {modal.type === "addMember" && (
        <div className="modal-stack">
          <div className="modal-search-box">
            <Search size={15} />
            <input
              type="search"
              placeholder="Search people by name or @username"
              value={addSearch}
              onChange={(event) => setAddSearch(event.target.value)}
            />
          </div>
          <div className="modal-person-list">
            {filteredAddable.length ? (
              filteredAddable.map((row) => {
                const uid = row.user._id;
                const checked = selectedAddMembers.includes(uid);
                return (
                  <div className="add-member-row" key={row._id}>
                    <label className="add-member-check">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(event) => {
                          setSelectedAddMembers((old) =>
                            event.target.checked
                              ? [...new Set([...old, uid])]
                              : old.filter((item) => item !== uid),
                          );
                        }}
                      />
                      <Avatar person={row.user} size={38} />
                      <div className="add-member-info">
                        <strong>{row.user.name}</strong>
                        <small>@{row.user.username}</small>
                      </div>
                    </label>
                    <button
                      type="button"
                      className="add-member-single-btn"
                      disabled={actionPending}
                      onClick={() => onAddMember([uid], shareHistory)}
                    >
                      <UserPlus size={14} /> Add
                    </button>
                  </div>
                );
              })
            ) : (
              <p className="muted text-center py-3">
                {addableConnections.length
                  ? "No matching connections found."
                  : "All of your connections are already in this group."}
              </p>
            )}
          </div>
          {addableConnections.length > 0 && (
            <label className="share-history-toggle">
              <div className="share-history-copy">
                <strong>Share previous chat history</strong>
                <small>
                  Let new members see earlier messages, photos, videos and files.
                </small>
              </div>
              <span className="form-check form-switch m-0">
                <input
                  className="form-check-input"
                  role="switch"
                  type="checkbox"
                  checked={shareHistory}
                  onChange={(event) => setShareHistory(event.target.checked)}
                />
              </span>
            </label>
          )}
          {selectedAddMembers.length > 0 && (
            <button
              type="button"
              className="cream-pill-btn w-100 mt-1"
              disabled={actionPending}
              onClick={() => onAddMember(selectedAddMembers, shareHistory)}
            >
              <UserPlus size={16} />
              Add {selectedAddMembers.length}{" "}
              {selectedAddMembers.length === 1 ? "member" : "members"}
            </button>
          )}
        </div>
      )}

      {modal.type === "confirmMemberAction" && modal.row && (
        <div className="modal-stack">
          <p className="m-0">
            {modal.actionType === "remove"
              ? `Are you sure you want to remove ${modal.row.user.name} from this group? All group members will see a notice in chat.`
              : modal.actionType === "promote"
                ? `Are you sure you want to make ${modal.row.user.name} a group admin? They will be able to edit group settings and manage members.`
                : `Are you sure you want to remove ${modal.row.user.name} as a group admin?`}
          </p>
          <div className="d-flex flex-wrap justify-content-end gap-2 mt-2">
            <button
              type="button"
              className="btn btn-outline"
              disabled={actionPending}
              onClick={onClose}
            >
              Cancel
            </button>
            <button
              type="button"
              className={
                modal.actionType === "remove"
                  ? "btn btn-danger rounded-pill px-4"
                  : "obsidian-pill-btn"
              }
              disabled={actionPending}
              onClick={() =>
                onConfirmMemberAction?.(modal.actionType, modal.row)
              }
            >
              {actionPending
                ? "Please wait…"
                : modal.actionType === "remove"
                  ? "Remove"
                  : modal.actionType === "promote"
                    ? "Make admin"
                    : "Remove admin"}
            </button>
          </div>
        </div>
      )}

      {modal.type === "memberChanges" && (
        <div className="member-changes-list">
          {(modal.events || []).length ? (
            modal.events.map((item) => (
              <div className="member-change-row" key={item._id}>
                <Avatar
                  person={item.targetUser || item.actorUser || { name: "Member" }}
                  size={36}
                />
                <div className="member-change-copy">
                  <strong>{item.text}</strong>
                  <small>{dateText(item.createdAt)}</small>
                </div>
              </div>
            ))
          ) : (
            <p className="muted text-center py-3">
              No member changes recorded yet.
            </p>
          )}
        </div>
      )}

      {modal.type === "mute" && (
        <div className="modal-stack">
          <p className="muted m-0">
            Choose how long to silence alerts for this conversation.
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
          <div className="d-flex justify-content-end gap-2 mt-2">
            <button type="button" className="btn btn-outline" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="cream-pill-btn"
              onClick={() => {
                const opt =
                  MUTE_OPTIONS.find((item) => item.key === muteChoice) ||
                  MUTE_OPTIONS[0];
                const until =
                  opt.durationMs === null
                    ? "always"
                    : Date.now() + opt.durationMs;
                onMute?.(modal.conversationId, {
                  muted: true,
                  until,
                  label: opt.label,
                });
              }}
            >
              Mute
            </button>
          </div>
        </div>
      )}

      {modal.type === "info" && modal.message && (() => {
        const msg = modal.message;
        const isOwn = msg.sender?._id === user._id;
        const receipts = msg.receipts || [];
        const readReceipts = receipts.filter((r) => r.readAt);
        const deliveredReceipts = receipts.filter((r) => r.deliveredAt);
        const resolveRecipient = (recipientId) => {
          const rid = String(recipientId || "");
          if (String(conversation?.peer?._id || "") === rid)
            return conversation.peer;
          const member = (groupMembers || []).find(
            (m) => String(m.user?._id || "") === rid,
          );
          return member?.user || null;
        };
        const latestRead = readReceipts[0]?.readAt;
        const latestDelivered = deliveredReceipts[0]?.deliveredAt;

        return (
          <div className="info-modal-wrap">
            {/* Elevated message preview card */}
            <div className="info-modal-preview">
              <div className={`info-modal-bubble ${isOwn ? "is-own" : ""}`}>
                {msg.deletedAt ? (
                  <i className="muted">Message deleted</i>
                ) : (
                  <>
                    {msg.media && (
                      <div className="info-modal-media-chip">
                        <Paperclip size={13} />
                        <span>{msg.media.filename || "Attachment"}</span>
                      </div>
                    )}
                    {msg.text && <span>{msg.text}</span>}
                  </>
                )}
              </div>
              <div className="info-modal-preview-meta">
                <span>{msg.sender?.name || "You"}</span>
                <span>{timeOf(msg.createdAt)}</span>
                {msg.editedAt && (
                  <span className="info-edited-tag">
                    Edited · {timeOf(msg.editedAt)}
                  </span>
                )}
              </div>
            </div>

            {/* Grouped status / receipts card */}
            <div className="info-modal-receipts">
              {isOwn && (
                <>
                  <div className="info-receipt-row">
                    <span className="info-receipt-badge is-read">
                      <CheckCheck size={16} strokeWidth={2.4} />
                    </span>
                    <div className="info-receipt-copy">
                      <strong>Read</strong>
                      {readReceipts.length > 0 ? (
                        <small>{dateText(latestRead)}</small>
                      ) : (
                        <small>Not seen yet</small>
                      )}
                    </div>
                  </div>
                  {readReceipts.length > 0 && (
                    <div className="info-receipt-people">
                      {readReceipts.map((r) => {
                        const person = resolveRecipient(r.user);
                        return (
                          <div className="info-receipt-person" key={`read-${r.user}`}>
                            <Avatar person={person || { name: "Member" }} size={28} />
                            <span>{person?.name || "Recipient"}</span>
                            <small>{timeOf(r.readAt)}</small>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div className="info-receipt-row">
                    <span className="info-receipt-badge is-delivered">
                      <CheckCheck size={16} strokeWidth={2.4} />
                    </span>
                    <div className="info-receipt-copy">
                      <strong>Delivered</strong>
                      <small>
                        {latestDelivered
                          ? dateText(latestDelivered)
                          : "Pending"}
                      </small>
                    </div>
                  </div>
                </>
              )}

              <div className="info-receipt-row">
                <span className="info-receipt-badge is-sent">
                  <Check size={15} strokeWidth={2.4} />
                </span>
                <div className="info-receipt-copy">
                  <strong>Sent</strong>
                  <small>{dateText(msg.createdAt)}</small>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {modal.type === "edit" && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const text = new FormData(event.currentTarget).get("text").trim();
            if (text) onMessageAction(modal.message, "edit", { text });
          }}
        >
          <Field label="Message">
            <textarea
              name="text"
              className="form-control"
              rows={4}
              defaultValue={modal.message.text}
              required
              maxLength={8000}
              autoFocus
            />
          </Field>
          <div className="d-flex justify-content-end gap-2">
            <button
              type="button"
              className="btn btn-outline"
              onClick={() =>
                setModal({ type: "message", message: modal.message })
              }
            >
              Cancel
            </button>
            <button
              type="submit"
              className="obsidian-pill-btn"
              disabled={actionPending}
            >
              {actionPending ? "Saving…" : "Save changes"}
            </button>
          </div>
        </form>
      )}

      {modal.type === "delete" && (() => {
        const canEveryone =
          String(modal.message?.sender?._id || modal.message?.sender) ===
            String(user._id) &&
          !modal.message?.deletedAt &&
          !modal.message?.state;
        return (
          <div>
            <p className="mb-3">
              {canEveryone
                ? "Choose whether to delete this message just for you or for everyone in the chat."
                : "Remove this message from your view of this conversation?"}
            </p>
            <div className="d-flex flex-wrap justify-content-end gap-2">
              <button
                type="button"
                className="btn btn-outline"
                disabled={actionPending}
                onClick={() => setModal(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-outline"
                disabled={actionPending}
                onClick={() => onMessageAction(modal.message, "hide")}
              >
                {actionPending ? "Deleting…" : "Delete for me"}
              </button>
              {canEveryone && (
                <button
                  type="button"
                  className="btn btn-danger rounded-pill px-4"
                  disabled={actionPending}
                  onClick={() => onMessageAction(modal.message, "delete")}
                >
                  {actionPending ? "Deleting…" : "Delete for everyone"}
                </button>
              )}
            </div>
          </div>
        );
      })()}

      {modal.type === "bulk-delete" && (
        <div>
          <p className="mb-3">
            {modal.canEveryone
              ? `Choose whether to delete these ${modal.messages?.length || 0} messages just for you or for everyone in the chat.`
              : `Remove these ${modal.messages?.length || 0} messages from your view of this conversation?`}
          </p>
          <div className="d-flex flex-wrap justify-content-end gap-2">
            <button
              type="button"
              className="btn btn-outline"
              disabled={actionPending}
              onClick={() => setModal(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-outline"
              disabled={actionPending}
              onClick={() =>
                onBulkDeleteMessages?.(
                  "hide",
                  (modal.messages || []).map((m) => m._id),
                )
              }
            >
              {actionPending ? "Deleting…" : "Delete for me"}
            </button>
            {modal.canEveryone && (
              <button
                type="button"
                className="btn btn-danger rounded-pill px-4"
                disabled={actionPending}
                onClick={() =>
                  onBulkDeleteMessages?.(
                    "delete",
                    (modal.messages || []).map((m) => m._id),
                  )
                }
              >
                {actionPending ? "Deleting…" : "Delete for everyone"}
              </button>
            )}
          </div>
        </div>
      )}

      {modal.type === "message" && (
        <div className="message-action-list">
          {modal.message.state === "failed" ? (
            <button
              type="button"
              onClick={() => onMessageAction(modal.message, "retry")}
            >
              <RotateCcw size={16} /> Retry sending
            </button>
          ) : (
            <>
              {!modal.message.deletedAt && (
                <div className="emoji-reactions">
                  {REACTION_EMOJIS.map((value) => (
                    <button
                      type="button"
                      key={value}
                      onClick={() =>
                        onMessageAction(modal.message, "react", {
                          emoji: value,
                        })
                      }
                    >
                      {value}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="reaction-clear"
                    onClick={() =>
                      onMessageAction(modal.message, "react", { emoji: "" })
                    }
                  >
                    Clear
                  </button>
                </div>
              )}

              {!modal.message.deletedAt && (
                <>
                  <button
                    type="button"
                    onClick={() => onMessageAction(modal.message, "reply")}
                  >
                    <Reply size={16} /> Reply
                  </button>
                  {modal.message.text && (
                    <button
                      type="button"
                      onClick={() => onMessageAction(modal.message, "copy")}
                    >
                      <Copy size={16} /> Copy text
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onMessageAction(modal.message, "forward")}
                  >
                    <Forward size={16} /> Forward
                  </button>
                  <button
                    type="button"
                    onClick={() => onMessageAction(modal.message, "select")}
                  >
                    <SquareCheck size={16} /> Select message
                  </button>
                  {modal.message.sender?._id === user._id && (
                    <>
                      {modal.message.text && (
                        <button
                          type="button"
                          onClick={() =>
                            setModal({ type: "edit", message: modal.message })
                          }
                        >
                          <Pencil size={16} /> Edit message
                        </button>
                      )}
                      <button
                        type="button"
                        className="danger-text"
                        onClick={() =>
                          setModal({
                            type: "delete",
                            mode: "delete",
                            message: modal.message,
                          })
                        }
                      >
                        <Trash2 size={16} /> Delete for everyone
                      </button>
                    </>
                  )}
                </>
              )}
              <button
                type="button"
                onClick={() =>
                  setModal({
                    type: "delete",
                    mode: "hide",
                    message: modal.message,
                  })
                }
              >
                <Trash2 size={16} /> Delete for me
              </button>
              {!modal.message.deletedAt && (
                <button
                  type="button"
                  onClick={() =>
                    setModal({ type: "report", message: modal.message })
                  }
                >
                  <Flag size={16} /> Report message
                </button>
              )}
            </>
          )}
        </div>
      )}

      {modal.type === "forward" && (
        <div className="modal-person-list">
          {forwardTargets.length ? (
            forwardTargets.map((row) => (
              <button
                type="button"
                className="person-button"
                key={row._id}
                onClick={() =>
                  onForward(
                    row._id,
                    modal.messageIds?.length
                      ? modal.messageIds
                      : modal.message._id,
                  )
                }
              >
                <Avatar person={row.peer || row} size={38} />
                <strong>{nameOf(row)}</strong>
              </button>
            ))
          ) : (
            <p className="muted text-center py-3">
              No active conversations available to forward to.
            </p>
          )}
        </div>
      )}

      {modal.type === "report" && (
        <form onSubmit={onSubmitReport} className="modal-form">
          {modal.message && (
            <p className="muted">
              The selected message will be submitted as evidence for review.
            </p>
          )}
          <Field label="Reason">
            <select className="form-select" name="reason">
              {[
                "Spam",
                "Harassment",
                "Inappropriate content",
                "Impersonation",
                "Suspicious account",
                "Other",
              ].map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </Field>
          <Field label="Details">
            <textarea name="detail" className="form-control" rows={3} />
          </Field>
          <button type="submit" className="obsidian-pill-btn w-100">
            Submit report
          </button>
        </form>
      )}

      {modal.type === "profile" &&
        (() => {
          if (modal.kind === "group" && modal.conversation) {
            const grp = modal.conversation;
            return (
              <div className="profile-modal-wrap">
                <button
                  type="button"
                  className={`profile-modal-dp-btn ${grp.avatar ? "has-photo" : ""}`}
                  onClick={() => grp.avatar && onViewPhoto?.(grp)}
                  disabled={!grp.avatar}
                  title={grp.avatar ? "Tap to view photo" : "No group photo"}
                >
                  <Avatar person={grp} size={92} />
                </button>
                <div className="profile-modal-identity">
                  <strong>{grp.name || "Group"}</strong>
                  <small className="muted">
                    {typeof grp.memberCount === "number"
                      ? `${grp.memberCount} members`
                      : "Group conversation"}
                  </small>
                  {grp.description && (
                    <p className="profile-modal-bio">{grp.description}</p>
                  )}
                </div>
                <div className="profile-modal-actions">
                  {grp.avatar && (
                    <button
                      type="button"
                      className="btn btn-outline"
                      onClick={() => onViewPhoto?.(grp)}
                    >
                      <Eye size={15} /> View photo
                    </button>
                  )}
                  <Link
                    to={`/app/chats/${grp._id}`}
                    className="cream-pill-btn"
                    onClick={onClose}
                  >
                    <MessageCircle size={15} /> Open chat
                  </Link>
                </div>
              </div>
            );
          }

          const rawPerson = modal.person || {};
          const personId = String(rawPerson._id || "");
          const isSelf = personId === String(user._id);
          const memberEntry = (groupMembers || []).find(
            (m) => String(m.user?._id || "") === personId,
          );
          const connEntry = (connections || []).find(
            (c) => String(c.user?._id || "") === personId,
          );
          const displayPerson = {
            ...rawPerson,
            ...(memberEntry?.user || {}),
            ...(connEntry?.user || {}),
            ...(profileCard?.user || {}),
          };
          const rel =
            profileCard?.connection !== undefined
              ? profileCard.connection
              : memberEntry?.connection !== undefined
                ? memberEntry.connection
                : connEntry
                  ? {
                      _id: connEntry._id,
                      state: connEntry.state,
                      incoming: connEntry.incoming,
                    }
                  : null;
          const isAccepted = rel?.state === "accepted";
          const canMessage =
            !isSelf &&
            (profileCard?.canMessage !== undefined
              ? profileCard.canMessage
              : memberEntry?.canMessage !== undefined
                ? memberEntry.canMessage
                : isAccepted);
          const canRequest =
            !isSelf &&
            !rel &&
            (profileCard?.canRequest ?? memberEntry?.canRequest ?? true);
          const directConvo = (listings || []).find(
            (row) =>
              row.type === "direct" &&
              String(row.peer?._id || "") === personId,
          );
          const canCallPeer =
            !isSelf &&
            Boolean(directConvo) &&
            (profileCard?.canCall ?? isAccepted);
          const roleLabel =
            modal.role === "admin" || memberEntry?.role === "admin"
              ? "Group admin"
              : modal.role === "member" || memberEntry
                ? "Group member"
                : "";

          return (
            <div className="profile-modal-wrap">
              <button
                type="button"
                className={`profile-modal-dp-btn ${displayPerson.avatar ? "has-photo" : ""}`}
                onClick={() =>
                  displayPerson.avatar && onViewPhoto?.(displayPerson)
                }
                disabled={!displayPerson.avatar}
                title={
                  displayPerson.avatar
                    ? "Tap to view profile photo"
                    : "No profile photo"
                }
              >
                <Avatar person={displayPerson} size={92} />
              </button>

              <div className="profile-modal-identity">
                <strong>{displayPerson.name || "Member"}</strong>
                {displayPerson.username && (
                  <span className="info-handle-pill">
                    @{displayPerson.username}
                  </span>
                )}
                <small className="muted">
                  {isSelf
                    ? "You"
                    : displayPerson.online
                      ? "Online now"
                      : displayPerson.lastSeen
                        ? `Last seen ${dateText(displayPerson.lastSeen)}`
                        : roleLabel ||
                          (profileLoading ? "Loading profile…" : "")}
                </small>
                {roleLabel && (displayPerson.online || displayPerson.lastSeen) && (
                  <span className="member-admin-badge">{roleLabel}</span>
                )}
                {displayPerson.about && (
                  <p className="profile-modal-bio">{displayPerson.about}</p>
                )}
              </div>

              {!isSelf && (
                <>
                  <div className="profile-modal-actions">
                    {displayPerson.avatar && (
                      <button
                        type="button"
                        className="btn btn-outline"
                        onClick={() => onViewPhoto?.(displayPerson)}
                      >
                        <Eye size={15} /> View DP
                      </button>
                    )}

                    {canMessage && (
                      <button
                        type="button"
                        className="cream-pill-btn"
                        onClick={() => onStartDirect(displayPerson._id)}
                      >
                        <MessageCircle size={15} /> Message
                      </button>
                    )}

                    {!isAccepted &&
                      (rel?.state === "pending" ? (
                        rel.incoming ? (
                          <button
                            type="button"
                            className="cream-pill-btn"
                            disabled={actionPending}
                            onClick={() =>
                              onAcceptRequest?.(rel._id, displayPerson._id)
                                .then((data) => {
                                  if (data) setProfileCard(data);
                                })
                                .catch(() => {})
                            }
                          >
                            <UserCheck size={15} /> Accept request
                          </button>
                        ) : (
                          <span className="profile-pending-pill">
                            Request pending
                          </span>
                        )
                      ) : (
                        canRequest && (
                          <button
                            type="button"
                            className="btn btn-outline"
                            disabled={actionPending}
                            onClick={() =>
                              onSendRequest?.(displayPerson._id)
                                .then((data) => {
                                  if (data) setProfileCard(data);
                                })
                                .catch(() => {})
                            }
                          >
                            <UserPlus size={15} /> Send request
                          </button>
                        )
                      ))}

                    {canCallPeer && (
                      <>
                        <button
                          type="button"
                          className="btn btn-outline"
                          onClick={() => {
                            onClose();
                            onStartDirectCall?.(
                              directConvo._id,
                              "voice",
                              displayPerson,
                            );
                          }}
                          aria-label="Voice call"
                        >
                          <Phone size={15} /> Voice
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline"
                          onClick={() => {
                            onClose();
                            onStartDirectCall?.(
                              directConvo._id,
                              "video",
                              displayPerson,
                            );
                          }}
                          aria-label="Video call"
                        >
                          <Video size={15} /> Video
                        </button>
                      </>
                    )}
                  </div>

                  {!canMessage && !isAccepted && !profileLoading && (
                    <p className="profile-privacy-note">
                      Only accepted connections can message this member directly. Send a connection request to talk privately.
                    </p>
                  )}
                </>
              )}

              {isSelf && displayPerson.avatar && (
                <div className="profile-modal-actions">
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => onViewPhoto?.(displayPerson)}
                  >
                    <Eye size={15} /> View photo
                  </button>
                </div>
              )}
            </div>
          );
        })()}
    </Modal>
  );
}
