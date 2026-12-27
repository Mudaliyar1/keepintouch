import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Mic, Pause, Play, Send, Square, Trash2 } from "lucide-react";
import { motion } from "framer-motion";
import { showError } from "../store";

const BAR_COUNT = 22;

function formatTime(totalSeconds) {
  const safe = Number.isFinite(totalSeconds) && totalSeconds > 0 ? totalSeconds : 0;
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function resampleBars(samples, count = BAR_COUNT) {
  if (!samples || samples.length === 0) {
    return Array.from({ length: count }, (_, i) => {
      const wave = 0.36 + 0.38 * Math.abs(Math.sin(i * 0.62 + 0.4));
      return Math.min(0.95, Math.max(0.2, wave));
    });
  }
  const out = [];
  for (let i = 0; i < count; i += 1) {
    const start = Math.floor((i * samples.length) / count);
    const end = Math.max(start + 1, Math.floor(((i + 1) * samples.length) / count));
    let sum = 0;
    for (let j = start; j < end; j += 1) sum += samples[j] || 0;
    out.push(Math.min(1, Math.max(0.18, sum / (end - start))));
  }
  return out;
}

export function VoiceRecorder({
  send,
  disabled,
  lavender = false,
  onActiveChange,
}) {
  const recorder = useRef(null);
  const stream = useRef(null);
  const chunks = useRef([]);
  const cancelled = useRef(false);
  const sendOnStop = useRef(false);
  const audioCtxRef = useRef(null);
  const analyserRef = useRef(null);
  const rafRef = useRef(null);
  const barRefs = useRef([]);
  const recordedSamplesRef = useRef([]);
  const lastSampleAtRef = useRef(0);
  const startedAtRef = useRef(0);
  const previewAudioRef = useRef(null);
  const mountedRef = useRef(true);

  const [file, setFile] = useState(null);
  const [url, setUrl] = useState("");
  const [recording, setRecording] = useState(false);
  const [sending, setSending] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [previewCurrent, setPreviewCurrent] = useState(0);
  const [previewDuration, setPreviewDuration] = useState(0);
  const [waveBars, setWaveBars] = useState(() => resampleBars([], BAR_COUNT));

  const isActive = recording || Boolean(file) || sending;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    onActiveChange?.(isActive);
  }, [isActive, onActiveChange]);

  useEffect(() => () => onActiveChange?.(false), [onActiveChange]);

  const stopMeter = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    analyserRef.current = null;
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
  }, []);

  const stopTracks = useCallback(() => {
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
  }, []);

  useEffect(() => {
    if (!recording) return;
    const id = setInterval(() => setElapsed((value) => value + 1), 1000);
    return () => clearInterval(id);
  }, [recording]);

  useEffect(
    () => () => {
      stopMeter();
      stopTracks();
    },
    [stopMeter, stopTracks],
  );

  useEffect(() => {
    if (!file) {
      setUrl("");
      setPreviewPlaying(false);
      setPreviewCurrent(0);
      setPreviewDuration(0);
      return;
    }
    const value = URL.createObjectURL(file);
    setUrl(value);
    return () => URL.revokeObjectURL(value);
  }, [file]);

  const startMeter = useCallback((mediaStream) => {
    recordedSamplesRef.current = [];
    lastSampleAtRef.current = 0;

    let freqData = null;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        const source = ctx.createMediaStreamSource(mediaStream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 64;
        analyser.smoothingTimeConstant = 0.72;
        source.connect(analyser);
        audioCtxRef.current = ctx;
        analyserRef.current = analyser;
        freqData = new Uint8Array(analyser.frequencyBinCount);
      }
    } catch {
      analyserRef.current = null;
    }

    const tick = (now) => {
      const analyser = analyserRef.current;
      let energy = 0;

      if (analyser && freqData) {
        analyser.getByteFrequencyData(freqData);
        let total = 0;
        for (let i = 0; i < freqData.length; i += 1) total += freqData[i];
        energy = total / (freqData.length * 255);
      }

      for (let i = 0; i < BAR_COUNT; i += 1) {
        const el = barRefs.current[i];
        if (!el) continue;
        let level;
        if (analyser && freqData && energy > 0.015) {
          const bin = Math.min(
            freqData.length - 1,
            Math.floor((i * Math.min(freqData.length, 20)) / BAR_COUNT),
          );
          const raw = freqData[bin] / 255;
          const shimmer = 0.08 * Math.sin(now * 0.008 + i * 0.9);
          level = Math.min(1, Math.max(0.18, raw * 1.15 + shimmer));
        } else {
          // Gentle fallback animation when mic is quiet or AudioContext unavailable
          level =
            0.22 +
            0.42 *
              Math.abs(Math.sin(now * 0.0055 + i * 0.45)) *
              (0.65 + 0.35 * Math.cos(now * 0.002 + i * 0.2));
        }
        el.style.transform = `scaleY(${level.toFixed(3)})`;
      }

      if (now - lastSampleAtRef.current > 85) {
        lastSampleAtRef.current = now;
        const sample =
          energy > 0.015
            ? Math.min(1, Math.max(0.2, energy * 2.1))
            : 0.26 + 0.28 * Math.abs(Math.sin(now * 0.004));
        if (recordedSamplesRef.current.length < 400) {
          recordedSamplesRef.current.push(sample);
        }
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
  }, []);

  const uploadFile = useCallback(
    (voiceFile, durationSec = elapsed) => {
      if (!voiceFile) return;
      const normalizedMime = voiceFile.type?.startsWith("audio/")
        ? voiceFile.type
        : voiceFile.name.endsWith(".m4a")
          ? "audio/mp4"
          : voiceFile.name.endsWith(".ogg")
            ? "audio/ogg"
            : "audio/webm";
      const safeFile =
        voiceFile.type === normalizedMime
          ? voiceFile
          : new File([voiceFile], voiceFile.name, { type: normalizedMime });

      // Reset recorder UI optimistically so composer Send button never flickers/hides
      if (previewAudioRef.current) previewAudioRef.current.pause();
      setPreviewPlaying(false);
      setFile(null);
      setElapsed(0);
      setRecording(false);
      setSending(false);

      Promise.resolve(
        send(safeFile, "voice", {
          kind: "audio",
          resourceType: "audio",
          isVoiceNote: true,
          mimeType: normalizedMime,
          duration: durationSec,
        }),
      ).catch((err) => {
        showError(err);
      });
    },
    [send, elapsed],
  );

  async function start() {
    if (disabled || recording) return;
    try {
      const mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: true,
      });
      stream.current = mediaStream;
      const mime = [
        "audio/webm;codecs=opus",
        "audio/webm",
        "audio/ogg;codecs=opus",
        "audio/ogg",
        "audio/mp4",
      ].find(
        (value) =>
          typeof MediaRecorder !== "undefined" &&
          MediaRecorder.isTypeSupported?.(value),
      );
      recorder.current = new MediaRecorder(
        mediaStream,
        mime ? { mimeType: mime } : {},
      );
      chunks.current = [];
      cancelled.current = false;
      sendOnStop.current = false;
      startedAtRef.current = Date.now();

      recorder.current.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) chunks.current.push(event.data);
      };
      recorder.current.onstop = () => {
        const shouldCancel = cancelled.current;
        const shouldSend = sendOnStop.current;
        const recorded = [...chunks.current];
        const actualSeconds = Math.max(
          1,
          Math.round((Date.now() - (startedAtRef.current || Date.now())) / 1000),
        );
        const snapshotBars = resampleBars(recordedSamplesRef.current, BAR_COUNT);
        stopMeter();
        stopTracks();

        if (!mountedRef.current) return;
        setRecording(false);

        if (shouldCancel || recorded.length === 0) {
          setFile(null);
          setElapsed(0);
          return;
        }

        const rawMime = (recorder.current?.mimeType || mime || "audio/webm").toLowerCase();
        const ext = rawMime.includes("mp4") || rawMime.includes("aac") || rawMime.includes("m4a")
          ? "m4a"
          : rawMime.includes("ogg")
            ? "ogg"
            : "webm";
        // Force explicit audio/* MIME so browser never tags audio-only WebM as video/webm
        const audioMime =
          ext === "m4a"
            ? "audio/mp4"
            : ext === "ogg"
              ? "audio/ogg"
              : "audio/webm";
        const voiceFile = new File(
          recorded,
          `voice-note-${Date.now()}.${ext}`,
          { type: audioMime },
        );
        setWaveBars(snapshotBars);

        if (shouldSend) {
          uploadFile(voiceFile, actualSeconds);
        } else {
          setElapsed(actualSeconds);
          setFile(voiceFile);
        }
      };

      recorder.current.start(250);
      setElapsed(0);
      setRecording(true);
      startMeter(mediaStream);
    } catch (err) {
      stopMeter();
      stopTracks();
      showError(err);
    }
  }

  function stop({ cancel = false, sendImmediately = false } = {}) {
    cancelled.current = cancel;
    sendOnStop.current = sendImmediately;
    if (recorder.current && recorder.current.state !== "inactive") {
      recorder.current.stop();
    } else {
      stopMeter();
      stopTracks();
      setRecording(false);
      if (cancel) {
        setFile(null);
        setElapsed(0);
      }
    }
  }

  function discardPreview() {
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
    }
    setPreviewPlaying(false);
    setFile(null);
    setElapsed(0);
  }

  function togglePreview() {
    const audio = previewAudioRef.current;
    if (!audio) return;
    if (audio.paused) {
      audio.play().catch(() => {});
    } else {
      audio.pause();
    }
  }

  function seekPreview(event) {
    const audio = previewAudioRef.current;
    const total = previewDuration || elapsed || 0;
    if (!audio || !total) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    audio.currentTime = ratio * total;
    setPreviewCurrent(ratio * total);
  }

  const previewTotal = previewDuration > 0 && Number.isFinite(previewDuration)
    ? previewDuration
    : elapsed;
  const previewProgress = previewTotal > 0 ? Math.min(1, previewCurrent / previewTotal) : 0;

  const staticAriaValue = useMemo(
    () => Math.round(previewProgress * 100),
    [previewProgress],
  );

  if (recording) {
    return (
      <motion.div
        className="vr-bar"
        initial={{ opacity: 0, scale: 0.98 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
      >
        <button
          type="button"
          className="vr-trash-btn"
          onClick={() => stop({ cancel: true })}
          aria-label="Discard recording"
          title="Discard"
        >
          <Trash2 size={18} />
        </button>

        <div className="vr-pill" aria-live="polite">
          <button
            type="button"
            className="vr-stop-btn"
            onClick={() => stop()}
            aria-label="Stop and preview recording"
            title="Stop"
          >
            <Square size={12} fill="currentColor" strokeWidth={0} />
          </button>

          <div className="vr-waveform is-live" aria-hidden="true">
            {Array.from({ length: BAR_COUNT }).map((_, i) => (
              <span
                key={i}
                ref={(el) => {
                  barRefs.current[i] = el;
                }}
                className="vr-wave-bar"
              />
            ))}
          </div>

          <span className="vr-timer">{formatTime(elapsed)}</span>
        </div>

        <motion.button
          type="button"
          whileTap={{ scale: 0.92 }}
          className="vr-send-btn"
          onClick={() => stop({ sendImmediately: true })}
          disabled={sending}
          aria-label="Send voice message"
          title="Send"
        >
          <Send size={17} />
        </motion.button>
      </motion.div>
    );
  }

  if (file) {
    return (
      <motion.div
        className="vr-bar"
        initial={{ opacity: 0, scale: 0.98 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
      >
        <audio
          ref={previewAudioRef}
          src={url}
          preload="metadata"
          onLoadedMetadata={(event) => {
            const d = event.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) setPreviewDuration(d);
          }}
          onTimeUpdate={(event) => setPreviewCurrent(event.currentTarget.currentTime)}
          onPlay={() => setPreviewPlaying(true)}
          onPause={() => setPreviewPlaying(false)}
          onEnded={() => {
            setPreviewPlaying(false);
            setPreviewCurrent(0);
          }}
        />

        <button
          type="button"
          className="vr-trash-btn"
          onClick={discardPreview}
          disabled={sending}
          aria-label="Discard recording"
          title="Discard"
        >
          <Trash2 size={18} />
        </button>

        <div className="vr-pill">
          <button
            type="button"
            className="vr-play-btn"
            onClick={togglePreview}
            aria-label={previewPlaying ? "Pause preview" : "Play preview"}
            title={previewPlaying ? "Pause" : "Play"}
          >
            {previewPlaying ? (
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
            className="vr-waveform is-seekable"
            role="slider"
            tabIndex={0}
            aria-label="Voice preview playback position"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={staticAriaValue}
            onClick={seekPreview}
            onKeyDown={(event) => {
              const audio = previewAudioRef.current;
              if (!audio || !previewTotal) return;
              if (event.key === "ArrowRight") {
                audio.currentTime = Math.min(previewTotal, audio.currentTime + 2);
              } else if (event.key === "ArrowLeft") {
                audio.currentTime = Math.max(0, audio.currentTime - 2);
              }
            }}
          >
            {waveBars.map((height, i) => {
              const played = i / BAR_COUNT < previewProgress;
              return (
                <span
                  key={i}
                  className={`vr-wave-bar ${played ? "is-played" : "is-unplayed"}`}
                  style={{ height: `${Math.round(height * 22)}px` }}
                />
              );
            })}
          </div>

          <span className="vr-timer">
            {formatTime(previewPlaying || previewCurrent > 0 ? previewCurrent : previewTotal)}
          </span>
        </div>

        <motion.button
          type="button"
          whileTap={{ scale: 0.92 }}
          className="vr-send-btn"
          disabled={sending}
          onClick={() => uploadFile(file)}
          aria-label="Send voice message"
          title="Send"
        >
          <Send size={17} />
        </motion.button>
      </motion.div>
    );
  }

  return (
    <button
      type="button"
      className={lavender ? "mic-lavender-btn" : "icon-button"}
      disabled={disabled || sending}
      onClick={start}
      aria-label="Record voice message"
      title="Record voice note"
    >
      <Mic size={lavender ? 19 : 22} />
    </button>
  );
}
