import React, { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Paperclip, Reply, Send, Smile, X } from "lucide-react";
import { VoiceRecorder } from "../VoiceRecorder";
import { LocalAttachmentPreview } from "./MessageBubble";
import { QUICK_EMOJIS, formatMessagePreview } from "./chatUtils";

export function ChatComposer({
  text,
  textareaRef,
  currentUserId,
  onType,
  onSubmit,
  reply,
  onClearReply,
  file,
  fileRef,
  onFileChange,
  onClearFile,
  uploading,
  progress,
  onCancelUpload,
  emoji,
  onToggleEmoji,
  onPickEmoji,
  onUploadVoice,
  directDisconnected,
  peerRelation,
  conversationName,
  onAcceptRequest,
  onReconnect,
}) {
  const [voiceActive, setVoiceActive] = useState(false);

  if (directDisconnected) {
    return (
      <div className="composer-shell">
        <div className="composer disconnected-banner">
          <span>
            {peerRelation?.state === "pending"
              ? peerRelation.incoming
                ? `${conversationName} sent a connection request.`
                : `Connection request sent to ${conversationName}.`
              : `You aren’t connected with ${conversationName}. Reconnect to message and call.`}
          </span>
          {peerRelation?.state === "pending" && peerRelation.incoming ? (
            <button
              type="button"
              className="cream-pill-btn"
              onClick={onAcceptRequest}
            >
              Accept request
            </button>
          ) : peerRelation?.state !== "pending" ? (
            <button
              type="button"
              className="cream-pill-btn"
              onClick={onReconnect}
            >
              Reconnect
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className="composer-shell">
      <form
        className="composer"
        onSubmit={(event) => {
          if (voiceActive) {
            event.preventDefault();
            return;
          }
          onSubmit(event);
        }}
      >
        {/* Single unified docked container wrapping reply/attachment preview + input row */}
        <div className="composer-dock">
          <AnimatePresence initial={false}>
            {reply && (
              <motion.div
                key="reply-strip"
                className="composer-reply-collapse"
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              >
                <div className="composer-reply-row">
                  <Reply
                    size={14}
                    className="composer-reply-icon"
                    aria-hidden="true"
                  />
                  <div className="composer-reply-copy">
                    <span className="composer-reply-label">
                      Replying to{" "}
                      <strong>
                        {currentUserId &&
                        String(
                          reply.sender?._id || reply.sender?.id || reply.sender,
                        ) === String(currentUserId)
                          ? "yourself"
                          : reply.sender?.name || "message"}
                      </strong>
                    </span>
                    <span className="composer-reply-text">
                      {formatMessagePreview(reply).text || "Attachment"}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="composer-reply-close"
                    onClick={onClearReply}
                    aria-label="Cancel reply"
                  >
                    <X size={14} />
                  </button>
                </div>
              </motion.div>
            )}
            {file && (
              <motion.div
                key="file-strip"
                className="composer-reply-collapse"
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              >
                <div className="composer-file-row">
                  <LocalAttachmentPreview file={file} />
                  <span>{file.name}</span>
                  {uploading ? (
                    <>
                      <progress value={progress} max="100" />
                      <button
                        type="button"
                        onClick={onCancelUpload}
                        className="composer-reply-close"
                        aria-label="Cancel upload"
                      >
                        <X size={14} />
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="composer-reply-close"
                      onClick={onClearFile}
                      aria-label="Remove attachment"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <div className={`composer-pill ${voiceActive ? "is-voice-active" : ""}`}>
            <input ref={fileRef} type="file" hidden onChange={onFileChange} />
            <VoiceRecorder
              disabled={uploading}
              send={onUploadVoice}
              lavender
              onActiveChange={setVoiceActive}
            />
            {!voiceActive && (
              <>
                <textarea
                  ref={textareaRef}
                  value={text}
                  onChange={(event) => onType(event.target.value)}
                  placeholder="Message…"
                  rows={1}
                  aria-label="Message"
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey) {
                      event.preventDefault();
                      onSubmit(event);
                    }
                  }}
                />
                <div className="composer-tools">
                  <div className="emoji-wrap">
                    <button
                      type="button"
                      className="icon-button composer-tool-btn"
                      onClick={onToggleEmoji}
                      aria-label="Emoji selector"
                    >
                      <Smile size={19} />
                    </button>
                    <AnimatePresence>
                      {emoji && (
                        <motion.div
                          className="emoji-popover"
                          initial={{ opacity: 0, scale: 0.94, y: 6 }}
                          animate={{ opacity: 1, scale: 1, y: 0 }}
                          exit={{ opacity: 0, scale: 0.94, y: 6 }}
                          transition={{ duration: 0.14 }}
                        >
                          {QUICK_EMOJIS.map((value) => (
                            <button
                              type="button"
                              key={value}
                              onClick={() => onPickEmoji(value)}
                            >
                              {value}
                            </button>
                          ))}
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                  <button
                    type="button"
                    className="icon-button composer-tool-btn"
                    onClick={() => fileRef.current?.click()}
                    aria-label="Attach file"
                  >
                    <Paperclip size={19} />
                  </button>
                </div>
                <motion.button
                  type="submit"
                  onPointerDown={(event) => event.preventDefault()}
                  onMouseDown={(event) => event.preventDefault()}
                  whileTap={{ scale: 0.93 }}
                  className="send-button"
                  disabled={uploading || (!text.trim() && !file)}
                  aria-label="Send message"
                >
                  <Send size={18} />
                </motion.button>
              </>
            )}
          </div>
        </div>
      </form>
    </div>
  );
}
