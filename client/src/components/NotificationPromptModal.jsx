import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { BellRing } from "lucide-react";
import {
  refreshNativeNotificationStatus,
  syncPushSubscription,
} from "../services/push";
import { isNativeAndroidApp, showError, store, toast } from "../store";

const DISMISS_KEY = "kit_notif_prompt_dismissed";

async function shouldPromptNotifications() {
  if (typeof window === "undefined") return false;
  try {
    if (localStorage.getItem(DISMISS_KEY) === "true") return false;
  } catch {
    return false;
  }
  if (isNativeAndroidApp()) {
    const status = await refreshNativeNotificationStatus();
    if (status?.granted) return false;
    return status?.state !== "denied";
  }
  if (!("Notification" in window)) return false;
  return Notification.permission === "default";
}

export function NotificationPromptModal() {
  const [open, setOpen] = useState(false);
  const [enabling, setEnabling] = useState(false);

  useEffect(() => {
    let active = true;
    let timer = null;
    const evaluate = async () => {
      const ok = await shouldPromptNotifications();
      if (active) setOpen(ok);
    };
    timer = setTimeout(evaluate, isNativeAndroidApp() ? 1800 : 1200);
    const onNativeUpdate = () => {
      evaluate();
    };
    window.addEventListener("kit-native-permissions-updated", onNativeUpdate);
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
      window.removeEventListener(
        "kit-native-permissions-updated",
        onNativeUpdate,
      );
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (event) => {
      if (event.key === "Escape") dismiss();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  function dismiss() {
    try {
      localStorage.setItem(DISMISS_KEY, "true");
    } catch {
      // Ignore storage errors
    }
    setOpen(false);
  }

  async function enableNotifications() {
    if (enabling) return;
    setEnabling(true);
    try {
      if (typeof syncPushSubscription === "function") {
        const result = await syncPushSubscription(true);
        store.dispatch(
          toast(
            result?.mode === "push"
              ? "Notifications turned on for messages and calls"
              : "Notifications turned on",
          ),
        );
      } else if ("Notification" in window) {
        const perm = await Notification.requestPermission();
        if (perm === "granted") {
          store.dispatch(toast("Notifications turned on"));
        }
      }
      setOpen(false);
    } catch (err) {
      if (
        typeof Notification !== "undefined" &&
        Notification.permission === "denied"
      ) {
        setOpen(false);
      } else {
        showError(err);
        setOpen(false);
      }
    } finally {
      setEnabling(false);
    }
  }

  if (typeof document === "undefined") return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="notif-prompt-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="kit-notif-prompt-title"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={(event) => {
            if (event.target === event.currentTarget) dismiss();
          }}
        >
          <motion.div
            className="notif-prompt-card"
            initial={{ opacity: 0, scale: 0.92, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 10 }}
            transition={{ type: "spring", stiffness: 400, damping: 30 }}
          >
            <span className="notif-prompt-badge" aria-hidden="true">
              <BellRing size={26} />
            </span>

            <h2 id="kit-notif-prompt-title">Stay in the loop</h2>
            <p>
              Turn on notifications so you never miss messages, voice notes, or
              incoming calls on Kit.
            </p>

            <div className="notif-prompt-actions">
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                className="notif-prompt-primary"
                disabled={enabling}
                onClick={enableNotifications}
              >
                {enabling ? "Enabling…" : "Turn on notifications"}
              </motion.button>
              <button
                type="button"
                className="notif-prompt-secondary"
                disabled={enabling}
                onClick={dismiss}
              >
                Not now
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
