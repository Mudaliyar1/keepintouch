import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
  Download,
  ExternalLink,
  FileText,
  LoaderCircle,
  X,
} from "lucide-react";
import { request, showError } from "../../store";
import { dateText } from "../common";
import { formatFileSize } from "./chatUtils";

function detectMobilePdfUnsupported() {
  if (typeof window === "undefined") return false;
  const ua = navigator.userAgent || "";
  const isMobileUA = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  const isNarrow = window.innerWidth <= 768;
  return isMobileUA || isNarrow;
}

export function DocumentLightbox({ doc, onClose }) {
  const [blobUrl, setBlobUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [isMobileView, setIsMobileView] = useState(false);

  useEffect(() => {
    if (!doc) return;
    const onKey = (event) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [doc, onClose]);

  useEffect(() => {
    if (!doc) {
      setBlobUrl("");
      setLoading(false);
      setFailed(false);
      return;
    }

    const mobile = detectMobilePdfUnsupported();
    setIsMobileView(mobile);
    setBlobUrl("");
    setFailed(false);

    if (mobile) {
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    let createdUrl = "";
    let alive = true;

    async function loadPdfBlob() {
      setLoading(true);
      try {
        let targetUrl = doc.url;
        if (!targetUrl && doc.mediaId) {
          const data = await request("get", `/media/${doc.mediaId}`);
          targetUrl = data.url;
        }
        if (!targetUrl) throw new Error("Missing PDF URL");

        const res = await fetch(targetUrl, { signal: controller.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const rawBlob = await res.blob();
        if (!alive) return;

        const pdfBlob = new Blob([rawBlob], { type: "application/pdf" });
        createdUrl = URL.createObjectURL(pdfBlob);
        setBlobUrl(createdUrl);
      } catch (err) {
        if (!controller.signal.aborted && alive) {
          setFailed(true);
        }
      } finally {
        if (alive) setLoading(false);
      }
    }

    loadPdfBlob();

    return () => {
      alive = false;
      controller.abort();
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [doc]);

  async function download() {
    if (!doc) return;
    try {
      if (doc.mediaId) {
        const data = await request(
          "get",
          `/media/${doc.mediaId}?download=true`,
        );
        window.open(data.url, "_blank", "noopener,noreferrer");
      } else if (doc.url) {
        window.open(doc.url, "_blank", "noopener,noreferrer");
      }
    } catch (err) {
      showError(err);
    }
  }

  async function openExternal() {
    if (!doc) return;
    try {
      if (doc.mediaId) {
        const data = await request("get", `/media/${doc.mediaId}`);
        window.open(data.url, "_blank", "noopener,noreferrer");
      } else if (doc.url) {
        window.open(doc.url, "_blank", "noopener,noreferrer");
      }
    } catch (err) {
      showError(err);
    }
  }

  const sizeText = doc ? formatFileSize(doc.bytes) : "";
  const docMeta = ["PDF document", sizeText].filter(Boolean).join(" · ");
  const headerSubtitle = doc
    ? [doc.sender, doc.createdAt ? dateText(doc.createdAt) : ""]
        .filter(Boolean)
        .join(" · ")
    : "";

  const showFallbackCard = isMobileView || failed;

  return createPortal(
    <AnimatePresence>
      {doc && (
        <motion.div
          className="doc-lightbox-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={doc.filename || "PDF preview"}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={(event) => {
            if (event.target === event.currentTarget) onClose();
          }}
        >
          <div className="lightbox-top-bar doc-lightbox-top">
            <div className="doc-lightbox-title-wrap">
              <span className="doc-lightbox-icon" aria-hidden="true">
                <FileText size={18} />
              </span>
              <div className="lightbox-meta doc-lightbox-meta">
                <strong>{doc.filename || "Document.pdf"}</strong>
                {headerSubtitle && <small>{headerSubtitle}</small>}
              </div>
            </div>

            <div className="lightbox-actions">
              <button
                type="button"
                className="lightbox-pill-btn"
                aria-label="Open in new tab"
                title="Open in new tab"
                onClick={openExternal}
              >
                <ExternalLink size={17} />
              </button>
              <button
                type="button"
                className="lightbox-pill-btn"
                aria-label="Download PDF"
                title="Download"
                onClick={download}
              >
                <Download size={18} />
              </button>
              <button
                type="button"
                className="lightbox-pill-btn"
                aria-label="Close document preview"
                title="Close"
                onClick={onClose}
              >
                <X size={20} />
              </button>
            </div>
          </div>

          <motion.div
            className="doc-lightbox-stage"
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ type: "spring", stiffness: 360, damping: 32 }}
            onClick={(event) => {
              if (event.target === event.currentTarget) onClose();
            }}
          >
            {loading ? (
              <div className="doc-lightbox-loading" role="status">
                <LoaderCircle size={28} className="spin" />
                <span>Loading PDF preview…</span>
              </div>
            ) : !showFallbackCard && blobUrl ? (
              <>
                <object
                  data={blobUrl}
                  type="application/pdf"
                  className="doc-lightbox-iframe"
                  aria-label={doc.filename || "PDF preview"}
                >
                  <iframe
                    src={blobUrl}
                    title={doc.filename || "PDF preview"}
                    className="doc-lightbox-iframe"
                  />
                </object>

                <div className="doc-mobile-fallback">
                  <button
                    type="button"
                    className="doc-fallback-btn is-primary"
                    onClick={openExternal}
                  >
                    <ExternalLink size={15} />
                    <span>Open PDF externally</span>
                  </button>
                  <button
                    type="button"
                    className="doc-fallback-btn"
                    onClick={download}
                  >
                    <Download size={15} />
                    <span>Download PDF</span>
                  </button>
                </div>
              </>
            ) : (
              <div className="doc-preview-card">
                <span className="doc-preview-card-badge" aria-hidden="true">
                  <FileText size={26} />
                </span>
                <h3>{doc.filename || "Document.pdf"}</h3>
                <span className="doc-preview-card-meta">{docMeta}</span>
                <p>Tap below to view or save this PDF.</p>
                <div className="doc-preview-card-actions">
                  <button
                    type="button"
                    className="doc-fallback-btn is-primary"
                    onClick={openExternal}
                  >
                    <ExternalLink size={15} />
                    <span>Open PDF</span>
                  </button>
                  <button
                    type="button"
                    className="doc-fallback-btn"
                    onClick={download}
                  >
                    <Download size={15} />
                    <span>Download</span>
                  </button>
                </div>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
