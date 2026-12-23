import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
  Download,
  Maximize,
  Minimize,
  Pause,
  Play,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { request, showError } from "../../store";
import { dateText } from "../common";
import { formatMediaDuration } from "./chatUtils";

const SPEEDS = [1, 1.5, 2];

export function VideoLightbox({ video, onClose }) {
  const containerRef = useRef(null);
  const videoRef = useRef(null);
  const hideTimerRef = useRef(null);

  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speedIndex, setSpeedIndex] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);

  const speed = SPEEDS[speedIndex];

  const scheduleHideControls = useCallback((isPlaying) => {
    clearTimeout(hideTimerRef.current);
    setControlsVisible(true);
    if (isPlaying) {
      hideTimerRef.current = setTimeout(() => {
        setControlsVisible(false);
      }, 2800);
    }
  }, []);

  const handleClose = useCallback(() => {
    if (videoRef.current) {
      videoRef.current.pause();
    }
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    }
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (!video) return;
    setPlaying(false);
    setMuted(false);
    setCurrent(0);
    setDuration(0);
    setSpeedIndex(0);
    setControlsVisible(true);

    const onKey = (event) => {
      if (event.key === "Escape") {
        handleClose();
      } else if (event.key === " ") {
        event.preventDefault();
        togglePlay();
      }
    };
    const onFsChange = () => {
      setFullscreen(Boolean(document.fullscreenElement));
    };

    document.addEventListener("keydown", onKey);
    document.addEventListener("fullscreenchange", onFsChange);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      clearTimeout(hideTimerRef.current);
      if (videoRef.current) {
        videoRef.current.pause();
      }
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("fullscreenchange", onFsChange);
      document.body.style.overflow = prevOverflow;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [video, handleClose]);

  function togglePlay() {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) {
      el.play().catch(() => {});
    } else {
      el.pause();
    }
  }

  function toggleMute() {
    const el = videoRef.current;
    if (!el) return;
    const next = !el.muted;
    el.muted = next;
    setMuted(next);
    scheduleHideControls(playing);
  }

  function cycleSpeed() {
    const el = videoRef.current;
    const nextIndex = (speedIndex + 1) % SPEEDS.length;
    setSpeedIndex(nextIndex);
    if (el) el.playbackRate = SPEEDS[nextIndex];
    scheduleHideControls(playing);
  }

  function handleScrub(event) {
    const el = videoRef.current;
    if (!el || !duration) return;
    const nextTime = Number(event.target.value);
    el.currentTime = nextTime;
    setCurrent(nextTime);
    scheduleHideControls(playing);
  }

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen?.();
      } else if (containerRef.current?.requestFullscreen) {
        await containerRef.current.requestFullscreen();
      } else if (videoRef.current?.webkitEnterFullscreen) {
        videoRef.current.webkitEnterFullscreen();
      }
    } catch {
      // Ignore fullscreen API rejections on restricted devices
    }
    scheduleHideControls(playing);
  }

  async function download() {
    if (!video) return;
    try {
      if (video.mediaId) {
        const data = await request(
          "get",
          `/media/${video.mediaId}?download=true`,
        );
        window.open(data.url, "_blank", "noopener");
      } else if (video.url) {
        window.open(video.url, "_blank", "noopener");
      }
    } catch (err) {
      showError(err);
    }
  }

  const progressPct = duration > 0 ? Math.min(100, (current / duration) * 100) : 0;

  return createPortal(
    <AnimatePresence>
      {video && (
        <motion.div
          className="video-lightbox-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={video.filename || "Video viewer"}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={(event) => {
            if (event.target === event.currentTarget) handleClose();
          }}
        >
          <div className="lightbox-top-bar">
            <div className="lightbox-meta">
              <strong>{video.sender || video.filename || "Video"}</strong>
              {video.createdAt && <small>{dateText(video.createdAt)}</small>}
            </div>
            <div className="lightbox-actions">
              <button
                type="button"
                className="lightbox-pill-btn"
                aria-label="Download video"
                title="Download"
                onClick={download}
              >
                <Download size={18} />
              </button>
              <button
                type="button"
                className="lightbox-pill-btn"
                aria-label="Close video viewer"
                title="Close"
                onClick={handleClose}
              >
                <X size={20} />
              </button>
            </div>
          </div>

          <motion.div
            className="video-lightbox-stage"
            initial={{ opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
            transition={{ type: "spring", stiffness: 360, damping: 32 }}
            onClick={(event) => {
              if (event.target === event.currentTarget) handleClose();
            }}
          >
            <div
              ref={containerRef}
              className="video-lightbox-player"
              onMouseMove={() => scheduleHideControls(playing)}
              onClick={(event) => event.stopPropagation()}
            >
              <div className="video-lightbox-frame">
                <video
                  ref={videoRef}
                  src={video.url}
                  playsInline
                  autoPlay
                  className="video-lightbox-el"
                  onClick={togglePlay}
                  onLoadedMetadata={(event) => {
                    const d = event.currentTarget.duration;
                    if (Number.isFinite(d) && d > 0) setDuration(d);
                    event.currentTarget.playbackRate = speed;
                  }}
                  onDurationChange={(event) => {
                    const d = event.currentTarget.duration;
                    if (Number.isFinite(d) && d > 0) setDuration(d);
                  }}
                  onTimeUpdate={(event) =>
                    setCurrent(event.currentTarget.currentTime)
                  }
                  onPlay={() => {
                    setPlaying(true);
                    scheduleHideControls(true);
                  }}
                  onPause={() => {
                    setPlaying(false);
                    scheduleHideControls(false);
                  }}
                  onEnded={() => {
                    setPlaying(false);
                    setControlsVisible(true);
                  }}
                />

                <div className="video-lightbox-play-layer">
                  <AnimatePresence>
                    {!playing && (
                      <motion.button
                        key="center-play"
                        type="button"
                        className="video-lightbox-center-play"
                        aria-label="Play video"
                        initial={{ opacity: 0, scale: 0.86 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.86 }}
                        transition={{ duration: 0.16 }}
                        onClick={togglePlay}
                      >
                        <Play size={26} fill="currentColor" strokeWidth={0} />
                      </motion.button>
                    )}
                  </AnimatePresence>
                </div>
              </div>

              <div
                className={`video-lightbox-controls ${controlsVisible || !playing ? "is-visible" : ""}`}
              >
                <div className="video-scrub-wrap">
                  <input
                    type="range"
                    min={0}
                    max={duration || 1}
                    step={0.05}
                    value={Math.min(current, duration || 1)}
                    onChange={handleScrub}
                    aria-label="Seek video"
                    className="video-scrub-input"
                    style={{
                      background: `linear-gradient(to right, #c6b0f8 0%, #fff3d1 ${progressPct}%, rgba(255,255,255,0.22) ${progressPct}%)`,
                    }}
                  />
                </div>

                <div className="video-controls-row">
                  <div className="video-controls-left">
                    <button
                      type="button"
                      className="video-ctrl-btn"
                      aria-label={playing ? "Pause" : "Play"}
                      onClick={togglePlay}
                    >
                      {playing ? (
                        <Pause size={17} fill="currentColor" strokeWidth={0} />
                      ) : (
                        <Play
                          size={17}
                          fill="currentColor"
                          strokeWidth={0}
                          style={{ marginLeft: 2 }}
                        />
                      )}
                    </button>

                    <button
                      type="button"
                      className="video-ctrl-btn"
                      aria-label={muted ? "Unmute" : "Mute"}
                      onClick={toggleMute}
                    >
                      {muted ? <VolumeX size={17} /> : <Volume2 size={17} />}
                    </button>

                    <span className="video-time-readout">
                      {formatMediaDuration(current)} /{" "}
                      {formatMediaDuration(duration)}
                    </span>
                  </div>

                  <div className="video-controls-right">
                    <button
                      type="button"
                      className="video-speed-pill"
                      aria-label={`Playback speed ${speed}x`}
                      onClick={cycleSpeed}
                    >
                      {speed}×
                    </button>
                    <button
                      type="button"
                      className="video-ctrl-btn"
                      aria-label={
                        fullscreen ? "Exit fullscreen" : "Enter fullscreen"
                      }
                      onClick={toggleFullscreen}
                    >
                      {fullscreen ? (
                        <Minimize size={17} />
                      ) : (
                        <Maximize size={17} />
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
