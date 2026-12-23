import React from "react";
import { Link } from "react-router-dom";
import {
  Check,
  CheckCheck,
  Copy,
  Flag,
  Forward,
  Paperclip,
  Pencil,
  Reply,
  RotateCcw,
  SquareCheck,
  Trash2,
  Users,
} from "lucide-react";
import { Avatar, Field, Modal, dateText } from "../common";
import { REACTION_EMOJIS, nameOf, timeOf } from "./chatUtils";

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
  onMessageAction,
  onForward,
  onSubmitReport,
}) {
  if (!modal) return null;

  const titles = {
    message: "Message actions",
    info: "Message info",
    edit: "Edit message",
    delete: "Delete message?",
    group: "Create a group",
    new: "New conversation",
    forward: "Forward message",
    report: "Report",
    groupEdit: "Group information",
    addMember: "Add members",
  };

  const acceptedConnections = connections.filter(
    (row) => row.state === "accepted" && row.user,
  );
  // Filter already-joined members out of addMember modal
  const memberIds = new Set(groupMembers.map((row) => row.user?._id));
  const addableConnections = acceptedConnections.filter(
    (row) => !memberIds.has(row.user._id),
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
          <h4 className="mt-2 mb-1">Add connections</h4>
          <div className="modal-check-list">
            {acceptedConnections.map((row) => (
              <label className="setting-row compact-row" key={row._id}>
                <span>{row.user.name}</span>
                <input name="members" type="checkbox" value={row.user._id} />
              </label>
            ))}
            {!acceptedConnections.length && (
              <p className="muted">Connect with friends to add them.</p>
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
        <div className="modal-person-list">
          {addableConnections.length ? (
            addableConnections.map((row) => (
              <button
                type="button"
                className="person-button"
                key={row._id}
                onClick={() => onAddMember(row.user._id)}
              >
                <Avatar person={row.user} size={40} />
                <div>
                  <strong>{row.user.name}</strong>
                  <small>@{row.user.username}</small>
                </div>
              </button>
            ))
          ) : (
            <p className="muted text-center py-3">
              All of your connections are already in this group.
            </p>
          )}
        </div>
      )}

      {modal.type === "info" && modal.message && (() => {
        const msg = modal.message;
        const isOwn = msg.sender?._id === user._id;
        const receipts = msg.receipts || [];
        const readReceipts = receipts.filter((r) => r.readAt);
        const deliveredReceipts = receipts.filter((r) => r.deliveredAt);
        const resolveRecipient = (recipientId) => {
          if (conversation?.peer?._id === recipientId) return conversation.peer;
          const member = groupMembers.find((m) => m.user?._id === recipientId);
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

      {modal.type === "delete" && (
        <div>
          <p>
            {modal.mode === "delete"
              ? "Remove this message from the conversation for all participants?"
              : "Remove this message from your view of this conversation?"}
          </p>
          <div className="d-flex flex-wrap justify-content-end gap-2">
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
              type="button"
              className="btn btn-danger rounded-pill px-4"
              disabled={actionPending}
              onClick={() => onMessageAction(modal.message, modal.mode)}
            >
              {actionPending
                ? "Deleting…"
                : modal.mode === "delete"
                  ? "Delete for everyone"
                  : "Delete for me"}
            </button>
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
    </Modal>
  );
}
