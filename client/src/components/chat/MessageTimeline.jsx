import React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronDown, MessageCircle } from "lucide-react";
import { Empty } from "../common";
import { CallRow, MessageBubble } from "./MessageBubble";
import { datePillLabel } from "./chatUtils";

function senderKey(item) {
  if (!item) return "";
  if (item.kind === "call") return `call:${item.caller}`;
  return `msg:${item.sender?._id || item.sender || ""}`;
}

export function MessageTimeline({
  timeline,
  messages,
  user,
  conversation,
  listRef,
  innerRef,
  onScroll,
  more,
  cursor,
  loading,
  historyError,
  onLoadOlder,
  onRetryHistory,
  onAction,
  onReply,
  onQuickReact,
  onJumpToMessage,
  highlightedId,
  onOpenImage,
  onOpenVideo,
  onOpenDocument,
  selected,
  onSelect,
  onRedial,
  showScrollBottom,
  unreadIncoming,
  onScrollBottom,
  searchQuery,
  isGroup,
  typingUser,
  onOpenProfile,
}) {
  return (
    <div className="chat-thread">
      <div className="chat-messages" ref={listRef} onScroll={onScroll}>
        <div className="chat-messages-inner" ref={innerRef}>
          {more && cursor && (
            <button
              type="button"
              className="lavender-pill-btn load-older"
              disabled={loading}
              onClick={onLoadOlder}
            >
              {loading ? "Loading earlier…" : "Load earlier messages"}
            </button>
          )}

          {loading && !timeline.length && (
            <div className="skeleton-timeline" aria-label="Loading messages">
              <div className="skeleton-pill" />
              <div className="skeleton-bubble left w-60" />
              <div className="skeleton-bubble left w-45" />
              <div className="skeleton-bubble right w-50" />
              <div className="skeleton-bubble left w-40" />
              <div className="skeleton-bubble right w-60" />
            </div>
          )}

          {historyError && (
            <div className="chat-history-error">
              {historyError}{" "}
              <button
                type="button"
                className="text-link"
                onClick={onRetryHistory}
              >
                Retry
              </button>
            </div>
          )}

          {!timeline.length && !loading && !historyError && (
            <Empty
              title={searchQuery ? "No matching messages" : "Say hello"}
              Icon={MessageCircle}
            >
              {searchQuery
                ? `No messages matched “${searchQuery}”.`
                : "Send your first message to get the conversation rolling."}
            </Empty>
          )}

          {timeline.map((row, index) => {
            const prev = timeline[index - 1];
            const next = timeline[index + 1];
            const newDay =
              index === 0 ||
              new Date(row.createdAt).toDateString() !==
                new Date(prev.createdAt).toDateString();
            const sameAsPrev =
              !newDay &&
              !row.system &&
              !prev?.system &&
              row.kind === "message" &&
              prev?.kind === "message" &&
              senderKey(prev) === senderKey(row) &&
              new Date(row.createdAt) - new Date(prev.createdAt) < 5 * 60_000;
            const sameAsNext =
              next &&
              !row.system &&
              !next.system &&
              new Date(next.createdAt).toDateString() ===
                new Date(row.createdAt).toDateString() &&
              row.kind === "message" &&
              next.kind === "message" &&
              senderKey(next) === senderKey(row) &&
              new Date(next.createdAt) - new Date(row.createdAt) < 5 * 60_000;

            return (
              <React.Fragment key={row.clientId || row._id}>
                {newDay && (
                  <div className="date-separator">
                    <span className="date-pill">
                      {datePillLabel(row.createdAt)}
                    </span>
                  </div>
                )}
                {row.kind === "call" ? (
                  <CallRow
                    call={row}
                    userId={user._id}
                    redial={() =>
                      onRedial(
                        row.type,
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
                  />
                ) : row.system ? (
                  <div className="system-message-row" role="status">
                    <span className="system-message-pill">{row.text}</span>
                  </div>
                ) : (
                  <MessageBubble
                    message={row}
                    own={row.sender?._id === user._id}
                    currentUserId={user._id}
                    reply={messages.find((item) => item._id === row.replyTo)}
                    onAction={onAction}
                    onReply={onReply}
                    onQuickReact={onQuickReact}
                    onJumpToMessage={onJumpToMessage}
                    isHighlighted={highlightedId === row._id}
                    onOpenImage={onOpenImage}
                    onOpenVideo={onOpenVideo}
                    onOpenDocument={onOpenDocument}
                    selected={selected.includes(row._id)}
                    selectionActive={selected.length > 0}
                    showQuickReact={
                      selected.length === 1 && selected[0] === row._id
                    }
                    onSelect={onSelect}
                    showAuthor={isGroup && !sameAsPrev}
                    showMeta={!sameAsNext}
                    isGrouped={sameAsPrev}
                    searchQuery={searchQuery}
                    isGroup={isGroup}
                    expectedRecipients={
                      isGroup
                        ? typeof conversation?.memberCount === "number"
                          ? Math.max(0, conversation.memberCount - 1)
                          : undefined
                        : 1
                    }
                    onOpenProfile={onOpenProfile}
                  />
                )}
              </React.Fragment>
            );
          })}

          <AnimatePresence>
            {typingUser && (
              <motion.div
                key={`typing-${typingUser.user || "peer"}`}
                className="message-row typing-row"
                role="status"
                aria-label={`${typingUser.name || "Contact"} is typing`}
                initial={{ opacity: 0, y: 10, scale: 0.94 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 6, scale: 0.94 }}
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              >
                {isGroup && typingUser.name && (
                  <span className="message-author">
                    {typingUser.name.split(" ")[0]} is typing
                  </span>
                )}
                <div className="kit-typing-bubble">
                  <span className="kit-typing-dot" />
                  <span className="kit-typing-dot" />
                  <span className="kit-typing-dot" />
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      <AnimatePresence>
        {showScrollBottom && (
          <motion.button
            type="button"
            className="scroll-bottom-btn"
            aria-label="Scroll to latest messages"
            title="Scroll to bottom"
            initial={{ opacity: 0, y: 12, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.9 }}
            whileTap={{ scale: 0.94 }}
            onClick={onScrollBottom}
          >
            <ChevronDown size={19} />
            {unreadIncoming > 0 && (
              <span className="scroll-bottom-badge">{unreadIncoming}</span>
            )}
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}
