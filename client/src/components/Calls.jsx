import React, {
  useEffect,
  useRef,
  useState,
} from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Bluetooth,
  Camera,
  CameraOff,
  Check,
  Headphones,
  Maximize,
  Maximize2,
  MessageCircle,
  Mic,
  MicOff,
  Minimize2,
  MonitorUp,
  MoreHorizontal,
  Phone,
  PhoneIncoming,
  PhoneOff,
  PictureInPicture2,
  Search,
  Smartphone,
  SwitchCamera,
  UserPlus,
  Video,
  VideoOff,
  Volume1,
  Volume2,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { useSelector } from "react-redux";
import { useLocation, useNavigate } from "react-router-dom";
import { Avatar } from "./common";
import {
  emit,
  isNativeAndroidApp,
  refresh,
  request,
  showError,
  socket,
  store,
  toast,
} from "../store";
import { playCallTone, unlockCallAudio } from "../services/callAudio";
import {
  hasActivePushSubscription,
  showLocalNotification,
} from "../services/push";

import { CallsContext } from "./callContext";
const CALL_KEY = "kit-active-call";
const CALL_MIN_KEY = "kit-call-minimized";
const TRANSPARENT_POSTER =
  "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
function readSavedCall() {
  try {
    const raw = sessionStorage.getItem(CALL_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
function readSavedMinimized() {
  try {
    return sessionStorage.getItem(CALL_MIN_KEY) === "1";
  } catch {
    return false;
  }
}
function normalizeAudioLabel(raw = "") {
  let clean = String(raw || "").trim();
  if (!clean) return "";
  // Strip Windows/Chrome alias prefixes
  clean = clean.replace(/^(default|communications)\s*-\s*/i, "");
  // Strip trailing transport/profile tags like (Bluetooth), (Hands-Free), (Stereo)
  clean = clean.replace(
    /\s*\((bluetooth|hands-free[^)]*|stereo|a2dp|le audio|bthhfenum[^)]*)\)\s*$/i,
    "",
  );
  // Strip wrapping device category like "Headphones (OnePlus Nord Buds 2r)"
  const wrapped = clean.match(
    /^(?:headphones|headset|earphones|earbuds|speakers?|audio)\s*\(([^()]+)\)\s*$/i,
  );
  if (wrapped?.[1]) clean = wrapped[1].trim();
  // Clean up any leftover dangling spaces or repeated whitespace
  clean = clean.replace(/\s+/g, " ").trim();
  return clean;
}

function deduplicateAudioOutputs(devices = [], btRegex) {
  // Prefer real device entries over "default" / "communications" aliases
  const sorted = [...devices].sort((a, b) => {
    const aAlias = a.deviceId === "default" || a.deviceId === "communications";
    const bAlias = b.deviceId === "default" || b.deviceId === "communications";
    return Number(aAlias) - Number(bAlias);
  });

  const seenNames = new Set();
  const result = [];
  for (const device of sorted) {
    const cleanLabel = normalizeAudioLabel(device.label);
    const key = cleanLabel.toLowerCase();
    const isAlias =
      device.deviceId === "default" || device.deviceId === "communications";
    if (!cleanLabel) continue;
    if (isAlias && seenNames.has(key)) continue;
    if (seenNames.has(key)) continue;
    seenNames.add(key);
    result.push({
      ...device,
      displayLabel: cleanLabel,
      isBluetooth: btRegex.test(device.label || "") || btRegex.test(cleanLabel),
    });
  }
  return result;
}

function ParticipantTile({
  person,
  stream,
  isSelf = false,
  isMuted = false,
  isCameraOff = false,
  isScreenSpotlight = false,
  isScreenShare = false,
  statusLabel = "",
  spotlightHint = "",
  onClick,
  audioOutputId = "",
  onMediaRef,
}) {
  const [hasVideo, setHasVideo] = useState(false);
  const mediaElRef = useRef(null);

  useEffect(() => {
    if (!stream) {
      setHasVideo(false);
      return;
    }
    const check = () => {
      const active = (stream.getVideoTracks?.() || []).some(
        (t) => t.readyState === "live" && t.enabled && !t.muted,
      );
      setHasVideo(active);
    };
    check();
    const tracks = stream.getVideoTracks?.() || [];
    tracks.forEach((t) => {
      t.addEventListener("ended", check);
      t.addEventListener("mute", check);
      t.addEventListener("unmute", check);
    });
    stream.addEventListener?.("addtrack", check);
    stream.addEventListener?.("removetrack", check);
    return () => {
      tracks.forEach((t) => {
        t.removeEventListener("ended", check);
        t.removeEventListener("mute", check);
        t.removeEventListener("unmute", check);
      });
      stream.removeEventListener?.("addtrack", check);
      stream.removeEventListener?.("removetrack", check);
    };
  }, [stream]);

  useEffect(() => {
    const el = mediaElRef.current;
    if (!el || isSelf) return;
    if (audioOutputId && typeof el.setSinkId === "function") {
      el.setSinkId(audioOutputId).catch((err) => {
        console.warn("setSinkId failed for participant tile", audioOutputId, err);
      });
    }
    el.muted = false;
    el.volume = 1;
    if (stream) el.play?.().catch(() => {});
  }, [audioOutputId, isSelf, stream]);

  const attach = (el) => {
    mediaElRef.current = el;
    if (!isSelf) onMediaRef?.(el);
    if (!el) return;
    if (el.srcObject !== (stream || null)) el.srcObject = stream || null;
    if (!isSelf) {
      el.muted = false;
      el.volume = 1;
      if (audioOutputId && typeof el.setSinkId === "function") {
        el.setSinkId(audioOutputId).catch(() => {});
      }
    }
    if (stream) el.play?.().catch(() => {});
  };

  return (
    <div
      className={`vc-participant-tile ${isScreenSpotlight ? "is-spotlight" : ""} ${!hasVideo || isCameraOff ? "is-audio-only" : ""}`}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onClick={onClick}
      onKeyDown={(event) => {
        if (onClick && (event.key === "Enter" || event.key === " ")) {
          event.preventDefault();
          onClick(event);
        }
      }}
    >
      <video
        ref={attach}
        autoPlay
        playsInline
        poster={TRANSPARENT_POSTER}
        controls={false}
        muted={isSelf}
        data-kit-remote-media={!isSelf ? "true" : undefined}
        style={{
          opacity: hasVideo && !isCameraOff ? 1 : 0,
          pointerEvents: "none",
          objectFit: isScreenSpotlight || isScreenShare ? "contain" : "cover",
        }}
      />
      {spotlightHint && (
        <span className="vc-spotlight-hint">{spotlightHint}</span>
      )}
      {(!hasVideo || isCameraOff) && (
        <div className="vc-tile-avatar-wrap">
          <span className="vc-tile-avatar-ring">
            <Avatar person={person} size={64} />
          </span>
        </div>
      )}
      <div className="vc-tile-label">
        <span>{isSelf ? "You" : person?.name || "Participant"}</span>
        {statusLabel && (
          <small className="vc-participant-badge is-ringing" style={{ marginLeft: 4 }}>
            {statusLabel}
          </small>
        )}
        {isMuted && (
          <span className="vc-tile-muted" aria-label="Muted">
            <MicOff size={11} />
          </span>
        )}
      </div>
    </div>
  );
}

function RemoteAudioStream({ stream, sinkId }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.srcObject !== (stream || null)) el.srcObject = stream || null;
    el.muted = false;
    el.volume = 1;
    if (sinkId && typeof el.setSinkId === "function") {
      el.setSinkId(sinkId).catch(() => {});
    }
    if (stream) el.play?.().catch(() => {});
  }, [stream, sinkId]);
  return <audio ref={ref} autoPlay data-kit-remote-media="true" />;
}

export function CallsProvider({ children }) {
  const user = useSelector((state) => state.user);
  const navigate = useNavigate();
  const location = useLocation();
  const [call, setCall] = useState(readSavedCall);
  const [minimized, setMinimized] = useState(readSavedMinimized);
  const [working, setWorking] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const [signalingOnline, setSignalingOnline] = useState(socket.connected);
  const [audioReady, setAudioReady] = useState(false);
  const current = useRef(call);
  const busy = useRef(false);
  const earlyAvailability = useRef(null);
  const answerPlayed = useRef(call?.status === "answered" ? call._id : null);
  const restored = useRef(false);
  const pc = useRef(null);
  const peersRef = useRef(new Map());
  const remoteStreamsRef = useRef(new Map());
  const iceQueuesRef = useRef(new Map());
  const participantsRef = useRef(new Map());
  const iceCacheRef = useRef({ servers: null, at: 0, promise: null });
  const graceUntilRef = useRef(readSavedCall()?.status === "answered" ? Date.now() + 5000 : 0);
  const screenStreamRef = useRef(null);
  const prevCamTrackRef = useRef(null);
  const applyingAnswers = useRef(new WeakSet());
  const local = useRef(null);
  const remote = useRef(null);
  const candidates = useRef([]);
  const disconnectTimer = useRef(null);
  const [stream, setStream] = useState(null);
  const [remoteStream, setRemoteStream] = useState(null);
  const [remotePeers, setRemotePeers] = useState([]);
  const [remoteTrackTick, setRemoteTrackTick] = useState(0);
  const pipAudioRef = useRef(null);
  const pendingNotifActionRef = useRef(null);
  const acceptRef = useRef(null);
  const endRef = useRef(null);

  useEffect(() => {
    const bridge = window.Capacitor?.Plugins?.CallBridge;
    if (!bridge) return;
    if (
      call &&
      !call.otherDevice &&
      (call.status === "ringing" || call.status === "answered")
    ) {
      const peerName = call.group
        ? call.conversationName || "Group call"
        : call.peer?.name || "Your contact";
      bridge
        .startCall({
          peerName,
          callType: call.type === "video" ? "video" : "voice",
          status: call.status,
        })
        .catch(() => {});
    } else {
      bridge.stopCall().catch(() => {});
    }
  }, [
    call?._id,
    call?.status,
    call?.type,
    call?.otherDevice,
    call?.group,
    call?.conversationName,
    call?.peer?.name,
  ]);

  useEffect(() => {
    return () => {
      window.Capacitor?.Plugins?.CallBridge?.stopCall?.().catch(() => {});
    };
  }, []);

  useEffect(() => {
    window.__kitCallOpen = Boolean(call && !call.otherDevice);
    window.__kitMinimizeActiveCall = () => {
      if (current.current && !minimized) {
        setMinimized(true);
        return true;
      }
      return false;
    };
    return () => {
      delete window.__kitCallOpen;
      delete window.__kitMinimizeActiveCall;
    };
  }, [call?._id, call?.otherDevice, minimized]);

  useEffect(() => {
    const bridge = window.Capacitor?.Plugins?.CallBridge;
    if (!bridge || !call || call.otherDevice) return;
    if (call.status !== "answered" && call.status !== "ringing") return;
    const enforceRoute = () => {
      const route = audioRouteRef.current || "earpiece";
      bridge
        .setSpeaker?.({ speaker: route === "speaker", route })
        .catch(() => {});
    };
    enforceRoute();
    const timers = [250, 700, 1500, 2800].map((ms) =>
      setTimeout(enforceRoute, ms),
    );
    return () => {
      timers.forEach((tid) => clearTimeout(tid));
    };
  }, [call?._id, call?.status, call?.type, call?.otherDevice, stream, remoteStream, remoteTrackTick, minimized]);

  useEffect(() => {
    if (!call || call.otherDevice) return;
    const syncNativeSnapshot = (res) => {
      if (!res) return;
      const hp = Boolean(res.headphones);
      const bt = Boolean(res.bluetooth);
      setNativeAudioRoutes({
        headphones: hp,
        headphonesName: res.headphonesName || "Headphones",
        bluetooth: bt,
        bluetoothName: res.bluetoothName || "Bluetooth",
      });
      if (
        (audioRouteRef.current === "headphones" && !hp) ||
        (audioRouteRef.current !== "earpiece" &&
          audioRouteRef.current !== "speaker" &&
          audioRouteRef.current !== "headphones" &&
          !bt)
      ) {
        const nextRoute = call.type === "video" ? "speaker" : "earpiece";
        audioRouteRef.current = nextRoute;
        setAudioRoute(nextRoute);
        setSpeakerOn(nextRoute === "speaker");
        window.Capacitor?.Plugins?.CallBridge?.setSpeaker?.({
          speaker: nextRoute === "speaker",
          route: nextRoute,
        }).catch(() => {});
      }
    };

    refreshAudioOutputs().catch(() => {});
    const bridge = window.Capacitor?.Plugins?.CallBridge;
    let handlePromise = null;
    if (bridge?.addListener) {
      handlePromise = bridge.addListener("audioDevicesChanged", syncNativeSnapshot);
    }
    const onDeviceChange = () => {
      refreshAudioOutputs().catch(() => {});
    };
    navigator.mediaDevices?.addEventListener?.("devicechange", onDeviceChange);
    return () => {
      navigator.mediaDevices?.removeEventListener?.("devicechange", onDeviceChange);
      handlePromise?.then?.((h) => h?.remove?.()).catch?.(() => {});
    };
  }, [call?._id, call?.otherDevice, call?.type]);
  const remoteAudioRef = useRef(null);
  const remoteAudioRefs = useRef({});
  const selectedOutputIdRef = useRef("");
  const [selectedOutputId, setSelectedOutputId] = useState("");
  const [connection, setConnection] = useState("Connecting");
  const [muted, setMuted] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(false);
  const [audioOutputs, setAudioOutputs] = useState([]);
  const [nativeAudioRoutes, setNativeAudioRoutes] = useState({
    headphones: false,
    headphonesName: "",
    bluetooth: false,
    bluetoothName: "",
  });
  const [audioRoute, setAudioRoute] = useState("earpiece");
  const audioRouteRef = useRef("earpiece");
  const [audioMenuOpen, setAudioMenuOpen] = useState(false);
  const audioMenuRef = useRef(null);
  const [screenMenuOpen, setScreenMenuOpen] = useState(false);
  const screenMenuRef = useRef(null);
  const prevMicTrackRef = useRef(null);
  const screenAudioCleanupRef = useRef(null);
  const [camera, setCamera] = useState(true);
  const [switchingMode, setSwitchingMode] = useState(false);
  const nativeScreenCleanupRef = useRef(null);
  const nativeScreenStoppedRef = useRef(false);
  const screenPromptingRef = useRef(false);
  const restoreCameraAfterShareRef = useRef(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [isRemoteScreenSharing, setIsRemoteScreenSharing] = useState(false);
  const [isRemoteCameraOff, setIsRemoteCameraOff] = useState(false);
  const [remoteScreenIds, setRemoteScreenIds] = useState(() => new Set());
  const [remoteCameraOffIds, setRemoteCameraOffIds] = useState(() => new Set());
  const [spotlightId, setSpotlightId] = useState(null);
  const [remoteScreenHeuristic, setRemoteScreenHeuristic] = useState(false);
  const [isSelfPrimary, setIsSelfPrimary] = useState(false);
  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== "undefined" ? window.innerWidth : 390,
    h: typeof window !== "undefined" ? window.innerHeight : 844,
  }));
  const primaryVideoRef = useRef(null);
  const miniVideoRef = useRef(null);
  const dragBoundsRef = useRef(null);
  const miniPointerStartRef = useRef(null);
  const pipPointerStartRef = useRef(null);
  const screenTrackRef = useRef(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreMenuRef = useRef(null);
  const [addOpen, setAddOpen] = useState(false);
  const [addQuery, setAddQuery] = useState("");
  const [addContacts, setAddContacts] = useState([]);
  const [addLoading, setAddLoading] = useState(false);
  const [switching, setSwitching] = useState(false);
  const switchingCamera = useRef(false);
  const facingModeRef = useRef("user");
  const [facingMode, setFacingMode] = useState("user");
  const [videoControlsVisible, setVideoControlsVisible] = useState(true);
  const [selfPipPos, setSelfPipPos] = useState(null);
  const [selfPipCorner, setSelfPipCorner] = useState("bottom-right");
  const selfPipRef = useRef(null);
  const selfPipDragRef = useRef(null);
  const selfPipDraggingRef = useRef(false);
  const selfPipDidDragRef = useRef(false);
  const [duration, setDuration] = useState(0);
  const [dockPos, setDockPos] = useState(null);
  const [pipCorner, setPipCorner] = useState("top-right");
  const pipDidDragRef = useRef(false);
  const pipDraggingRef = useRef(false);
  const [voicePos, setVoicePos] = useState(null);
  const [voiceEdge, setVoiceEdge] = useState("right");
  const voiceRef = useRef(null);
  const voiceDragRef = useRef(null);
  const voiceDidDragRef = useRef(false);
  const voiceDraggingRef = useRef(false);
  const dockRef = useRef(null);
  const dragRef = useRef(null);
  const localVideo = useRef(null);
  const remoteVideo = useRef(null);
  const wakeLockRef = useRef(null);
  const renegotiatingRef = useRef(false);
  const lastRecoveryRef = useRef(0);
  const mutedRef = useRef(false);
  const cameraRef = useRef(true);
  mutedRef.current = muted;
  cameraRef.current = camera;
  const preferences = user?.notifications || {};
  const preferencesRef = useRef(preferences);
  preferencesRef.current = preferences;
  function update(value) {
    current.current = value;
    setCall(value);
    try {
      if (value) sessionStorage.setItem(CALL_KEY, JSON.stringify(value));
      else {
        sessionStorage.removeItem(CALL_KEY);
        sessionStorage.removeItem(CALL_MIN_KEY);
      }
    } catch {}
  }
  useEffect(() => {
    try {
      if (call) sessionStorage.setItem(CALL_MIN_KEY, minimized ? "1" : "0");
    } catch {}
  }, [minimized, call?._id]);
  function syncRemotePeersState() {
    const entries = [];
    for (const [peerId, peerStream] of remoteStreamsRef.current.entries()) {
      entries.push({
        id: peerId,
        stream: peerStream,
        person: participantsRef.current.get(peerId) || { _id: peerId, name: "Participant" },
      });
    }
    setRemotePeers(entries);
    if (
      entries.length > 0 &&
      (!remote.current || !entries.some((entry) => entry.stream === remote.current))
    ) {
      remote.current = entries[0].stream;
      setRemoteStream(entries[0].stream);
    } else if (
      entries.length === 0 &&
      remoteStreamsRef.current.size === 0 &&
      peersRef.current.size === 0
    ) {
      remote.current = null;
      setRemoteStream(null);
    }
    setRemoteTrackTick((t) => t + 1);
  }
  function closePeer(peerId) {
    const conn = peersRef.current.get(peerId);
    if (conn) {
      try {
        conn.onconnectionstatechange = null;
        conn.oniceconnectionstatechange = null;
        conn.close();
      } catch {}
      peersRef.current.delete(peerId);
    }
    remoteStreamsRef.current.delete(peerId);
    iceQueuesRef.current.delete(peerId);
    participantsRef.current.delete(peerId);
    if (pc.current === conn) pc.current = null;
    syncRemotePeersState();
  }
  function resetPeer() {
    clearTimeout(disconnectTimer.current);
    for (const conn of peersRef.current.values()) {
      try {
        conn.onconnectionstatechange = null;
        conn.oniceconnectionstatechange = null;
        conn.close();
      } catch {}
    }
    peersRef.current.clear();
    remoteStreamsRef.current.clear();
    iceQueuesRef.current.clear();
    participantsRef.current.clear();
    if (pc.current) {
      try {
        pc.current.onconnectionstatechange = null;
        pc.current.oniceconnectionstatechange = null;
        pc.current.close();
      } catch {}
    }
    pc.current = null;
    remote.current = null;
    candidates.current = [];
    setRemoteStream(null);
    setRemotePeers([]);
  }
  function pipTargetVideo() {
    const remoteEl = remoteVideo.current;
    if (
      remoteEl &&
      remoteEl.tagName === "VIDEO" &&
      remoteEl.readyState >= 1 &&
      remoteEl.videoWidth > 0
    ) {
      return remoteEl;
    }
    const localEl = localVideo.current;
    if (localEl && localEl.tagName === "VIDEO" && localEl.readyState >= 1) {
      return localEl;
    }
    return remoteEl?.tagName === "VIDEO" ? remoteEl : localEl;
  }
  async function enterSystemPip() {
    const active = current.current;
    if (
      !active ||
      active.otherDevice ||
      active.type !== "video" ||
      active.status !== "answered"
    ) {
      return false;
    }
    const target = pipTargetVideo();
    if (!target) return false;
    if (document.pictureInPictureElement === target) return true;
    try {
      if (
        document.pictureInPictureEnabled &&
        typeof target.requestPictureInPicture === "function"
      ) {
        if (target.paused) await target.play().catch(() => {});
        await target.requestPictureInPicture();
        return true;
      }
      if (
        typeof target.webkitSupportsPresentationMode === "function" &&
        target.webkitSupportsPresentationMode("picture-in-picture")
      ) {
        if (target.paused) await target.play().catch(() => {});
        target.webkitSetPresentationMode("picture-in-picture");
        return true;
      }
    } catch {}
    return false;
  }
  async function exitSystemPip() {
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      }
      const target = pipTargetVideo();
      if (
        target?.webkitPresentationMode === "picture-in-picture" &&
        typeof target.webkitSetPresentationMode === "function"
      ) {
        target.webkitSetPresentationMode("inline");
      }
    } catch {}
  }
  function releaseWakeLock() {
    const lock = wakeLockRef.current;
    wakeLockRef.current = null;
    lock?.release?.().catch(() => {});
  }
  async function requestWakeLock() {
    if (
      wakeLockRef.current ||
      document.visibilityState !== "visible" ||
      !navigator.wakeLock?.request ||
      !current.current ||
      current.current.otherDevice
    ) {
      return;
    }
    try {
      const lock = await navigator.wakeLock.request("screen");
      if (!current.current || document.visibilityState !== "visible") {
        lock.release?.().catch(() => {});
        return;
      }
      wakeLockRef.current = lock;
      lock.addEventListener?.("release", () => {
        if (wakeLockRef.current === lock) wakeLockRef.current = null;
      });
    } catch {}
  }
  function clearMediaSession() {
    if (!("mediaSession" in navigator)) return;
    try {
      navigator.mediaSession.playbackState = "none";
      navigator.mediaSession.metadata = null;
    } catch {}
    for (const action of [
      "hangup",
      "togglemicrophone",
      "togglecamera",
      "enterpictureinpicture",
    ]) {
      try {
        navigator.mediaSession.setActionHandler(action, null);
      } catch {}
    }
  }
  function toggleMute() {
    const nextMuted = !mutedRef.current;
    local.current
      ?.getAudioTracks()
      .forEach((track) => (track.enabled = !nextMuted));
    mutedRef.current = nextMuted;
    setMuted(nextMuted);
  }
  const BT_DEVICE_RE =
    /bluetooth|airpods|buds|earbuds|hands-free|wh-|wf-|boat|oneplus|jbl|bose|sony|beats|jabra|pixel\s?buds|galaxy\s?buds/i;
  const HEADPHONE_DEVICE_RE =
    /headphone|earphone|headset|wired|usb\s*audio|analog|3\.5mm/i;

  async function refreshAudioOutputs() {
    if (isNativeAndroidApp()) {
      try {
        const res =
          await window.Capacitor?.Plugins?.CallBridge?.getAudioRoutes?.();
        if (res) {
          setNativeAudioRoutes({
            headphones: Boolean(res.headphones),
            headphonesName: res.headphonesName || "Headphones",
            bluetooth: Boolean(res.bluetooth),
            bluetoothName: res.bluetoothName || "Bluetooth",
          });
        }
      } catch {}
    }
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const outputs = devices.filter((d) => d.kind === "audiooutput");
      setAudioOutputs(outputs);
      return outputs;
    } catch {
      return [];
    }
  }

  const applyAudioOutput = async (deviceId) => {
    if (!deviceId) return;
    selectedOutputIdRef.current = deviceId;
    setSelectedOutputId(deviceId);

    // Collect every remote audio/video element currently playing the call
    const mediaEls = [
      ...new Set(
        [
          remoteAudioRef.current,
          ...Object.values(remoteAudioRefs.current || {}),
          remoteVideo.current,
          pipAudioRef.current,
          ...document.querySelectorAll("[data-kit-remote-media='true']"),
        ].filter(Boolean),
      ),
    ];

    for (const el of mediaEls) {
      if (el.dataset?.kitKeepMuted === "true") continue;
      if (typeof el.setSinkId === "function") {
        try {
          await el.setSinkId(deviceId);
        } catch (err) {
          console.warn("setSinkId failed for device", deviceId, err);
        }
      }
      // Ensure the element stays unmuted and actively playing after switching sink
      el.muted = false;
      el.volume = 1;
      el.play?.().catch(() => {});
    }
  };

  const resolveOutputDeviceId = (routeKey, outputs = []) => {
    if (routeKey === "speaker") {
      const nonAliasSpeaker = outputs.find(
        (d) =>
          d.deviceId !== "default" &&
          d.deviceId !== "communications" &&
          !BT_DEVICE_RE.test(d.label || "") &&
          /speaker|loud|external/i.test(d.label || ""),
      );
      if (nonAliasSpeaker?.deviceId) return nonAliasSpeaker.deviceId;
      const anySpeaker = outputs.find(
        (d) =>
          !BT_DEVICE_RE.test(d.label || "") &&
          /speaker|loud|external/i.test(d.label || ""),
      );
      return anySpeaker?.deviceId || "default";
    }
    if (routeKey === "earpiece") {
      const handset = outputs.find(
        (d) =>
          d.deviceId !== "default" &&
          d.deviceId !== "communications" &&
          !BT_DEVICE_RE.test(d.label || "") &&
          /earpiece|handset/i.test(d.label || ""),
      );
      if (handset?.deviceId) return handset.deviceId;
      const comm = outputs.find((d) => d.deviceId === "communications");
      return comm?.deviceId || "default";
    }
    if (routeKey === "headphones") {
      const wired = outputs.find(
        (d) =>
          !BT_DEVICE_RE.test(d.label || "") &&
          HEADPHONE_DEVICE_RE.test(d.label || ""),
      );
      return wired?.deviceId || "default";
    }
    return routeKey;
  };

  async function applyAudioRoute(routeKey, deviceLabel = "") {
    setAudioMenuOpen(false);
    audioRouteRef.current = routeKey;
    setAudioRoute(routeKey);
    const isSpeaker = routeKey === "speaker";
    setSpeakerOn(isSpeaker);
    const nativeApk = isNativeAndroidApp();
    window.Capacitor?.Plugins?.CallBridge?.setSpeaker?.({
      speaker: isSpeaker,
      route: routeKey,
    }).catch(() => {});

    if (!nativeApk) {
      const outputs = await refreshAudioOutputs();
      const targetId = resolveOutputDeviceId(
        routeKey,
        outputs.length ? outputs : audioOutputs,
      );
      await applyAudioOutput(targetId);
    } else {
      const mediaEls = [
        remoteAudioRef.current,
        ...Object.values(remoteAudioRefs.current || {}),
        remoteVideo.current,
        pipAudioRef.current,
        ...document.querySelectorAll("[data-kit-remote-media='true']"),
      ].filter(Boolean);
      for (const el of mediaEls) {
        if (el.dataset?.kitKeepMuted === "true") continue;
        el.muted = false;
        el.volume = 1;
        el.play?.().catch(() => {});
      }
    }

    if (routeKey === "speaker") {
      store.dispatch(toast("Speaker on"));
    } else if (routeKey === "earpiece") {
      store.dispatch(toast("Phone earpiece active"));
    } else if (routeKey === "headphones") {
      store.dispatch(
        toast(
          deviceLabel ? `Audio routed to ${deviceLabel}` : "Headphones active",
        ),
      );
    } else {
      store.dispatch(
        toast(
          deviceLabel ? `Audio routed to ${deviceLabel}` : "Bluetooth active",
        ),
      );
    }
  }

  async function handleSpeakerClick() {
    const outputs = await refreshAudioOutputs();
    if (isNativeAndroidApp()) {
      const res =
        await window.Capacitor?.Plugins?.CallBridge?.getAudioRoutes?.().catch(
          () => null,
        );
      const hasExtra = Boolean(res?.headphones || res?.bluetooth);
      if (hasExtra) {
        setMoreOpen(false);
        setAudioMenuOpen((open) => !open);
        return;
      }
      const nextRoute = audioRoute === "speaker" ? "earpiece" : "speaker";
      applyAudioRoute(nextRoute);
      return;
    }
    const btDevices = outputs.filter((d) => BT_DEVICE_RE.test(d.label || ""));
    const hpDevices = outputs.filter(
      (d) =>
        !BT_DEVICE_RE.test(d.label || "") &&
        HEADPHONE_DEVICE_RE.test(d.label || ""),
    );
    if (btDevices.length > 0 || hpDevices.length > 0 || outputs.length > 2) {
      setMoreOpen(false);
      setAudioMenuOpen((open) => !open);
      return;
    }
    const nextRoute = audioRoute === "speaker" ? "earpiece" : "speaker";
    applyAudioRoute(nextRoute);
  }
  async function toggleVideoMode() {
    const active = current.current;
    if (!active || active.otherDevice || active.status !== "answered" || switchingMode) {
      return;
    }
    const peerEntries = [...peersRef.current.entries()].filter(
      ([key]) => !(active.group && key === "__primary__"),
    );
    if (pc.current && !peerEntries.some(([, c]) => c === pc.current)) {
      peerEntries.push([active.group ? active.peer?._id || "" : "", pc.current]);
    }
    if (!peerEntries.length) return;

    const hasLiveLocalVideo = Boolean(
      local.current?.getVideoTracks().some((t) => t.readyState === "live"),
    );
    const wantsEnable = !hasLiveLocalVideo || active.type !== "video";
    setSwitchingMode(true);
    try {
      if (wantsEnable) {
        // Acquire HD camera and negotiate sendrecv video across all active peers
        const videoStream = await acquireMedia({
          video: {
            facingMode: facingModeRef.current || "user",
            width: { ideal: 1280 },
            height: { ideal: 720 },
            frameRate: { ideal: 30, max: 30 },
          },
        }).catch(() =>
          acquireMedia({
            video: { facingMode: facingModeRef.current || "user" },
          }),
        );
        const newTrack = videoStream.getVideoTracks()[0];
        if (!newTrack) throw new Error("No camera track available.");

        let localStream = local.current;
        if (localStream) {
          localStream.getVideoTracks().forEach((t) => {
            t.stop();
            localStream.removeTrack(t);
          });
          localStream.addTrack(newTrack);
        } else {
          localStream = new MediaStream([newTrack]);
          local.current = localStream;
        }
        setStream(new MediaStream(localStream.getTracks()));

        for (const [peerId, conn] of peerEntries) {
          if (!conn || conn.connectionState === "closed") continue;
          try {
            const videoTransceiver = conn
              .getTransceivers?.()
              .find(
                (t) =>
                  t.sender?.track?.kind === "video" ||
                  t.receiver?.track?.kind === "video",
              );
            const sender =
              videoTransceiver?.sender ||
              conn.getSenders().find((s) => s.track?.kind === "video");
            let activeSender = sender;
            if (videoTransceiver) {
              videoTransceiver.direction = "sendrecv";
              await videoTransceiver.sender.replaceTrack(newTrack);
              try {
                videoTransceiver.sender.setStreams?.(localStream);
              } catch {}
              activeSender = videoTransceiver.sender;
            } else if (sender) {
              await sender.replaceTrack(newTrack);
              try {
                sender.setStreams?.(localStream);
              } catch {}
            } else {
              activeSender = conn.addTrack(newTrack, localStream);
            }
            await tuneVideoSender(activeSender, false);
            if (conn.signalingState === "have-local-offer") {
              try {
                await conn.setLocalDescription({ type: "rollback" });
              } catch {}
            }
            const offer = await conn.createOffer();
            await conn.setLocalDescription(offer);
            await emit("call:offer", {
              id: active._id,
              ...(active.group && peerId ? { target: peerId } : {}),
              signal: { type: offer.type, sdp: offer.sdp },
            });
          } catch (err) {
            console.warn("Video enable failed for peer", peerId, err);
          }
        }

        cameraRef.current = true;
        setCamera(true);
        emit("call:media-state", { id: active._id, camera: true }).catch(() => {});
        update({ ...active, type: "video" });
      } else {
        // Video -> Voice
        if (screenSharing || screenTrackRef.current || nativeScreenCleanupRef.current) {
          await stopScreenShare().catch(() => {});
        }
        const localStream = local.current;
        if (localStream) {
          localStream.getVideoTracks().forEach((t) => {
            t.stop();
            localStream.removeTrack(t);
          });
          setStream(new MediaStream(localStream.getTracks()));
        }
        for (const [peerId, conn] of peerEntries) {
          if (!conn || conn.connectionState === "closed") continue;
          try {
            const videoTransceiver = conn
              .getTransceivers?.()
              .find(
                (t) =>
                  t.sender?.track?.kind === "video" ||
                  t.receiver?.track?.kind === "video",
              );
            const sender =
              videoTransceiver?.sender ||
              conn.getSenders().find((s) => s.track?.kind === "video");
            if (sender) {
              await sender.replaceTrack(null);
            }
            if (videoTransceiver) {
              videoTransceiver.direction = "recvonly";
            }
            if (conn.signalingState === "have-local-offer") {
              try {
                await conn.setLocalDescription({ type: "rollback" });
              } catch {}
            }
            const offer = await conn.createOffer();
            await conn.setLocalDescription(offer);
            await emit("call:offer", {
              id: active._id,
              ...(active.group && peerId ? { target: peerId } : {}),
              signal: { type: offer.type, sdp: offer.sdp },
            });
          } catch {}
        }

        cameraRef.current = false;
        setCamera(false);
        emit("call:media-state", { id: active._id, camera: false }).catch(() => {});
        update({ ...active, type: "voice" });
      }
    } catch (err) {
      showError(err);
    } finally {
      setSwitchingMode(false);
    }
  }
  async function tuneVideoSender(sender, isScreen = false) {
    if (!sender?.getParameters || !sender?.setParameters) return;
    try {
      const params = sender.getParameters() || {};
      if (!Array.isArray(params.encodings) || !params.encodings.length) {
        params.encodings = [{}];
      }
      params.encodings[0].maxBitrate = isScreen ? 2_500_000 : 1_500_000;
      params.encodings[0].maxFramerate = isScreen ? 24 : 30;
      params.degradationPreference = isScreen
        ? "maintain-resolution"
        : "balanced";
      await sender.setParameters(params);
    } catch {}
  }

  function syncConnectionReceivers(conn, targetPeerId = "") {
    if (!conn?.getReceivers) return;
    const bump = () => setRemoteTrackTick((t) => t + 1);
    const activeTracks = [];
    for (const r of conn.getReceivers()) {
      const track = r?.track;
      if (!track || track.readyState !== "live") continue;
      if (!track.__kitSynced) {
        track.__kitSynced = true;
        track.addEventListener?.("unmute", () => {
          syncConnectionReceivers(conn, targetPeerId);
        });
        track.addEventListener?.("mute", bump);
        track.addEventListener?.("ended", bump);
      }
      activeTracks.push(track);
    }
    if (!activeTracks.length) return;
    const nextStream = new MediaStream(activeTracks);
    if (targetPeerId) {
      remoteStreamsRef.current.set(targetPeerId, nextStream);
      syncRemotePeersState();
    }
    if (!targetPeerId || remoteStreamsRef.current.size <= 1) {
      remote.current = nextStream;
      setRemoteStream(nextStream);
    }
    bump();
  }

  async function replaceCallAudioTrack(nextTrack) {
    const active = current.current;
    const peerEntries = [...peersRef.current.entries()].filter(
      ([key]) => !(active?.group && key === "__primary__"),
    );
    if (pc.current && !peerEntries.some(([, c]) => c === pc.current)) {
      peerEntries.push([active?.group ? active.peer?._id || "" : "", pc.current]);
    }
    for (const [, conn] of peerEntries) {
      if (!conn || conn.connectionState === "closed") continue;
      try {
        const audioSender = conn
          .getSenders()
          .find((s) => s.track?.kind === "audio");
        if (audioSender && nextTrack) {
          await audioSender.replaceTrack(nextTrack);
        }
      } catch {}
    }
  }

  async function mixExtraAudioWithMic(extraAudioTrack) {
    if (!extraAudioTrack || !window.AudioContext) return null;
    const ctx = new AudioContext();
    if (ctx.state === "suspended") await ctx.resume().catch(() => {});
    const dest = ctx.createMediaStreamDestination();

    const keepOsc = ctx.createOscillator();
    const keepGain = ctx.createGain();
    keepOsc.frequency.value = 20;
    keepGain.gain.value = 0.00001;
    keepOsc.connect(keepGain);
    keepGain.connect(dest);
    keepOsc.start();

    const micTrack =
      prevMicTrackRef.current ||
      local.current?.getAudioTracks().find((t) => t.readyState === "live") ||
      null;
    if (micTrack) {
      prevMicTrackRef.current = micTrack;
      const micSource = ctx.createMediaStreamSource(new MediaStream([micTrack]));
      micSource.connect(dest);
    }
    const shareSource = ctx.createMediaStreamSource(
      new MediaStream([extraAudioTrack]),
    );
    const shareGain = ctx.createGain();
    shareGain.gain.value = 1.35;
    shareSource.connect(shareGain);
    shareGain.connect(dest);

    const mixedTrack = dest.stream.getAudioTracks()[0];
    if (mixedTrack) {
      await replaceCallAudioTrack(mixedTrack);
    }
    return async () => {
      try {
        keepOsc.stop();
      } catch {}
      const origMic = prevMicTrackRef.current;
      prevMicTrackRef.current = null;
      if (origMic && origMic.readyState === "live") {
        await replaceCallAudioTrack(origMic);
      }
      ctx.close().catch(() => {});
    };
  }

  async function stopScreenShare() {
    const active = current.current;
    setScreenMenuOpen(false);
    if (screenAudioCleanupRef.current) {
      const cleanupAudio = screenAudioCleanupRef.current;
      screenAudioCleanupRef.current = null;
      await cleanupAudio().catch(() => {});
    }
    if (nativeScreenCleanupRef.current) {
      const teardown = nativeScreenCleanupRef.current;
      nativeScreenCleanupRef.current = null;
      await teardown().catch(() => {});
    }
    const screenStream = screenStreamRef.current;
    if (screenStream) {
      screenStream.getTracks().forEach((t) => {
        try {
          t.onended = null;
          t.stop();
        } catch {}
      });
      screenStreamRef.current = null;
    }
    if (screenTrackRef.current) {
      try {
        screenTrackRef.current.onended = null;
        screenTrackRef.current.stop();
      } catch {}
      screenTrackRef.current = null;
    }
    setScreenSharing(false);
    setSpotlightId((prev) => (prev === "__self_screen__" ? null : prev));
    setIsSelfPrimary(false);
    if (active) {
      emit("call:media-state", { id: active._id, screen: false }).catch(
        () => {},
      );
    }

    let camTrack =
      prevCamTrackRef.current?.readyState === "live"
        ? prevCamTrackRef.current
        : local.current
            ?.getVideoTracks()
            .find((t) => t.readyState === "live") || null;
    prevCamTrackRef.current = null;
    const shouldRestoreCamera = restoreCameraAfterShareRef.current;
    restoreCameraAfterShareRef.current = false;

    if (
      !camTrack &&
      shouldRestoreCamera &&
      active &&
      active.status === "answered" &&
      active.type === "video"
    ) {
      try {
        const videoStream = await acquireMedia({
          video: {
            facingMode: facingModeRef.current || "user",
            width: { ideal: 1280 },
            height: { ideal: 720 },
            frameRate: { ideal: 30, max: 30 },
          },
        }).catch(() =>
          acquireMedia({
            video: { facingMode: facingModeRef.current || "user" },
          }),
        );
        const restored = videoStream?.getVideoTracks?.()[0];
        if (restored && current.current?._id === active._id) {
          let localStream = local.current;
          if (localStream) {
            localStream.getVideoTracks().forEach((t) => {
              t.stop();
              localStream.removeTrack(t);
            });
            localStream.addTrack(restored);
          } else {
            localStream = new MediaStream([restored]);
            local.current = localStream;
          }
          setStream(new MediaStream(localStream.getTracks()));
          cameraRef.current = true;
          setCamera(true);
          camTrack = restored;
          emit("call:media-state", { id: active._id, camera: true }).catch(
            () => {},
          );
        } else {
          videoStream?.getTracks?.().forEach((t) => t.stop());
        }
      } catch {}
    }

    const peerEntries = [...peersRef.current.entries()].filter(
      ([key]) => !(active?.group && key === "__primary__"),
    );
    if (
      pc.current &&
      !peerEntries.some(([, c]) => c === pc.current)
    ) {
      peerEntries.push([active?.group ? active.peer?._id || "" : "", pc.current]);
    }
    for (const [peerId, conn] of peerEntries) {
      if (!conn || conn.connectionState === "closed") continue;
      try {
        const videoTransceiver = conn
          .getTransceivers?.()
          .find(
            (t) =>
              t.sender?.track?.kind === "video" ||
              t.receiver?.track?.kind === "video",
          );
        const sender =
          videoTransceiver?.sender ||
          conn.getSenders().find((s) => s.track?.kind === "video");
        if (sender) {
          if (conn.signalingState === "have-local-offer") {
            try {
              await conn.setLocalDescription({ type: "rollback" });
            } catch {}
          }
          if (camTrack) {
            if (videoTransceiver) videoTransceiver.direction = "sendrecv";
            await sender.replaceTrack(camTrack);
            try {
              if (local.current) sender.setStreams?.(local.current);
            } catch {}
            await tuneVideoSender(sender, false);
          } else {
            await sender.replaceTrack(null);
            if (videoTransceiver) videoTransceiver.direction = "recvonly";
          }
          if (active && active.status === "answered") {
            const offer = await conn.createOffer();
            await conn.setLocalDescription(offer);
            await emit("call:offer", {
              id: active._id,
              ...(active.group && peerId ? { target: peerId } : {}),
              signal: { type: offer.type, sdp: offer.sdp },
            });
          }
        }
      } catch {}
    }

    if (!camTrack && active && active.type === "video") {
      cameraRef.current = false;
      setCamera(false);
      update({ ...active, type: "voice" });
    }
    store.dispatch(toast("Screen sharing stopped"));
  }
  async function acquireNativeAndroidScreenStream(withAudio = false) {
    const plugin = window.Capacitor?.Plugins?.ScreenShare;
    if (!plugin) return null;

    const canvas = document.createElement("canvas");
    canvas.width = 720;
    canvas.height = 1280;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Unable to initialize screen canvas");

    ctx.fillStyle = "#0e0907";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    let active = true;
    let drawing = false;
    let frameHandle = null;
    let audioHandle = null;
    let stopHandle = null;
    let errorHandle = null;
    let keepAliveTimer = null;
    let lastDrawnAt = Date.now();
    let pcmCtx = null;
    let keepOsc = null;
    let shareGain = null;
    let nextAudioAt = 0;
    nativeScreenStoppedRef.current = false;

    if (withAudio && window.AudioContext) {
      try {
        pcmCtx = new AudioContext();
        if (pcmCtx.state === "suspended") await pcmCtx.resume().catch(() => {});
        const dest = pcmCtx.createMediaStreamDestination();

        keepOsc = pcmCtx.createOscillator();
        const keepGain = pcmCtx.createGain();
        keepOsc.frequency.value = 20;
        keepGain.gain.value = 0.00001;
        keepOsc.connect(keepGain);
        keepGain.connect(dest);
        keepOsc.start();

        shareGain = pcmCtx.createGain();
        shareGain.gain.value = 1.4;
        shareGain.connect(dest);

        const micTrack =
          prevMicTrackRef.current ||
          local.current?.getAudioTracks().find((t) => t.readyState === "live") ||
          null;
        if (micTrack) {
          prevMicTrackRef.current = micTrack;
          const micSource = pcmCtx.createMediaStreamSource(new MediaStream([micTrack]));
          micSource.connect(dest);
        }
        const mixedTrack = dest.stream.getAudioTracks()[0];
        if (mixedTrack) {
          await replaceCallAudioTrack(mixedTrack);
          screenAudioCleanupRef.current = async () => {
            const origMic = prevMicTrackRef.current;
            prevMicTrackRef.current = null;
            if (origMic && origMic.readyState === "live") {
              await replaceCallAudioTrack(origMic);
            }
          };
        }
        audioHandle = await plugin.addListener("screenAudio", (payload) => {
          if (!active || !pcmCtx || !payload?.pcm16) return;
          try {
            if (pcmCtx.state === "suspended") {
              pcmCtx.resume().catch(() => {});
            }
            const bin = atob(payload.pcm16);
            const sampleCount = Math.floor(bin.length / 2);
            if (!sampleCount) return;
            const rate = Number(payload.sampleRate || 22050);
            const buf = pcmCtx.createBuffer(1, sampleCount, rate);
            const channel = buf.getChannelData(0);
            for (let i = 0; i < sampleCount; i++) {
              const lo = bin.charCodeAt(i * 2);
              const hi = bin.charCodeAt(i * 2 + 1);
              let sample = (hi << 8) | lo;
              if (sample >= 0x8000) sample -= 0x10000;
              channel[i] = sample / 32768;
            }
            const src = pcmCtx.createBufferSource();
            src.buffer = buf;
            src.connect(shareGain || dest);
            const now = pcmCtx.currentTime;
            if (nextAudioAt < now || nextAudioAt - now > 0.35) {
              nextAudioAt = now + 0.025;
            }
            src.start(nextAudioAt);
            nextAudioAt += buf.duration;
          } catch {}
        });
      } catch {
        pcmCtx?.close().catch(() => {});
        pcmCtx = null;
      }
    }

    const canCreateBitmap = typeof window.createImageBitmap === "function";
    const drawFrame = (dataUrl, w, h) => {
      if (!active || !dataUrl || drawing) return;
      drawing = true;
      const paint = (source, sw, sh) => {
        if (active) {
          const nextW = w || sw || 720;
          const nextH = h || sh || 1280;
          if (canvas.width !== nextW || canvas.height !== nextH) {
            canvas.width = nextW;
            canvas.height = nextH;
          }
          ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
          lastDrawnAt = Date.now();
        }
      };
      if (canCreateBitmap) {
        const commaIdx = dataUrl.indexOf(",");
        const rawB64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
        try {
          const bin = atob(rawB64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          window
            .createImageBitmap(new Blob([bytes], { type: "image/jpeg" }))
            .then((bmp) => {
              paint(bmp, bmp.width, bmp.height);
              bmp.close?.();
            })
            .catch(() => {})
            .finally(() => {
              drawing = false;
            });
          return;
        } catch {}
      }
      const img = new Image();
      img.onload = () => {
        paint(img, img.naturalWidth, img.naturalHeight);
        drawing = false;
      };
      img.onerror = () => {
        drawing = false;
      };
      img.src = dataUrl;
    };

    const cleanupBridge = async (notifySystem = true) => {
      if (!active) return;
      active = false;
      if (keepAliveTimer) {
        clearInterval(keepAliveTimer);
        keepAliveTimer = null;
      }
      try {
        await frameHandle?.remove?.();
      } catch {}
      try {
        await audioHandle?.remove?.();
      } catch {}
      try {
        await stopHandle?.remove?.();
      } catch {}
      try {
        await errorHandle?.remove?.();
      } catch {}
      frameHandle = null;
      audioHandle = null;
      stopHandle = null;
      errorHandle = null;
      try {
        keepOsc?.stop?.();
      } catch {}
      keepOsc = null;
      if (pcmCtx) {
        pcmCtx.close().catch(() => {});
        pcmCtx = null;
      }
      if (notifySystem) {
        try {
          await plugin.stop();
        } catch {}
      }
    };

    frameHandle = await plugin.addListener("screenFrame", (payload) => {
      drawFrame(payload?.dataUrl, payload?.width, payload?.height);
    });
    stopHandle = await plugin.addListener("screenStopped", () => {
      if (!active || nativeScreenStoppedRef.current) return;
      nativeScreenStoppedRef.current = true;
      cleanupBridge(false)
        .then(() => stopScreenShare())
        .catch(() => {})
        .finally(() => {
          nativeScreenStoppedRef.current = false;
        });
    });
    errorHandle = await plugin.addListener("screenError", (payload) => {
      if (payload?.message) {
        store.dispatch(toast(payload.message));
      }
    });

    try {
      await plugin.start({ shareAudio: Boolean(withAudio) });
    } catch (err) {
      await cleanupBridge(false);
      throw err;
    }

    if (typeof canvas.captureStream !== "function") {
      await cleanupBridge(true);
      throw new Error("Screen capture stream is unavailable on this WebView");
    }

    // Re-paint 1px corner cleanly every 350ms on static screens so WebView captureStream keeps pushing live WebRTC frames
    ctx.fillStyle = "#0e0907";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    keepAliveTimer = setInterval(() => {
      if (!active || drawing || Date.now() - lastDrawnAt < 320) return;
      try {
        ctx.fillStyle = "rgba(14, 9, 7, 0.02)";
        ctx.fillRect(0, 0, 1, 1);
      } catch {}
    }, 350);

    const captured = canvas.captureStream(15);
    nativeScreenCleanupRef.current = () => cleanupBridge(true);
    return captured;
  }

  async function startScreenShare(withAudio = false) {
    setScreenMenuOpen(false);
    const active = current.current;
    if (!active || active.otherDevice) return;
    const hasNativeBridge = Boolean(
      window.Capacitor?.isNativePlatform?.() &&
        window.Capacitor?.Plugins?.ScreenShare,
    );
    if (!hasNativeBridge && !navigator.mediaDevices?.getDisplayMedia) {
      const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || "");
      store.dispatch(
        toast(
          !window.isSecureContext
            ? "Screen sharing requires an HTTPS or localhost connection"
            : isMobile
              ? "Screen sharing works in the Keep in Touch Android app (.apk) or desktop browser."
              : "Screen sharing isn't supported in this browser or PWA window",
        ),
      );
      return;
    }
    try {
      let display;
      if (hasNativeBridge) {
        screenPromptingRef.current = true;
        try {
          display = await acquireNativeAndroidScreenStream(withAudio);
        } finally {
          screenPromptingRef.current = false;
    restoreCameraAfterShareRef.current = false;
        }
      } else {
        try {
          display = await navigator.mediaDevices.getDisplayMedia({
            video: { cursor: "always", frameRate: { ideal: 24, max: 30 } },
            audio: withAudio ? { suppressLocalAudioPlayback: false } : false,
            ...(withAudio
              ? { systemAudio: "include", selfBrowserSurface: "include" }
              : {}),
          });
        } catch (firstErr) {
          if (firstErr?.name === "NotAllowedError") throw firstErr;
          try {
            display = await navigator.mediaDevices.getDisplayMedia({
              video: { cursor: "always" },
              audio: Boolean(withAudio),
            });
          } catch (secondErr) {
            if (secondErr?.name === "NotAllowedError") throw secondErr;
            display = await navigator.mediaDevices.getDisplayMedia({
              video: true,
              audio: false,
            });
          }
        }
      }
      const track = display.getVideoTracks()[0];
      if (!track) {
        display.getTracks().forEach((t) => t.stop());
        store.dispatch(toast("No screen video track was captured"));
        return;
      }
      try {
        track.contentHint = "detail";
      } catch {}
      screenStreamRef.current = display;
      screenTrackRef.current = track;
      const hadActiveCamera = Boolean(
        cameraRef.current &&
          local.current?.getVideoTracks().some((t) => t.readyState === "live" && t.enabled),
      );
      restoreCameraAfterShareRef.current = hadActiveCamera;
      prevCamTrackRef.current = null;
      // Release hardware camera while sharing screen so Android Camera2 and MediaProjection encoders do not conflict
      if (hasNativeBridge && local.current?.getVideoTracks().length) {
        local.current.getVideoTracks().forEach((t) => {
          try {
            t.stop();
            local.current.removeTrack(t);
          } catch {}
        });
        setStream(new MediaStream(local.current.getTracks()));
      } else {
        prevCamTrackRef.current = hadActiveCamera
          ? local.current?.getVideoTracks().find((t) => t.readyState === "live" && t.enabled) ||
            null
          : null;
      }

      // Replace or add video track on every active peer connection
      const peerEntries = [...peersRef.current.entries()].filter(
        ([key]) => !(active.group && key === "__primary__"),
      );
      if (pc.current && !peerEntries.some(([, c]) => c === pc.current)) {
        peerEntries.push([active.group ? active.peer?._id || "" : "", pc.current]);
      }

      for (const [peerId, conn] of peerEntries) {
        if (!conn || conn.connectionState === "closed") continue;
        try {
          if (conn.signalingState === "have-local-offer") {
            try {
              await conn.setLocalDescription({ type: "rollback" });
            } catch {}
          }
          const videoTransceiver = conn
            .getTransceivers?.()
            .find(
              (t) =>
                t.sender?.track?.kind === "video" ||
                t.receiver?.track?.kind === "video",
            );
          const videoSender =
            videoTransceiver?.sender ||
            conn.getSenders().find((s) => s.track?.kind === "video");
          let activeSender = null;
          if (videoTransceiver) {
            videoTransceiver.direction = "sendrecv";
            await videoTransceiver.sender.replaceTrack(track);
            try {
              videoTransceiver.sender.setStreams?.(display);
            } catch {}
            activeSender = videoTransceiver.sender;
          } else if (videoSender) {
            await videoSender.replaceTrack(track);
            try {
              videoSender.setStreams?.(display);
            } catch {}
            activeSender = videoSender;
          } else {
            activeSender = conn.addTrack(track, display);
          }
          await tuneVideoSender(activeSender, true);
          const offer = await conn.createOffer();
          await conn.setLocalDescription(offer);
          await emit("call:offer", {
            id: active._id,
            ...(active.group && peerId ? { target: peerId } : {}),
            signal: { type: offer.type, sdp: offer.sdp },
          });
        } catch (err) {
          console.warn("Screen share negotiation failed for peer", peerId, err);
        }
      }

      let hasSharedAudio = hasNativeBridge && Boolean(withAudio);
      if (!hasNativeBridge && withAudio) {
        const displayAudio = display.getAudioTracks()[0];
        if (displayAudio) {
          hasSharedAudio = true;
          screenAudioCleanupRef.current = await mixExtraAudioWithMic(
            displayAudio,
          ).catch(() => null);
        } else {
          store.dispatch(
            toast("Screen shared without audio — check 'Also share audio' in picker"),
          );
        }
      }
      track.onended = () => {
        stopScreenShare().catch(() => {});
      };
      setScreenSharing(true);
      setSpotlightId("__self_screen__");
      // Show shared screen on the main stage when voice-only or remote video isn't visible
      if (active.type !== "video" || !hasRemoteVideoTrack || isRemoteCameraOff) {
        setIsSelfPrimary(true);
      }
      emit("call:media-state", { id: active._id, screen: true }).catch(
        () => {},
      );
      if (hasSharedAudio || !withAudio) {
        store.dispatch(toast(withAudio ? "Sharing screen & audio" : "Sharing your screen"));
      }
    } catch (err) {
      if (
        err?.name === "NotAllowedError" ||
        err?.code === "CANCELLED" ||
        /cancel/i.test(err?.message || "")
      ) {
        if (/system|denied|capture/i.test(err?.message || "")) {
          store.dispatch(
            toast("Screen recording permission was denied by the device"),
          );
        }
      } else {
        showError(err);
      }
    }
  }
  async function toggleScreenShare() {
    if (screenSharing) {
      await stopScreenShare();
      return;
    }
    setAudioMenuOpen(false);
    setMoreOpen(false);
    setScreenMenuOpen((open) => !open);
  }
  async function openAddSheet() {
    setMoreOpen(false);
    setAddQuery("");
    setAddOpen(true);
    setAddLoading(true);
    try {
      const [connRes, convRes] = await Promise.allSettled([
        request("get", "/users/connections"),
        request("get", "/chat/conversations"),
      ]);

      const excludedIds = new Set();
    const addExcluded = (value) => {
      const id = value ? String(value) : "";
      if (id) excludedIds.add(id);
    };
    addExcluded(user?._id || user?.id);
    if (!current.current?.group) {
      addExcluded(current.current?.peer?._id || current.current?.peer?.id);
    }
    (current.current?.participants || []).forEach(addExcluded);
    (current.current?.joined || []).forEach(addExcluded);
    (current.current?.ringing || []).forEach(addExcluded);
    remotePeers.forEach((entry) => {
      addExcluded(entry?.id);
      addExcluded(entry?.person?._id || entry?.person?.id);
    });
    if (participantsRef.current?.forEach) {
      participantsRef.current.forEach((person, id) => {
        addExcluded(id);
        addExcluded(person?._id || person?.id);
      });
    }

      const unique = new Map();
      const addCandidate = (person, keyFallback = "") => {
        if (!person || typeof person !== "object") return;
        const uid = String(person._id || person.id || "");
        if (!uid || excludedIds.has(uid)) return;
        const existing = unique.get(uid);
        if (existing) {
          unique.set(uid, {
            ...existing,
            user: {
              ...existing.user,
              ...person,
              online: Boolean(existing.user.online || person.online),
            },
          });
          return;
        }
        unique.set(uid, {
          _id: keyFallback || uid,
          user: person,
        });
      };

      if (connRes.status === "fulfilled") {
        const rows = Array.isArray(connRes.value)
          ? connRes.value
          : Array.isArray(connRes.value?.connections)
            ? connRes.value.connections
            : [];
        rows.forEach((row) => {
          if (row?.state === "accepted" && row.user) {
            addCandidate(row.user, row._id);
          }
        });
      }

      if (convRes.status === "fulfilled") {
        const convs = Array.isArray(convRes.value)
          ? convRes.value
          : Array.isArray(convRes.value?.conversations)
            ? convRes.value.conversations
            : [];
        convs.forEach((conv) => {
          if (conv?.peer) addCandidate(conv.peer, conv._id);
          if (Array.isArray(conv?.members)) {
            conv.members.forEach((member) => {
              addCandidate(member?.user || member);
            });
          }
        });
      }

      const merged = [...unique.values()].sort(
        (a, b) =>
          Number(Boolean(b.user?.online)) - Number(Boolean(a.user?.online)) ||
          String(a.user?.name || "").localeCompare(String(b.user?.name || "")),
      );
      setAddContacts(merged);
    } catch (err) {
      console.warn("Failed to load call contacts:", err);
      setAddContacts([]);
    } finally {
      setAddLoading(false);
    }
  }
  async function toggleCamera() {
    const active = current.current;
    const tracks = (local.current?.getVideoTracks() || []).filter(
      (t) => t.readyState === "live",
    );
    if (!tracks.length) {
      await toggleVideoMode();
      return;
    }
    const nextCamera = !cameraRef.current;
    tracks.forEach((track) => (track.enabled = nextCamera));
    cameraRef.current = nextCamera;
    setCamera(nextCamera);
    if (active?._id && !active.otherDevice) {
      emit("call:media-state", { id: active._id, camera: nextCamera }).catch(
        () => {},
      );
    }
  }
  function cleanup(clearStorage = true) {
    resetPeer();
    releaseWakeLock();
    clearMediaSession();
    exitSystemPip();
    window.Capacitor?.Plugins?.CallBridge?.dismissIncomingCall?.().catch(() => {});
    renegotiatingRef.current = false;
    lastRecoveryRef.current = 0;
    screenPromptingRef.current = false;
    restoreCameraAfterShareRef.current = false;
    if (screenAudioCleanupRef.current) {
      screenAudioCleanupRef.current().catch(() => {});
      screenAudioCleanupRef.current = null;
    }
    prevMicTrackRef.current = null;
    if (nativeScreenCleanupRef.current) {
      nativeScreenCleanupRef.current().catch(() => {});
      nativeScreenCleanupRef.current = null;
    }
    local.current?.getTracks().forEach((track) => track.stop());
    local.current = null;
    screenStreamRef.current?.getTracks().forEach((track) => {
      try {
        track.onended = null;
        track.stop();
      } catch {}
    });
    screenStreamRef.current = null;
    screenTrackRef.current?.stop();
    screenTrackRef.current = null;
    prevCamTrackRef.current = null;
    setScreenSharing(false);
    setScreenMenuOpen(false);
    setIsRemoteScreenSharing(false);
    setIsRemoteCameraOff(false);
    setRemoteScreenIds(new Set());
    setRemoteCameraOffIds(new Set());
    setSpotlightId(null);
    setRemoteScreenHeuristic(false);
    setIsSelfPrimary(false);
    setMoreOpen(false);
    setAudioMenuOpen(false);
    setAddOpen(false);
    setSwitchingMode(false);
    setStream(null);
    setMuted(false);
    setSpeakerOn(false);
    audioRouteRef.current = "earpiece";
    setAudioRoute("earpiece");
    selectedOutputIdRef.current = "";
    setSelectedOutputId("");
    remoteAudioRefs.current = {};
    setCamera(true);
    facingModeRef.current = "user";
    setFacingMode("user");
    setVideoControlsVisible(true);
    setSelfPipPos(null);
    setSelfPipCorner("bottom-right");
    setDuration(0);
    setConnection("Connecting");
    setMinimized(false);
    setDockPos(null);
    earlyAvailability.current = null;
    if (clearStorage) update(null);
    else {
      current.current = null;
      setCall(null);
    }
  }
  async function acquireMedia(constraints) {
    try {
      return await navigator.mediaDevices.getUserMedia(constraints);
    } catch (err) {
      if (err?.name !== "NotReadableError") throw err;
      await new Promise((resolve) => setTimeout(resolve, 150));
      return navigator.mediaDevices.getUserMedia(constraints);
    }
  }
  async function media(type) {
    if (!navigator.mediaDevices?.getUserMedia)
      throw new Error(
        "Microphone or camera access requires a secure (HTTPS or localhost) connection.",
      );
    let captured;
    if (type === "video") {
      try {
        captured = await acquireMedia({
          audio: true,
          video: {
            facingMode: "user",
            width: { ideal: 1280 },
            height: { ideal: 720 },
            frameRate: { ideal: 30, max: 30 },
          },
        }).catch(() =>
          acquireMedia({
            audio: true,
            video: { facingMode: "user" },
          }),
        );
      } catch (err) {
        if (
          ![
            "NotFoundError",
            "NotReadableError",
            "OverconstrainedError",
            "NotAllowedError",
            "AbortError",
          ].includes(err?.name)
        ) {
          throw err;
        }
        captured = await acquireMedia({ audio: true, video: false });
        setCamera(false);
        cameraRef.current = false;
      }
    } else {
      captured = await acquireMedia({ audio: true, video: false });
    }
    if (type === "video" && captured.getVideoTracks().length) {
      const detected = captured.getVideoTracks()[0]?.getSettings?.().facingMode;
      facingModeRef.current =
        detected === "environment" ? "environment" : "user";
    }
    return captured;
  }
  async function getIceServers() {
    const cache = iceCacheRef.current;
    if (cache.servers && Date.now() - cache.at < 5 * 60_000) {
      return cache.servers;
    }
    if (!cache.promise) {
      cache.promise = request("get", "/calls/ice")
        .then((servers) => {
          const list = Array.isArray(servers) && servers.length
            ? servers
            : [{ urls: "stun:stun.l.google.com:19302" }];
          cache.servers = list;
          cache.at = Date.now();
          return list;
        })
        .catch(() => [{ urls: "stun:stun.l.google.com:19302" }])
        .finally(() => {
          cache.promise = null;
        });
    }
    return Promise.race([
      cache.promise,
      new Promise((resolve) =>
        setTimeout(
          () => resolve(cache.servers || [{ urls: "stun:stun.l.google.com:19302" }]),
          1500,
        ),
      ),
    ]);
  }
  async function ensureSocket() {
    if (!navigator.onLine) return false;
    if (socket.connected) return true;
    if (!store.getState().token) await refresh().catch(() => {});
    if (!store.getState().token) return false;
    socket.connect();
    return new Promise((resolve) => {
      if (socket.connected) return resolve(true);
      const timer = setTimeout(() => {
        socket.off("connect", onConnect);
        resolve(socket.connected);
      }, 3500);
      const onConnect = () => {
        clearTimeout(timer);
        resolve(true);
      };
      socket.once("connect", onConnect);
    });
  }
  function setLocalMedia(value) {
    local.current = value;
    setStream(value);
    const hasLiveVideo = Boolean(
      value?.getVideoTracks?.().some((t) => t.readyState === "live" && t.enabled),
    );
    cameraRef.current = hasLiveVideo;
    setCamera(hasLiveVideo);
  }
  async function signalEnd(id, reject = false) {
    const action = reject ? "reject" : "end";
    try {
      if (socket.connected) await emit(`call:${action}`, { id });
      else await request("post", `/calls/${id}/${action}`);
    } catch {
      await request("post", `/calls/${id}/${action}`).catch(() => {});
    }
  }
  async function peer(id, targetPeerId = "") {
    const mapKey = targetPeerId || "__primary__";
    const existing = peersRef.current.get(mapKey);
    if (
      existing &&
      !["closed", "failed"].includes(existing.connectionState) &&
      existing.signalingState !== "closed"
    ) {
      return existing;
    }
    if (existing) {
      try { existing.close(); } catch {}
      peersRef.current.delete(mapKey);
    }
    if (!targetPeerId && pc.current && !["closed", "failed"].includes(pc.current.connectionState)) {
      return pc.current;
    }
    const iceServers = await getIceServers();
    if (current.current?._id !== id) throw new Error("Call has ended");
    const connection = new RTCPeerConnection({ iceServers });
    peersRef.current.set(mapKey, connection);
    if (!targetPeerId || peersRef.current.size === 1) pc.current = connection;

    for (const track of local.current?.getTracks() || []) {
      try {
        const addedSender = connection.addTrack(track, local.current);
        if (track.kind === "video") {
          tuneVideoSender(addedSender, false);
        }
      } catch {}
    }
    if (screenTrackRef.current?.readyState === "live") {
      try {
        const videoTransceiver = connection
          .getTransceivers?.()
          .find(
            (t) =>
              t.sender?.track?.kind === "video" ||
              t.receiver?.track?.kind === "video",
          );
        const sender =
          videoTransceiver?.sender ||
          connection.getSenders().find((s) => s.track?.kind === "video");
        if (sender) {
          if (videoTransceiver) videoTransceiver.direction = "sendrecv";
          sender.replaceTrack(screenTrackRef.current).catch(() => {});
          try {
            sender.setStreams?.(local.current || screenStreamRef.current);
          } catch {}
          tuneVideoSender(sender, true);
        } else {
          const added = connection.addTrack(
            screenTrackRef.current,
            local.current || screenStreamRef.current,
          );
          tuneVideoSender(added, true);
        }
      } catch {}
    }

    connection.ontrack = (event) => {
      const bump = () => setRemoteTrackTick((t) => t + 1);
      event.track?.addEventListener?.("unmute", bump);
      event.track?.addEventListener?.("mute", bump);
      event.track?.addEventListener?.("ended", bump);
      const mergeStream = (prevStream) => {
        const incomingTracks =
          event.streams?.[0]?.getTracks?.() ||
          (event.track ? [event.track] : []);
        const nextTracks = [];
        const seenIds = new Set();
        const incomingKinds = new Set(incomingTracks.map((t) => t.kind));
        for (const t of prevStream?.getTracks?.() || []) {
          if (t.readyState !== "live") continue;
          // Preserve live tracks of other kinds (e.g. audio during screen share), replace older track of incoming kind
          if (!incomingKinds.has(t.kind) && !seenIds.has(t.id)) {
            seenIds.add(t.id);
            nextTracks.push(t);
          }
        }
        for (const t of incomingTracks) {
          if (!seenIds.has(t.id)) {
            seenIds.add(t.id);
            nextTracks.push(t);
          }
        }
        return new MediaStream(nextTracks);
      };
      if (targetPeerId) {
        const merged = mergeStream(remoteStreamsRef.current.get(targetPeerId));
        remoteStreamsRef.current.set(targetPeerId, merged);
        syncRemotePeersState();
      }
      if (!targetPeerId || remoteStreamsRef.current.size <= 1) {
        const nextStream = mergeStream(remote.current);
        remote.current = nextStream;
        setRemoteStream(nextStream);
      }
      bump();
    };
    connection.onicecandidate = (event) => {
      if (event.candidate) {
        emit("call:ice", {
          id,
          ...(targetPeerId ? { target: targetPeerId } : {}),
          signal: event.candidate.toJSON(),
        }).catch(() => {});
      }
    };
    connection.oniceconnectionstatechange = async () => {
      if (current.current?._id !== id) return;
      if (
        connection.iceConnectionState === "failed" &&
        document.visibilityState === "visible" &&
        navigator.onLine &&
        socket.connected &&
        current.current?.status === "answered" &&
        !current.current.otherDevice
      ) {
        try {
          if (typeof connection.restartIce === "function") {
            connection.restartIce();
          }
          const offer = await connection.createOffer({ iceRestart: true });
          await connection.setLocalDescription(offer);
          await emit("call:offer", {
            id,
            ...(targetPeerId ? { target: targetPeerId } : {}),
            signal: { type: offer.type, sdp: offer.sdp },
          });
        } catch {}
      }
    };
    connection.onconnectionstatechange = () => {
      if (current.current?._id !== id) return;
      setConnection(connection.connectionState);
      if (targetPeerId && current.current?.group) {
        if (connection.connectionState === "failed") {
          closePeer(targetPeerId);
        }
        return;
      }
      clearTimeout(disconnectTimer.current);
      if (
        connection.connectionState === "disconnected" ||
        connection.connectionState === "failed"
      ) {
        if (
          connection.connectionState === "failed" &&
          document.visibilityState === "visible" &&
          navigator.onLine &&
          socket.connected &&
          current.current?.status === "answered" &&
          !current.current.otherDevice
        ) {
          renegotiatePeer(current.current).catch(() => {});
        }
        disconnectTimer.current = setTimeout(() => {
          signalEnd(id, false);
          cleanup();
        }, 60000);
      }
    };
    return connection;
  }
  async function flush(connection, targetPeerId = "") {
    const queue = targetPeerId
      ? iceQueuesRef.current.get(targetPeerId) || []
      : candidates.current;
    for (const candidate of queue) {
      try {
        await connection.addIceCandidate(candidate);
      } catch {}
    }
    if (targetPeerId) iceQueuesRef.current.set(targetPeerId, []);
    else candidates.current = [];
  }
  async function ensureLiveMedia(type, expectedId) {
    const cur = local.current;
    const hasAudio = cur
      ?.getAudioTracks()
      .some((track) => track.readyState === "live");
    const hasVideo =
      type !== "video" ||
      cur?.getVideoTracks().some((track) => track.readyState === "live");
    if (hasAudio && hasVideo) return;

    const fresh = await media(type);
    if (current.current?._id !== expectedId) {
      fresh.getTracks().forEach((track) => track.stop());
      return;
    }
    fresh
      .getAudioTracks()
      .forEach((track) => (track.enabled = !mutedRef.current));
    fresh
      .getVideoTracks()
      .forEach((track) => (track.enabled = cameraRef.current));
    if (pc.current) {
      for (const kind of ["audio", "video"]) {
        const nextTrack = fresh.getTracks().find((track) => track.kind === kind);
        const sender = pc.current
          .getSenders()
          .find((item) => item.track?.kind === kind);
        if (nextTrack && sender) await sender.replaceTrack(nextTrack);
      }
    }
    local.current?.getTracks().forEach((track) => track.stop());
    setLocalMedia(fresh);
  }
  async function renegotiatePeer(row, preserveHealthy = true) {
    if (!row || row.status !== "answered" || row.otherDevice) return;
    if (
      preserveHealthy &&
      pc.current &&
      ["connected", "connecting"].includes(pc.current.connectionState)
    ) {
      return;
    }
    if (renegotiatingRef.current) return;
    if (pc.current && Date.now() - lastRecoveryRef.current < 4000) return;
    renegotiatingRef.current = true;
    lastRecoveryRef.current = Date.now();
    try {
      if (!(await ensureSocket())) return;
      if (current.current?._id !== row._id) return;
      const myId = String(user?._id || user?.id || "");
      if (row.group) {
        const targets = (row.joined || [])
          .map(String)
          .filter((pid) => pid && pid !== myId);
        for (const targetPeerId of targets) {
          const old = peersRef.current.get(targetPeerId);
          if (old && ["connected", "connecting"].includes(old.connectionState) && preserveHealthy) {
            continue;
          }
          if (old) {
            try { old.close(); } catch {}
            peersRef.current.delete(targetPeerId);
          }
          if (row.direction === "outgoing" || String(row.caller) === myId) {
            const conn = await peer(row._id, targetPeerId);
            const offer = await conn.createOffer();
            await conn.setLocalDescription(offer);
            await emit("call:offer", {
              id: row._id,
              target: targetPeerId,
              signal: { type: offer.type, sdp: offer.sdp },
            });
          } else {
            await emit("call:rejoin", { id: row._id, target: targetPeerId });
          }
        }
        return;
      }
      resetPeer();
      const conn = await peer(row._id);
      if (current.current?._id !== row._id) return;
      if (row.direction === "outgoing") {
        const offer = await conn.createOffer();
        await conn.setLocalDescription(offer);
        await emit("call:offer", {
          id: row._id,
          signal: { type: offer.type, sdp: offer.sdp },
        });
      } else {
        await emit("call:rejoin", { id: row._id });
      }
    } finally {
      renegotiatingRef.current = false;
    }
  }
  async function start(conversation, type, person) {
    if (current.current) { showError(new Error("You're already on a call.")); return; }
    if (busy.current) return;
    unlockCallAudio().then(setAudioReady).catch(() => {});
    busy.current = true;
    setWorking(true);
    try {
      if (!(await ensureSocket())) {
        playCallTone("unavailable", preferences);
        showError(new Error("You're not connected. Try again when you're online."));
        return;
      }
      const value = await media(type);
      if (current.current) { value.getTracks().forEach(track => track.stop()); return; }
      setLocalMedia(value);
      const row = await emit("call:start", { conversation, type }).catch(
        async (err) => {
          if (
            !["Session expired", "Unauthorized", "Connection unavailable"].includes(
              err?.message,
            )
          )
            throw err;
          await refresh().catch(() => {});
          if (!(await ensureSocket())) throw err;
          return emit("call:start", { conversation, type });
        },
      );
      const reachable = earlyAvailability.current?.id === row._id ? earlyAvailability.current.reachable : row.recipientReachable;
      setMinimized(false);
      update({ ...row, peer: person, direction: "outgoing", recipientReachable: reachable });
    } catch (err) {
      cleanup();
      showError(err);
    } finally {
      busy.current = false;
      setWorking(false);
    }
  }
  async function accept() {
    const row = current.current;
    if (!row || row.status !== "ringing" || busy.current) return;
    window.Capacitor?.Plugins?.CallBridge?.dismissIncomingCall?.().catch(() => {});
    unlockCallAudio().then(setAudioReady).catch(() => {});
    busy.current = true;
    setWorking(true);
    try {
      if (!(await ensureSocket()))
        throw new Error("You're not connected. Try again when you're online.");
      const value = await media(row.type);
      if (current.current?._id !== row._id) { value.getTracks().forEach(track => track.stop()); return; }
      setLocalMedia(value);
      const myId = String(user?._id || user?.id || "");
      if (row.group) {
        if (row.caller && String(row.caller) !== myId) {
          await peer(row._id, String(row.caller));
        } else {
          await getIceServers();
        }
      } else {
        await peer(row._id);
      }
      if (current.current?._id !== row._id) return;
      const accepted = await emit("call:accept", { id: row._id }).catch(
        async (err) => {
          if (
            !["Session expired", "Unauthorized", "Connection unavailable"].includes(
              err?.message,
            )
          )
            throw err;
          await refresh().catch(() => {});
          if (!(await ensureSocket())) throw err;
          return emit("call:accept", { id: row._id });
        },
      );
      if (current.current?._id === row._id) update({ ...current.current, ...accepted });
    } catch (err) {
      if (current.current?._id === row._id) {
        showError(err);
        emit("call:reject", { id: row._id }).catch(() => {});
        cleanup();
      }
    } finally {
      busy.current = false;
      setWorking(false);
    }
  }
  async function join(activeCall, conversation) {
    if (!activeCall?._id) return;
    if (current.current?._id === activeCall._id) {
      setMinimized(false);
      return;
    }
    if (current.current) {
      showError(new Error("You're already on a call."));
      return;
    }
    if (busy.current) return;
    unlockCallAudio().then(setAudioReady).catch(() => {});
    busy.current = true;
    setWorking(true);
    try {
      if (!(await ensureSocket())) {
        throw new Error("You're not connected. Try again when you're online.");
      }
      const value = await media(activeCall.type);
      if (current.current) {
        value.getTracks().forEach((track) => track.stop());
        return;
      }
      setLocalMedia(value);
      await getIceServers();
      const joinedRow = await emit("call:join", { id: activeCall._id }).catch(
        async (err) => {
          if (
            !["Session expired", "Unauthorized", "Connection unavailable"].includes(
              err?.message,
            )
          )
            throw err;
          await refresh().catch(() => {});
          if (!(await ensureSocket())) throw err;
          return emit("call:join", { id: activeCall._id });
        },
      );
      (joinedRow.participantProfiles || []).forEach((p) => {
        const pid = String(p?._id || p?.id || "");
        if (pid) participantsRef.current.set(pid, p);
      });
      setMinimized(false);
      update({
        ...joinedRow,
        group: true,
        direction: "incoming",
        conversationName: conversation?.name || joinedRow.conversationName,
        peer: {
          _id: conversation?._id || joinedRow.conversation,
          name: conversation?.name || joinedRow.conversationName || "Group call",
          avatar: conversation?.avatar,
          group: true,
        },
      });
    } catch (err) {
      cleanup();
      showError(err);
    } finally {
      busy.current = false;
      setWorking(false);
    }
  }
  async function inviteToCall(person) {
    const active = current.current;
    const targetId = String(person?._id || person?.id || "");
    if (!active?._id || !targetId) return;
    try {
      if (!(await ensureSocket())) {
        throw new Error("You're not connected. Try again when you're online.");
      }
      participantsRef.current.set(targetId, person);
      const updated = await emit("call:invite", {
        id: active._id,
        target: targetId,
      });
      update({ ...active, ...updated, group: true });
      store.dispatch(toast(`Ringing ${person.name || "contact"}…`));
    } catch (err) {
      showError(err);
    }
  }
  function open() {
    if (current.current) setMinimized(false);
  }
  async function end(reject = false) {
    const row = current.current;
    if (!row) return;
    cleanup();
    await signalEnd(row._id, reject);
  }
  useEffect(() => {
    if (!user) return;
    let staleTimer;
    const clearStale = () => {
      clearTimeout(staleTimer);
      restored.current = true;
    };
    const scheduleStaleCheck = () => {
      clearTimeout(staleTimer);
      if (current.current && !restored.current) {
        staleTimer = setTimeout(() => {
          if (current.current && !restored.current) cleanup();
        }, 4000);
      }
    };
    const incoming = (row) => {
      clearStale();
      if (!current.current) {
        setMinimized(false);
        update({ ...row, status: "ringing", direction: "incoming" });
        if (document.hidden && !hasActivePushSubscription()) {
          showLocalNotification(
            `Incoming ${row.type} call from ${row.peer?.name || "Your contact"}`,
            {
              body: "Tap to answer",
              tag: "kit-call",
              renotify: true,
              requireInteraction: true,
              data: { link: `/app/chats/${row.conversation}` },
            },
          );
        }
      }
      if (
        current.current?._id === row._id &&
        !current.current.otherDevice &&
        !row.group &&
        row.status === "ringing"
      )
        emit("call:alerting", { id: row._id }).catch(() => {});
    };
    const restore = async (row) => {
      clearStale();
      graceUntilRef.current = Date.now() + 5000;
      (row.participantProfiles || []).forEach((p) => {
        const pid = String(p?._id || p?.id || "");
        if (pid) participantsRef.current.set(pid, p);
      });
      if (row.status === "answered") answerPlayed.current = row._id;
      update(row);
      try {
        await ensureLiveMedia(row.type, row._id);
        if (current.current?._id !== row._id) return;
        if (row.status === "answered") {
          await renegotiatePeer(row, false);
        }
      } catch (err) {
        showError(err);
      }
    };
    const otherDevice = (row) => {
      clearStale();
      answerPlayed.current = row._id;
      resetPeer();
      local.current?.getTracks().forEach((track) => track.stop());
      local.current = null;
      setStream(null);
      setMinimized(true);
      update({ ...row, direction: "incoming", otherDevice: true });
    };
    const rejoin = async ({ id, from }) => {
      const active = current.current;
      if (!active || active._id !== id) return;
      const targetPeerId = active.group && from ? String(from) : "";
      if (!targetPeerId && active.direction !== "outgoing") return;
      try {
        if (targetPeerId) {
          const old = peersRef.current.get(targetPeerId);
          if (old) {
            try { old.close(); } catch {}
            peersRef.current.delete(targetPeerId);
          }
          const conn = await peer(id, targetPeerId);
          const offer = await conn.createOffer();
          await conn.setLocalDescription(offer);
          await emit("call:offer", {
            id,
            target: targetPeerId,
            signal: { type: offer.type, sdp: offer.sdp },
          });
          return;
        }
        resetPeer();
        const conn = await peer(id);
        const offer = await conn.createOffer();
        await conn.setLocalDescription(offer);
        await emit("call:offer", {
          id,
          signal: { type: offer.type, sdp: offer.sdp },
        });
      } catch (err) {
        if (!targetPeerId) showError(err);
      }
    };
    const availability = (row) => {
      if (current.current?._id === row.id && current.current.status === "ringing") update({ ...current.current, recipientReachable: row.reachable });
      else if (!current.current) earlyAvailability.current = row;
    };
    const accepted = async (row) => {
      const active = current.current;
      if (!active || active._id !== row._id) return;
      update({ ...active, ...row });
      if (active.direction !== "outgoing") return;
      const myId = String(user?._id || user?.id || "");
      if (row.group || active.group) {
        const targets = [
          ...new Set(
            [
              ...(row.joined || []).map(String),
              ...(row.acceptedBy ? [String(row.acceptedBy)] : []),
            ].filter((pid) => pid && pid !== myId),
          ),
        ];
        if (!targets.length) return;
        let sentCount = 0;
        let lastErr = null;
        for (const targetPeerId of targets) {
          try {
            const connection = await peer(row._id, targetPeerId);
            const offer = await connection.createOffer();
            await connection.setLocalDescription(offer);
            await emit("call:offer", {
              id: row._id,
              target: targetPeerId,
              signal: { type: offer.type, sdp: offer.sdp },
            });
            sentCount += 1;
          } catch (err) {
            lastErr = err;
          }
        }
        if (!sentCount && lastErr && current.current?._id === row._id) {
          showError(lastErr);
          end();
        }
        return;
      }
      try {
        const connection = await peer(row._id);
        const offer = await connection.createOffer();
        await connection.setLocalDescription(offer);
        await emit("call:offer", {
          id: row._id,
          signal: { type: offer.type, sdp: offer.sdp },
        });
      } catch (err) {
        if (current.current?._id === row._id) { showError(err); end(); }
      }
    };
    const participantJoined = async (row) => {
      const active = current.current;
      if (!active || active._id !== row._id || active.otherDevice) return;
      const joinedId = String(row.user || row.peer?._id || "");
      if (!joinedId || joinedId === String(user?._id || "")) return;
      if (row.peer) participantsRef.current.set(joinedId, row.peer);
      try {
        const conn = await peer(row._id, joinedId);
        const offer = await conn.createOffer();
        await conn.setLocalDescription(offer);
        await emit("call:offer", {
          id: row._id,
          target: joinedId,
          signal: { type: offer.type, sdp: offer.sdp },
        });
        if (screenTrackRef.current?.readyState === "live") {
          emit("call:media-state", { id: row._id, screen: true }).catch(
            () => {},
          );
        }
      } catch {}
    };
    const participantLeft = (row) => {
      const active = current.current;
      if (!active || active._id !== row._id) return;
      const leftId = String(row.user || "");
      if (leftId) closePeer(leftId);
    };
    const offer = async ({ id, from, signal }) => {
      const active = current.current;
      if (!active || active._id !== id || active.otherDevice) return;
      const targetPeerId = active.group && from ? String(from) : "";
      const myId = String(user?._id || user?.id || "");
      try {
        const mapKey = targetPeerId || "__primary__";
        // Reuse existing 1:1 connection for mid-call renegotiations (e.g., voice -> screen share)
        const canReusePrimary =
          !targetPeerId &&
          !active.group &&
          pc.current &&
          pc.current.connectionState !== "closed" &&
          pc.current.connectionState !== "failed" &&
          pc.current.signalingState !== "closed";
        if (!targetPeerId && pc.current && !active.group && !canReusePrimary) {
          resetPeer();
        }
        let connection = await peer(id, targetPeerId);
        if (connection.signalingState === "have-local-offer") {
          const polite = targetPeerId
            ? myId < targetPeerId
            : active.direction !== "outgoing";
          if (!polite) return;
          try {
            await connection.setLocalDescription({ type: "rollback" });
          } catch {}
        }
        if (
          connection.signalingState !== "stable" &&
          connection.signalingState !== "closed"
        ) {
          if (targetPeerId) {
            try { connection.close(); } catch {}
            peersRef.current.delete(targetPeerId);
            connection = await peer(id, targetPeerId);
          } else {
            resetPeer();
            connection = await peer(id, targetPeerId);
          }
        }
        try {
          await connection.setRemoteDescription(signal);
        } catch (sdpErr) {
          const msg = String(sdpErr?.message || sdpErr || "");
          if (
            !/m-lines|order of|InvalidAccessError|InvalidStateError|OperationError/i.test(
              msg,
            )
          ) {
            throw sdpErr;
          }
          if (targetPeerId) {
            try {
              connection.close();
            } catch {}
            peersRef.current.delete(targetPeerId);
            connection = await peer(id, targetPeerId);
          } else {
            resetPeer();
            connection = await peer(id, targetPeerId);
          }
          await connection.setRemoteDescription(signal);
        }
        await flush(connection, targetPeerId);
        syncConnectionReceivers(connection, targetPeerId);
        const answer = await connection.createAnswer();
        await connection.setLocalDescription(answer);
        await emit("call:answer", {
          id,
          ...(targetPeerId ? { target: targetPeerId } : {}),
          signal: { type: answer.type, sdp: answer.sdp },
        });
        if (!peersRef.current.has(mapKey)) {
          peersRef.current.set(mapKey, connection);
        }
        if (screenTrackRef.current?.readyState === "live") {
          emit("call:media-state", { id, screen: true }).catch(() => {});
        }
      } catch (err) {
        if (!targetPeerId) {
          showError(err);
          end();
        }
      }
    };
    const answer = async ({ id, from, signal }) => {
      const active = current.current;
      if (!active || active._id !== id || active.otherDevice) return;
      const targetPeerId = active.group && from ? String(from) : "";
      const connection = targetPeerId
        ? peersRef.current.get(targetPeerId)
        : pc.current;
      if (
        !connection ||
        signal?.type !== "answer" ||
        connection.signalingState !== "have-local-offer" ||
        applyingAnswers.current.has(connection)
      ) return;
      applyingAnswers.current.add(connection);
      try {
        await connection.setRemoteDescription(signal);
        await flush(connection, targetPeerId);
        syncConnectionReceivers(connection, targetPeerId);
      } catch (err) {
        const msg = String(err?.message || err || "");
        if (
          /m-lines|order of|InvalidAccessError|InvalidStateError|OperationError/i.test(
            msg,
          ) &&
          current.current?._id === id
        ) {
          renegotiatePeer(current.current, false).catch(() => {});
          return;
        }
        if (!targetPeerId && pc.current === connection && current.current?._id === id) {
          showError(err);
          end();
        }
      } finally {
        applyingAnswers.current.delete(connection);
      }
    };
    const ice = async ({ id, from, signal }) => {
      const active = current.current;
      if (!active || active._id !== id || active.otherDevice) return;
      const targetPeerId = active.group && from ? String(from) : "";
      const connection = targetPeerId
        ? peersRef.current.get(targetPeerId)
        : pc.current;
      try {
        if (connection?.remoteDescription) {
          await connection.addIceCandidate(signal);
        } else if (targetPeerId) {
          const list = iceQueuesRef.current.get(targetPeerId) || [];
          list.push(signal);
          iceQueuesRef.current.set(targetPeerId, list);
        } else {
          candidates.current.push(signal);
        }
      } catch {}
    };
    const mediaState = (row) => {
      const active = current.current;
      if (!active || active._id !== row?.id) return;
      const fromId = String(row?.from || "");
      if (fromId === String(user?._id || user?.id || "")) {
        return;
      }
      if (typeof row?.camera === "boolean") {
        setIsRemoteCameraOff(!row.camera);
        if (fromId) {
          setRemoteCameraOffIds((prev) => {
            const next = new Set(prev);
            if (!row.camera) next.add(fromId);
            else next.delete(fromId);
            return next;
          });
        }
      }
      if (typeof row?.screen === "boolean") {
        setIsRemoteScreenSharing(row.screen);
        if (fromId) {
          setRemoteScreenIds((prev) => {
            const next = new Set(prev);
            if (row.screen) next.add(fromId);
            else next.delete(fromId);
            return next;
          });
        }
        if (row.screen && fromId) {
          setSpotlightId(fromId);
        } else if (!row.screen) {
          setRemoteScreenHeuristic(false);
          setSpotlightId((prev) => (prev === fromId ? null : prev));
        }
      }
    };
    const participantsUpdated = (row) => {
      const active = current.current;
      if (!active || active._id !== row?._id) return;
      (row.participantProfiles || []).forEach((p) => {
        const pid = String(p?._id || p?.id || "");
        if (pid) participantsRef.current.set(pid, p);
      });
      update({ ...active, ...row });
    };
    const ended = (row) => {
      clearStale();
      if (current.current?._id === row._id) cleanup();
    };
    if (socket.connected) scheduleStaleCheck();
    const bindings = {
      connect: scheduleStaleCheck,
      "call:incoming": incoming,
      "call:restore": restore,
      "call:other-device": otherDevice,
      "call:rejoin": rejoin,
      "call:availability": availability,
      "call:accepted": accepted,
      "call:participant-joined": participantJoined,
      "call:participant-left": participantLeft,
      "call:participants": participantsUpdated,
      "call:media-state": mediaState,
      "call:offer": offer,
      "call:answer": answer,
      "call:ice": ice,
      "call:end": ended,
    };
    for (const [event, handler] of Object.entries(bindings))
      socket.on(event, handler);
    return () => {
      clearTimeout(staleTimer);
      for (const [event, handler] of Object.entries(bindings))
        socket.off(event, handler);
      cleanup(false);
    };
  }, [user?._id]);
  useEffect(() => {
    const unlock = () => { if (user) unlockCallAudio().then(setAudioReady).catch(() => {}); };
    if (user?._id) getIceServers().catch(() => {});
    const updateOnline = () => setOnline(navigator.onLine);
    const updateSignaling = () => setSignalingOnline(socket.connected);
    document.addEventListener("pointerdown", unlock);
    document.addEventListener("keydown", unlock);
    window.addEventListener("online", updateOnline);
    window.addEventListener("offline", updateOnline);
    socket.on("connect", updateSignaling);
    socket.on("disconnect", updateSignaling);
    return () => {
      document.removeEventListener("pointerdown", unlock);
      document.removeEventListener("keydown", unlock);
      window.removeEventListener("online", updateOnline);
      window.removeEventListener("offline", updateOnline);
      socket.off("connect", updateSignaling);
      socket.off("disconnect", updateSignaling);
    };
  }, [user?._id]);
  const canSignal = online && signalingOnline;
  const ringingTone = call?.otherDevice ? null : call?.status === "ringing" ? !canSignal ? "unavailable" : call.direction === "incoming" ? "incoming" : call.recipientReachable !== false ? "ringback" : "unavailable" : null;
  const connectionLost =
    !call?.otherDevice &&
    call?.status === "answered" &&
    (!online || ["disconnected", "failed"].includes(connection));
  useEffect(() => {
    const tone =
      ringingTone ||
      (connectionLost && Date.now() > graceUntilRef.current
        ? "unavailable"
        : null);
    if (!tone) return;
    return playCallTone(tone, preferencesRef.current, Boolean(ringingTone));
  }, [ringingTone, connectionLost, call?._id, preferences.ringtone, preferences.ringtoneVolume, preferences.callTones]);
  useEffect(() => {
    if (call?.otherDevice || call?.status !== "answered" || answerPlayed.current === call._id) return;
    answerPlayed.current = call._id;
    return playCallTone("connected", preferencesRef.current);
  }, [call?._id, call?.status, call?.otherDevice]);
  useEffect(() => {
    if (call?.status !== "ringing") return;
    const remaining = Math.max(5000, Math.min(40000, 40000 - (Date.now() - new Date(call.createdAt))));
    const timeout = setTimeout(() => { if (current.current?._id === call._id && current.current.status === "ringing") cleanup(); }, remaining);
    return () => clearTimeout(timeout);
  }, [call?._id, call?.status]);
  useEffect(() => {
    if (localVideo.current) localVideo.current.srcObject = stream;
  }, [stream, call?.status, minimized]);
  useEffect(() => {
    const el = remoteVideo.current;
    if (el) {
      if (el.srcObject !== remoteStream) el.srcObject = remoteStream;
      if (el.dataset?.kitKeepMuted !== "true") {
        el.muted = false;
        el.volume = 1;
        if (selectedOutputIdRef.current && typeof el.setSinkId === "function") {
          el.setSinkId(selectedOutputIdRef.current).catch(() => {});
        }
      }
      if (remoteStream) el.play?.().catch(() => {});
      const keepPlaying = () => el.play?.().catch(() => {});
      el.addEventListener("leavepictureinpicture", keepPlaying);
      return () => el.removeEventListener("leavepictureinpicture", keepPlaying);
    }
  }, [remoteStream, call?.status, minimized]);
  useEffect(() => {
    refreshAudioOutputs();
    const md = navigator.mediaDevices;
    if (!md?.addEventListener) return;
    const onDeviceChange = () => {
      refreshAudioOutputs().then((outputs) => {
        setAudioRoute((currentRoute) => {
          if (currentRoute === "earpiece" || currentRoute === "speaker") {
            return currentRoute;
          }
          const stillPresent = outputs.some((d) => d.deviceId === currentRoute);
          if (!stillPresent) {
            const fallbackId = resolveOutputDeviceId("earpiece", outputs);
            applyAudioOutput(fallbackId);
            return "earpiece";
          }
          return currentRoute;
        });
      });
    };
    md.addEventListener("devicechange", onDeviceChange);
    return () => md.removeEventListener("devicechange", onDeviceChange);
  }, []);
  useEffect(() => {
    if (!audioMenuOpen) return;
    const onDown = (event) => {
      if (!audioMenuRef.current?.contains(event.target)) {
        setAudioMenuOpen(false);
      }
    };
    const onKey = (event) => {
      if (event.key === "Escape") setAudioMenuOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [audioMenuOpen]);
  useEffect(() => {
    if (!moreOpen) return;
    const onDown = (event) => {
      if (!moreMenuRef.current?.contains(event.target)) setMoreOpen(false);
    };
    const onKey = (event) => {
      if (event.key === "Escape") setMoreOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [moreOpen]);
  useEffect(() => {
    if (!addOpen) return;
    const onKey = (event) => {
      if (event.key === "Escape") setAddOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [addOpen]);
  useEffect(() => {
    if (!screenMenuOpen) return;
    const onDown = (event) => {
      if (!screenMenuRef.current?.contains(event.target)) {
        setScreenMenuOpen(false);
      }
    };
    const onKey = (event) => {
      if (event.key === "Escape") setScreenMenuOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [screenMenuOpen]);

  acceptRef.current = accept;
  endRef.current = end;

  useEffect(() => {
    const queueAction = async (action, callId) => {
      if (!action || !callId) return;
      const cid = String(callId);
      const act = String(action).toLowerCase();
      if (act === "decline" || act === "reject") {
        await request("post", `/calls/${cid}/reject`).catch(() => {});
        if (current.current?._id === cid) cleanup();
        return;
      }
      if (
        current.current?._id === cid &&
        current.current?.status === "ringing" &&
        current.current?.direction === "incoming"
      ) {
        acceptRef.current?.();
        return;
      }
      pendingNotifActionRef.current = { action: act, callId: cid, at: Date.now() };
      try {
        await ensureSocket();
        const activeCall = await request("get", "/calls/active").catch(() => null);
        if (activeCall && String(activeCall._id) === cid && activeCall.status === "ringing") {
          pendingNotifActionRef.current = null;
          setMinimized(false);
          update({ ...activeCall, status: "ringing", direction: "incoming" });
          setTimeout(() => acceptRef.current?.(), 40);
        }
      } catch {}
    };

    const pullNativePending = async () => {
      if (window.__kitPendingCallAction) {
        const pending = window.__kitPendingCallAction;
        delete window.__kitPendingCallAction;
        await queueAction(pending.action, pending.callId);
      }
      try {
        const nativePending =
          await window.Capacitor?.Plugins?.CallBridge?.consumePendingCallAction?.();
        if (nativePending?.action && nativePending?.callId) {
          await queueAction(nativePending.action, nativePending.callId);
        }
      } catch {}
    };

    pullNativePending();

    const params = new URLSearchParams(window.location.search);
    const urlAction = params.get("callAction");
    const urlCallId = params.get("callId");
    if (urlAction && urlCallId) {
      queueAction(urlAction, urlCallId);
      params.delete("callAction");
      params.delete("callId");
      const clean = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ""}`;
      window.history.replaceState(null, "", clean);
    }

    const onCallAction = (event) => {
      const detail = event?.detail;
      if (detail?.action && detail?.callId) {
        delete window.__kitPendingCallAction;
        queueAction(detail.action, detail.callId);
      }
    };
    const onSwMessage = (event) => {
      if (event?.data?.type === "CALL_NOTIFICATION_ACTION") {
        queueAction(event.data.action, event.data.callId);
      }
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") pullNativePending();
    };
    window.addEventListener("kit-call-action", onCallAction);
    document.addEventListener("visibilitychange", onVisible);
    socket.on("connect", pullNativePending);
    navigator.serviceWorker?.addEventListener?.("message", onSwMessage);
    return () => {
      window.removeEventListener("kit-call-action", onCallAction);
      document.removeEventListener("visibilitychange", onVisible);
      socket.off("connect", pullNativePending);
      navigator.serviceWorker?.removeEventListener?.("message", onSwMessage);
    };
  }, []);

  useEffect(() => {
    const pending = pendingNotifActionRef.current;
    if (!pending) return;
    if (Date.now() - pending.at > 45_000) {
      pendingNotifActionRef.current = null;
      return;
    }
    if (
      call?._id === pending.callId &&
      call?.status === "ringing" &&
      call?.direction === "incoming"
    ) {
      const act = pending.action;
      pendingNotifActionRef.current = null;
      if (act === "answer" || act === "accept") {
        acceptRef.current?.();
      } else if (act === "decline" || act === "reject") {
        endRef.current?.(true);
      }
    }
  }, [call?._id, call?.status, call?.direction]);

  useEffect(() => {
    const audioEl = pipAudioRef.current;
    if (!audioEl) return;
    if (audioEl.srcObject !== remoteStream) audioEl.srcObject = remoteStream;
    audioEl.muted = false;
    audioEl.volume = 1;
    if (selectedOutputIdRef.current && typeof audioEl.setSinkId === "function") {
      audioEl.setSinkId(selectedOutputIdRef.current).catch(() => {});
    }
    if (remoteStream) audioEl.play?.().catch(() => {});
  }, [remoteStream, minimized, call?.status, selectedOutputId]);
  useEffect(() => {
    if (!remoteStream) return;
    const bump = () => setRemoteTrackTick((n) => n + 1);
    const bindTrack = (track) => {
      track.addEventListener("ended", bump);
      track.addEventListener("mute", bump);
      track.addEventListener("unmute", bump);
    };
    const unbindTrack = (track) => {
      track.removeEventListener("ended", bump);
      track.removeEventListener("mute", bump);
      track.removeEventListener("unmute", bump);
    };
    const tracks = remoteStream.getVideoTracks?.() || [];
    tracks.forEach(bindTrack);
    const onAdd = (event) => {
      if (event.track?.kind === "video") bindTrack(event.track);
      bump();
    };
    const onRemove = (event) => {
      if (event.track?.kind === "video") unbindTrack(event.track);
      bump();
    };
    remoteStream.addEventListener?.("addtrack", onAdd);
    remoteStream.addEventListener?.("removetrack", onRemove);
    return () => {
      tracks.forEach(unbindTrack);
      remoteStream.removeEventListener?.("addtrack", onAdd);
      remoteStream.removeEventListener?.("removetrack", onRemove);
    };
  }, [remoteStream]);
  useEffect(() => {
    if (!call || call.otherDevice || call.status !== "answered") {
      clearMediaSession();
      releaseWakeLock();
      return;
    }
    requestWakeLock();
    if ("mediaSession" in navigator) {
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: call.group
            ? call.conversationName || call.peer?.name || "Group call"
            : call.peer?.name || "Your contact",
          artist: `Keep in Touch · ${call.type === "video" ? "Video call" : "Voice call"}`,
          artwork: [{ src: "/icon-192.png", sizes: "192x192", type: "image/png" }],
        });
        navigator.mediaSession.playbackState = "playing";
      } catch {}
      const bindAction = (action, handler) => {
        try {
          navigator.mediaSession.setActionHandler(action, handler);
        } catch {}
      };
      bindAction("hangup", () => end(false));
      bindAction("togglemicrophone", () => toggleMute());
      bindAction("togglecamera", call.type === "video" ? () => toggleCamera() : null);
      bindAction(
        "enterpictureinpicture",
        call.type === "video" ? () => { enterSystemPip(); } : null,
      );
    }
    const handleBackgroundTransition = () => {
      const active = current.current;
      if (!active || active.otherDevice || active.status !== "answered") return;
      if (document.visibilityState === "hidden") {
        releaseWakeLock();
        if (active.type === "video" && !screenPromptingRef.current) {
          enterSystemPip();
        }
        return;
      }
      requestWakeLock();
      exitSystemPip();
      remoteVideo.current?.play?.().catch(() => {});
      if (screenPromptingRef.current) return;
      ensureSocket()
        .then((connected) =>
          connected ? ensureLiveMedia(active.type, active._id) : null,
        )
        .then(() => renegotiatePeer(current.current, true))
        .catch(() => {});
    };
    document.addEventListener("visibilitychange", handleBackgroundTransition);
    window.addEventListener("online", handleBackgroundTransition);
    return () => {
      document.removeEventListener("visibilitychange", handleBackgroundTransition);
      window.removeEventListener("online", handleBackgroundTransition);
      clearMediaSession();
      releaseWakeLock();
    };
  }, [call?._id, call?.status, call?.type, call?.otherDevice, call?.peer?.name]);
  useEffect(() => {
    document.body.classList.toggle("has-call-bar", Boolean(call && minimized));
    return () => document.body.classList.remove("has-call-bar");
  }, [call?._id, minimized]);
  useEffect(() => {
    if (call?.status !== "answered") return;
    const tick = () =>
      setDuration(
        Math.max(
          0,
          Math.floor((Date.now() - new Date(call.answeredAt)) / 1000),
        ),
      );
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [call?.status, call?.answeredAt]);
  useEffect(() => {
    const onResize = () =>
      setViewport({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  useEffect(() => {
    if (!remoteStream) {
      setRemoteScreenHeuristic(false);
      return;
    }
    const inspect = () => {
      const track = remoteStream.getVideoTracks?.()[0];
      if (!track || track.readyState !== "live") {
        setRemoteScreenHeuristic(false);
        return;
      }
      const settings = track.getSettings?.() || {};
      const byLabel =
        /screen|window|tab|monitor|display|desktop|share|surface|presentation/i.test(
          track.label || "",
        );
      const byHint =
        track.contentHint === "detail" || track.contentHint === "text";
      const bySurface = Boolean(settings.displaySurface);
      const activeRemoteEl =
        remoteVideo.current || primaryVideoRef.current || miniVideoRef.current;
      const vw = activeRemoteEl?.videoWidth || settings.width || 0;
      const vh = activeRemoteEl?.videoHeight || settings.height || 0;
      const isPortraitViewport = window.innerHeight > window.innerWidth;
      const byAspect =
        vw > 0 && vh > 0 && isPortraitViewport && vw / vh > 1.5;
      setRemoteScreenHeuristic(byLabel || byHint || bySurface || byAspect);
    };
    inspect();
    const tracks = remoteStream.getVideoTracks?.() || [];
    tracks.forEach((t) => {
      t.addEventListener("unmute", inspect);
      t.addEventListener("ended", inspect);
    });
    const elA = primaryVideoRef.current;
    const elB = miniVideoRef.current;
    elA?.addEventListener("loadedmetadata", inspect);
    elA?.addEventListener("resize", inspect);
    elB?.addEventListener("loadedmetadata", inspect);
    elB?.addEventListener("resize", inspect);
    window.addEventListener("resize", inspect);
    remoteStream.addEventListener?.("addtrack", inspect);
    remoteStream.addEventListener?.("removetrack", inspect);
    return () => {
      tracks.forEach((t) => {
        t.removeEventListener("unmute", inspect);
        t.removeEventListener("ended", inspect);
      });
      elA?.removeEventListener("loadedmetadata", inspect);
      elA?.removeEventListener("resize", inspect);
      elB?.removeEventListener("loadedmetadata", inspect);
      elB?.removeEventListener("resize", inspect);
      window.removeEventListener("resize", inspect);
      remoteStream.removeEventListener?.("addtrack", inspect);
      remoteStream.removeEventListener?.("removetrack", inspect);
    };
  }, [remoteStream, remoteTrackTick, isSelfPrimary, minimized, screenSharing, isRemoteScreenSharing]);
  const hasRemoteVideoTrack = (() => {
    void remoteTrackTick;
    const primaryHasLive = Boolean(
      remoteStream
        ?.getVideoTracks?.()
        .some((track) => track.readyState === "live" && track.enabled && !track.muted),
    );
    const primaryVideo =
      primaryHasLive && (!isRemoteCameraOff || isRemoteScreenSharing || remoteScreenHeuristic);
    const peerVideo = remotePeers.some((entry) => {
      const hasLive = Boolean(
        entry.stream
          ?.getVideoTracks?.()
          .some((track) => track.readyState === "live" && track.enabled && !track.muted),
      );
      if (!hasLive) return false;
      return !remoteCameraOffIds.has(entry.id) || remoteScreenIds.has(entry.id);
    });
    return primaryVideo || peerVideo;
  })();

  useEffect(() => {
    const showVideoStage =
      Boolean(call) &&
      !call.otherDevice &&
      call.status === "answered" &&
      (call.type === "video" ||
        screenSharing ||
        isRemoteScreenSharing ||
        remoteScreenHeuristic ||
        hasRemoteVideoTrack);
    if (minimized || !showVideoStage) {
      return;
    }
    if (call?.group || remotePeers.length >= 2) return;
    const primaryEl = primaryVideoRef.current;
    const miniEl = miniVideoRef.current;
    const localVisualStream =
      screenSharing && screenStreamRef.current
        ? screenStreamRef.current
        : stream;
    const primarySrc = isSelfPrimary ? localVisualStream : remoteStream;
    const miniSrc = isSelfPrimary ? remoteStream : localVisualStream;
    const primaryIsRemote = !isSelfPrimary;
    const miniIsRemote = isSelfPrimary;

    if (primaryEl) {
      if (primaryEl.srcObject !== (primarySrc || null)) {
        primaryEl.srcObject = primarySrc || null;
      }
      primaryEl.muted = !primaryIsRemote;
      if (primaryIsRemote) {
        primaryEl.volume = 1;
        remoteVideo.current = primaryEl;
        if (
          !isNativeAndroidApp() &&
          selectedOutputIdRef.current &&
          typeof primaryEl.setSinkId === "function"
        ) {
          primaryEl.setSinkId(selectedOutputIdRef.current).catch(() => {});
        }
      } else {
        localVideo.current = primaryEl;
      }
      if (primarySrc) primaryEl.play?.().catch(() => {});
    }

    if (miniEl) {
      if (miniEl.srcObject !== (miniSrc || null)) {
        miniEl.srcObject = miniSrc || null;
      }
      miniEl.muted = !miniIsRemote;
      if (miniIsRemote) {
        miniEl.volume = 1;
        remoteVideo.current = miniEl;
        if (
          !isNativeAndroidApp() &&
          selectedOutputIdRef.current &&
          typeof miniEl.setSinkId === "function"
        ) {
          miniEl.setSinkId(selectedOutputIdRef.current).catch(() => {});
        }
      } else {
        localVideo.current = miniEl;
      }
      if (miniSrc) miniEl.play?.().catch(() => {});
    }
  }, [
    isSelfPrimary,
    stream,
    remoteStream,
    minimized,
    call?.type,
    call?.status,
    call?.group,
    screenSharing,
    isRemoteScreenSharing,
    remoteScreenHeuristic,
    hasRemoteVideoTrack,
    remoteTrackTick,
    remotePeers.length,
    selectedOutputId,
  ]);
  async function handleFlipCamera() {
    const streamNow = local.current;
    if (!streamNow || switchingCamera.current) return;
    switchingCamera.current = true;
    setSwitching(true);

    const oldTrack = streamNow.getVideoTracks()[0];
    const previousDeviceId = oldTrack?.getSettings?.().deviceId;
    const wasEnabled = oldTrack ? oldTrack.enabled : camera;
    const prevMode =
      oldTrack?.getSettings?.().facingMode === "environment"
        ? "environment"
        : oldTrack?.getSettings?.().facingMode === "user"
          ? "user"
          : facingModeRef.current || "user";
    const nextMode = prevMode === "user" ? "environment" : "user";
    facingModeRef.current = nextMode;

    // Collect every active RTCPeerConnection (1:1 + group mesh)
    const activeConns = new Set(peersRef.current.values());
    if (pc.current) activeConns.add(pc.current);

    let stoppedTrack = false;
    try {
      const devices = navigator.mediaDevices?.enumerateDevices
        ? (await navigator.mediaDevices.enumerateDevices()).filter(
            (d) => d.kind === "videoinput",
          )
        : [];
      const currentIdx = devices.findIndex(
        (d) => d.deviceId === previousDeviceId,
      );
      const otherDevices = [];
      if (devices.length > 1) {
        const start = currentIdx >= 0 ? currentIdx + 1 : 0;
        for (let i = 0; i < devices.length; i += 1) {
          const cand = devices[(start + i) % devices.length];
          if (cand?.deviceId && cand.deviceId !== previousDeviceId) {
            otherDevices.push(cand);
          }
        }
      }

      // Release current camera first so mobile hardware doesn't reject with NotReadableError
      if (oldTrack) {
        streamNow.removeTrack(oldTrack);
        oldTrack.stop();
        stoppedTrack = true;
        await new Promise((resolve) => setTimeout(resolve, 60));
      }

      const hdExtras = {
        width: { ideal: 1280 },
        height: { ideal: 720 },
        frameRate: { ideal: 30, max: 30 },
      };
      const attempts = [
        { constraint: { facingMode: { exact: nextMode }, ...hdExtras }, facing: nextMode },
        ...otherDevices.map((d) => ({
          constraint: { deviceId: { exact: d.deviceId }, ...hdExtras },
          facing: nextMode,
        })),
        { constraint: { facingMode: { exact: nextMode } }, facing: nextMode },
        ...otherDevices.map((d) => ({
          constraint: { deviceId: { exact: d.deviceId } },
          facing: nextMode,
        })),
        { constraint: { facingMode: { ideal: nextMode }, ...hdExtras }, facing: nextMode },
        { constraint: { facingMode: { ideal: nextMode } }, facing: nextMode },
      ];

      let fresh = null;
      let usedFacing = nextMode;
      let lastError = null;
      for (const attempt of attempts) {
        try {
          const candidateStream = await navigator.mediaDevices.getUserMedia({
            video: attempt.constraint,
          });
          const candTrack = candidateStream.getVideoTracks()[0];
          const candId = candTrack?.getSettings?.().deviceId;
          if (
            otherDevices.length > 0 &&
            previousDeviceId &&
            candId &&
            candId === previousDeviceId &&
            attempt !== attempts[attempts.length - 1]
          ) {
            candidateStream.getTracks().forEach((t) => t.stop());
            continue;
          }
          fresh = candidateStream;
          usedFacing = attempt.facing;
          break;
        } catch (err) {
          lastError = err;
        }
      }

      if (!fresh) {
        throw lastError || new Error("Could not switch camera.");
      }
      if (local.current !== streamNow || !current.current) {
        fresh.getTracks().forEach((t) => t.stop());
        return;
      }

      const newVideoTrack = fresh.getVideoTracks()[0];
      newVideoTrack.enabled = wasEnabled;
      const reportedFacing = newVideoTrack.getSettings?.().facingMode;
      const finalFacing =
        reportedFacing === "user" || reportedFacing === "environment"
          ? reportedFacing
          : usedFacing;
      facingModeRef.current = finalFacing;
      setFacingMode(finalFacing);

      streamNow.addTrack(newVideoTrack);
      for (const conn of activeConns) {
        try {
          const videoSender = conn
            .getSenders()
            .find((s) => s.track?.kind === "video" || s.track === oldTrack);
          if (videoSender) {
            await videoSender.replaceTrack(newVideoTrack);
            await tuneVideoSender(videoSender, false);
          }
        } catch {}
      }
      setStream(new MediaStream(streamNow.getTracks()));
    } catch (err) {
      facingModeRef.current = prevMode;
      setFacingMode(prevMode);
      if (
        stoppedTrack &&
        local.current === streamNow &&
        current.current &&
        !streamNow.getVideoTracks().length
      ) {
        try {
          const fallback = await acquireMedia({
            video: previousDeviceId
              ? { deviceId: { exact: previousDeviceId } }
              : { facingMode: prevMode },
          }).catch(() => acquireMedia({ video: true }));
          const restoredTrack = fallback?.getVideoTracks()[0];
          if (restoredTrack && local.current === streamNow && current.current) {
            restoredTrack.enabled = wasEnabled;
            streamNow.addTrack(restoredTrack);
            for (const conn of activeConns) {
              try {
                const videoSender = conn
                  .getSenders()
                  .find((s) => s.track?.kind === "video" || !s.track);
                if (videoSender) await videoSender.replaceTrack(restoredTrack);
              } catch {}
            }
            setStream(new MediaStream(streamNow.getTracks()));
          } else {
            fallback?.getTracks().forEach((t) => t.stop());
          }
        } catch {}
      }
      showError(err);
    } finally {
      switchingCamera.current = false;
      setSwitching(false);
    }
  }
  const switchCamera = handleFlipCamera;
  const clock = `${Math.floor(duration / 60)}:${String(duration % 60).padStart(2, "0")}`;
  const statusText = call?.otherDevice
    ? `Accepted on another device · Ongoing · ${clock}`
    : call?.status === "answered"
      ? `${connectionLost ? "Reconnecting…" : connection === "connected" ? "Connected" : "Connecting…"} · ${clock}`
      : !canSignal
        ? "Waiting for connection…"
        : call?.direction === "incoming"
          ? `Incoming ${call.type} call`
          : call?.recipientReachable !== false
            ? "Ringing…"
            : "Waiting for contact to connect…";
  function getSelfPipCornerCoords(corner, width, height) {
    const marginX = 14;
    const topSafe = 78;
    const bottomSafe = 104;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const left =
      corner === "top-left" || corner === "bottom-left"
        ? marginX
        : Math.max(marginX, vw - width - marginX);
    const top =
      corner === "top-left" || corner === "top-right"
        ? topSafe
        : Math.max(topSafe, vh - height - bottomSafe);
    return { x: left, y: top };
  }
  function snapSelfPipToNearestCorner() {
    const node = selfPipRef.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const isLeft = cx < window.innerWidth / 2;
    const isTop = cy < window.innerHeight / 2;
    const nextCorner = isTop
      ? isLeft
        ? "top-left"
        : "top-right"
      : isLeft
        ? "bottom-left"
        : "bottom-right";
    setSelfPipCorner(nextCorner);
    setSelfPipPos(getSelfPipCornerCoords(nextCorner, rect.width, rect.height));
  }
  function startSelfPipDrag(event) {
    if (event.button > 0) return;
    if (event.target.closest("button, a, input, select")) return;
    event.stopPropagation();
    const node = selfPipRef.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    selfPipDidDragRef.current = false;
    selfPipDraggingRef.current = true;
    selfPipDragRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
      width: rect.width,
      height: rect.height,
    };
    const onMove = (moveEvent) => {
      if (!selfPipDragRef.current) return;
      if (
        Math.hypot(
          moveEvent.clientX - selfPipDragRef.current.startX,
          moveEvent.clientY - selfPipDragRef.current.startY,
        ) > 5
      ) {
        selfPipDidDragRef.current = true;
      }
      const maxX = Math.max(
        8,
        window.innerWidth - selfPipDragRef.current.width - 8,
      );
      const maxY = Math.max(
        68,
        window.innerHeight - selfPipDragRef.current.height - 96,
      );
      setSelfPipPos({
        x: Math.min(
          Math.max(8, moveEvent.clientX - selfPipDragRef.current.offsetX),
          maxX,
        ),
        y: Math.min(
          Math.max(68, moveEvent.clientY - selfPipDragRef.current.offsetY),
          maxY,
        ),
      });
    };
    const onUp = () => {
      selfPipDragRef.current = null;
      selfPipDraggingRef.current = false;
      snapSelfPipToNearestCorner();
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }
  const attachLocalVideo = (videoEl) => {
    localVideo.current = videoEl;
    if (videoEl && stream && videoEl.srcObject !== stream) {
      videoEl.srcObject = stream;
    }
    if (videoEl && stream) {
      videoEl.play?.().catch(() => {});
    }
  };
  function getCornerCoords(corner, width, height) {
    const marginX = 14;
    const topSafe = 14;
    const bottomSafe = 92;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const left =
      corner === "top-left" || corner === "bottom-left"
        ? marginX
        : Math.max(marginX, vw - width - marginX);
    const top =
      corner === "top-left" || corner === "top-right"
        ? topSafe
        : Math.max(topSafe, vh - height - bottomSafe);
    return { x: left, y: top };
  }
  function getVoiceSnapCoords(edge, y, width, height) {
    const marginX = 14;
    const topSafe = 68;
    const bottomSafe = 92;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const left =
      edge === "left" ? marginX : Math.max(marginX, vw - width - marginX);
    const maxY = Math.max(topSafe, vh - height - bottomSafe);
    const clampedY = Math.min(Math.max(topSafe, y), maxY);
    return { x: left, y: clampedY };
  }
  useEffect(() => {
    const updateSnap = () => {
      const node = dockRef.current;
      const w = node?.offsetWidth || (window.innerWidth >= 768 ? 150 : 120);
      const h = node?.offsetHeight || (window.innerWidth >= 768 ? 210 : 170);
      setDockPos(getCornerCoords(pipCorner, w, h));
      if (voiceRef.current) {
        const vRect = voiceRef.current.getBoundingClientRect();
        setVoicePos((prev) =>
          getVoiceSnapCoords(
            voiceEdge,
            prev ? prev.y : 72,
            vRect.width || 228,
            vRect.height || 48,
          ),
        );
      }
    };
    if (minimized) updateSnap();
    window.addEventListener("resize", updateSnap);
    return () => window.removeEventListener("resize", updateSnap);
  }, [minimized, pipCorner, voiceEdge]);
  function startVoiceDrag(event) {
    if (!minimized || event.button > 0) return;
    if (event.target.closest("button[data-pip-ctrl]")) return;
    const node = voiceRef.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    voiceDidDragRef.current = false;
    voiceDraggingRef.current = true;
    voiceDragRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
      width: rect.width,
      height: rect.height,
    };
    const onMove = (moveEvent) => {
      if (!voiceDragRef.current) return;
      if (
        Math.hypot(
          moveEvent.clientX - voiceDragRef.current.startX,
          moveEvent.clientY - voiceDragRef.current.startY,
        ) > 6
      ) {
        voiceDidDragRef.current = true;
      }
      const maxX = Math.max(8, window.innerWidth - voiceDragRef.current.width - 8);
      const maxY = Math.max(68, window.innerHeight - voiceDragRef.current.height - 92);
      setVoicePos({
        x: Math.min(Math.max(8, moveEvent.clientX - voiceDragRef.current.offsetX), maxX),
        y: Math.min(Math.max(68, moveEvent.clientY - voiceDragRef.current.offsetY), maxY),
      });
    };
    const onUp = () => {
      const drag = voiceDragRef.current;
      voiceDragRef.current = null;
      voiceDraggingRef.current = false;
      if (voiceRef.current && drag) {
        const curRect = voiceRef.current.getBoundingClientRect();
        const cx = curRect.left + curRect.width / 2;
        const nextEdge = cx < window.innerWidth / 2 ? "left" : "right";
        setVoiceEdge(nextEdge);
        setVoicePos(
          getVoiceSnapCoords(nextEdge, curRect.top, curRect.width, curRect.height),
        );
      }
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }
  function snapPipToNearestCorner() {
    const node = dockRef.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const isLeft = cx < window.innerWidth / 2;
    const isTop = cy < window.innerHeight / 2;
    const nextCorner = isTop
      ? isLeft
        ? "top-left"
        : "top-right"
      : isLeft
        ? "bottom-left"
        : "bottom-right";
    setPipCorner(nextCorner);
    setDockPos(getCornerCoords(nextCorner, rect.width, rect.height));
  }
  function startDockDrag(event) {
    if (!minimized || event.button > 0) return;
    if (event.target.closest("button, a, input, select")) return;
    const node = dockRef.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    pipDidDragRef.current = false;
    pipDraggingRef.current = true;
    dragRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
      width: rect.width,
      height: rect.height,
    };
    const onMove = (moveEvent) => {
      if (!dragRef.current) return;
      if (
        Math.hypot(
          moveEvent.clientX - dragRef.current.startX,
          moveEvent.clientY - dragRef.current.startY,
        ) > 6
      ) {
        pipDidDragRef.current = true;
      }
      const maxX = Math.max(8, window.innerWidth - dragRef.current.width - 8);
      const maxY = Math.max(8, window.innerHeight - dragRef.current.height - 8);
      setDockPos({
        x: Math.min(Math.max(8, moveEvent.clientX - dragRef.current.offsetX), maxX),
        y: Math.min(Math.max(8, moveEvent.clientY - dragRef.current.offsetY), maxY),
      });
    };
    const onUp = () => {
      dragRef.current = null;
      pipDraggingRef.current = false;
      snapPipToNearestCorner();
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }
  function backToChats() {
    setMinimized(true);
    if (!location.pathname.startsWith("/app/chats/")) navigate(`/app/chats/${call.conversation}`);
  }
  const compactStatus = call?.otherDevice
    ? clock
    : call?.status === "answered"
      ? connectionLost
        ? "Reconnecting…"
        : connection === "connected"
          ? clock
          : "Connecting…"
      : !canSignal
        ? "Offline…"
        : call?.direction === "incoming"
          ? "Incoming…"
          : call?.recipientReachable !== false
            ? "Ringing…"
            : "Calling…";
  const isIncomingRinging =
    Boolean(call) &&
    !call.otherDevice &&
    call.status === "ringing" &&
    call.direction === "incoming";

  const isVideoAnswered =
    Boolean(call) &&
    !call.otherDevice &&
    call.status === "answered" &&
    (call.type === "video" ||
      screenSharing ||
      isRemoteScreenSharing ||
      remoteScreenHeuristic ||
      hasRemoteVideoTrack);
  const attachRemoteVideo = (videoEl) => {
    remoteVideo.current = videoEl;
    if (videoEl && remoteStream && videoEl.srcObject !== remoteStream) {
      videoEl.srcObject = remoteStream;
    }
    if (
      videoEl &&
      !isNativeAndroidApp() &&
      videoEl.dataset?.kitKeepMuted !== "true" &&
      selectedOutputIdRef.current &&
      typeof videoEl.setSinkId === "function"
    ) {
      videoEl.setSinkId(selectedOutputIdRef.current).catch(() => {});
    }
    if (videoEl && remoteStream) {
      if (videoEl.dataset?.kitKeepMuted !== "true") {
        videoEl.muted = false;
        videoEl.volume = 1;
      }
      videoEl.play?.().catch(() => {});
    }
  };
  const attachRemoteAudio = (audioEl) => {
    remoteAudioRef.current = audioEl;
    remoteVideo.current = audioEl;
    if (audioEl && remoteStream && audioEl.srcObject !== remoteStream) {
      audioEl.srcObject = remoteStream;
    }
    if (audioEl) {
      audioEl.muted = false;
      audioEl.volume = 1;
      if (
        !isNativeAndroidApp() &&
        selectedOutputIdRef.current &&
        typeof audioEl.setSinkId === "function"
      ) {
        audioEl.setSinkId(selectedOutputIdRef.current).catch(() => {});
      }
    }
    if (audioEl && remoteStream) {
      audioEl.play?.().catch(() => {});
    }
  };
  const nativeApk = isNativeAndroidApp();
  const dedupedOutputs = deduplicateAudioOutputs(audioOutputs, BT_DEVICE_RE);
  const btOutputs = dedupedOutputs.filter((d) => d.isBluetooth);
  const headphoneOutputs = dedupedOutputs.filter(
    (d) =>
      !d.isBluetooth &&
      HEADPHONE_DEVICE_RE.test(d.label || d.displayLabel || "") &&
      !/speaker|earpiece|handset/i.test(d.displayLabel || ""),
  );
  const hasConnectedHeadphones = nativeApk
    ? Boolean(nativeAudioRoutes.headphones)
    : headphoneOutputs.length > 0;
  const isHeadphoneActive = audioRoute === "headphones";
  const isBtActive =
    audioRoute !== "earpiece" &&
    audioRoute !== "speaker" &&
    audioRoute !== "headphones";
  const extraOutputs = nativeApk
    ? [
        ...(nativeAudioRoutes.bluetooth
          ? [
              {
                deviceId: "bluetooth",
                displayLabel: nativeAudioRoutes.bluetoothName || "Bluetooth",
              },
            ]
          : []),
      ]
    : btOutputs.length
      ? btOutputs
      : dedupedOutputs.filter(
          (d) =>
            d.deviceId !== "default" &&
            d.deviceId !== "communications" &&
            !HEADPHONE_DEVICE_RE.test(d.label || d.displayLabel || "") &&
            !/speaker|earpiece|handset/i.test(d.displayLabel || ""),
        );
  const hasMultipleOutputs =
    hasConnectedHeadphones ||
    (nativeApk ? Boolean(nativeAudioRoutes.bluetooth) : btOutputs.length > 0 || dedupedOutputs.length > 2);

  const isRemoteVideoScreen = isRemoteScreenSharing || remoteScreenHeuristic;
  const selfMiniCardW = viewport.w >= 768 ? 132 : 104;
  const selfMiniCardH = viewport.w >= 768 ? 184 : 146;
  const pipCardW = viewport.w >= 768 ? 156 : 124;
  const pipCardH = viewport.w >= 768 ? 216 : 172;
  const selfMiniDefaultX = Math.max(
    12,
    viewport.w - selfMiniCardW - (viewport.w >= 768 ? 22 : 14),
  );
  const selfMiniDefaultY = Math.max(
    12,
    viewport.h - selfMiniCardH - (viewport.w >= 768 ? 108 : 104),
  );
  const pipDefaultX = Math.max(12, viewport.w - pipCardW - 14);
  const pipDefaultY = 14;
  const localHasVideo = screenSharing
    ? Boolean(
        screenStreamRef.current
          ?.getVideoTracks?.()
          .some((t) => t.readyState === "live"),
      )
    : camera &&
      Boolean(
        stream
          ?.getVideoTracks?.()
          .some((t) => t.readyState === "live" && t.enabled),
      );
  const primaryShowsRemote = !isSelfPrimary;
  const primaryHasVideo = primaryShowsRemote
    ? hasRemoteVideoTrack
    : localHasVideo;
  const primaryIsScreen = primaryShowsRemote
    ? isRemoteVideoScreen
    : screenSharing;
  const primaryMirror =
    !primaryShowsRemote && !screenSharing && facingMode !== "environment";
  const miniShowsRemote = isSelfPrimary;
  const miniHasVideo = miniShowsRemote ? hasRemoteVideoTrack : localHasVideo;
  const miniIsScreen = miniShowsRemote ? isRemoteVideoScreen : screenSharing;
  const miniMirror =
    !miniShowsRemote && !screenSharing && facingMode !== "environment";

  const showVoicePipPill = Boolean(call) && minimized && !isVideoAnswered;
  const effectiveVideoControlsVisible =
    videoControlsVisible ||
    audioMenuOpen ||
    screenMenuOpen ||
    addOpen ||
    screenSharing ||
    remotePeers.length >= 2 ||
    !primaryHasVideo;
  const renderScreenPopover = () => (
    <AnimatePresence>
      {screenMenuOpen && !screenSharing && (
        <motion.div
          className="vc-audio-popover vc-screen-popover"
          role="menu"
          aria-label="Screen share options"
          initial={{ opacity: 0, y: 8, scale: 0.94 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 6, scale: 0.94 }}
          transition={{
            type: "spring",
            stiffness: 440,
            damping: 30,
          }}
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => startScreenShare(false)}
          >
            <MonitorUp size={16} />
            <span>Share screen only</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => startScreenShare(true)}
          >
            <Volume2 size={16} />
            <span>Share screen + audio</span>
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
  const renderAudioPopover = () => (
    <AnimatePresence>
      {audioMenuOpen && (
        <motion.div
          className="vc-audio-popover vc-screen-popover"
          role="menu"
          aria-label="Audio output"
          initial={{ opacity: 0, y: 8, scale: 0.94 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 6, scale: 0.94 }}
          transition={{
            type: "spring",
            stiffness: 440,
            damping: 30,
          }}
        >
          <button
            type="button"
            role="menuitemradio"
            aria-checked={audioRoute === "earpiece"}
            className={audioRoute === "earpiece" ? "is-selected" : ""}
            onClick={() => applyAudioRoute("earpiece")}
          >
            <Smartphone size={16} />
            <span>Phone</span>
            {audioRoute === "earpiece" && (
              <Check size={15} className="vc-audio-check" />
            )}
          </button>
          <button
            type="button"
            role="menuitemradio"
            aria-checked={audioRoute === "speaker"}
            className={audioRoute === "speaker" ? "is-selected" : ""}
            onClick={() => applyAudioRoute("speaker")}
          >
            <Volume2 size={16} />
            <span>Speaker</span>
            {audioRoute === "speaker" && (
              <Check size={15} className="vc-audio-check" />
            )}
          </button>
          {hasConnectedHeadphones && (
            <button
              type="button"
              role="menuitemradio"
              aria-checked={audioRoute === "headphones"}
              className={audioRoute === "headphones" ? "is-selected" : ""}
              onClick={() =>
                applyAudioRoute(
                  "headphones",
                  nativeApk
                    ? nativeAudioRoutes.headphonesName || "Headphones"
                    : headphoneOutputs[0]?.displayLabel || "Headphones",
                )
              }
            >
              <Headphones size={16} />
              <span>
                {nativeApk
                  ? nativeAudioRoutes.headphonesName || "Headphones"
                  : headphoneOutputs[0]?.displayLabel || "Headphones"}
              </span>
              {audioRoute === "headphones" && (
                <Check size={15} className="vc-audio-check" />
              )}
            </button>
          )}
          {extraOutputs.map((device, idx) => {
            const label =
              device.displayLabel ||
              normalizeAudioLabel(device.label) ||
              `Bluetooth device ${idx + 1}`;
            const selected = audioRoute === device.deviceId;
            return (
              <button
                key={device.deviceId || label}
                type="button"
                role="menuitemradio"
                aria-checked={selected}
                className={selected ? "is-selected" : ""}
                title={label}
                onClick={() => applyAudioRoute(device.deviceId, label)}
              >
                <Bluetooth size={16} />
                <span>{label}</span>
                {selected && (
                  <Check size={15} className="vc-audio-check" />
                )}
              </button>
            );
          })}
        </motion.div>
      )}
    </AnimatePresence>
  );
  const filteredAddContacts = addContacts.filter((row) => {
    const q = addQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      row.user?.name?.toLowerCase().includes(q) ||
      row.user?.username?.toLowerCase().includes(q)
    );
  });

  const myUserId = String(user?._id || user?.id || "");
  const joinedSet = new Set((call?.joined || []).map(String));
  const ringingSet = new Set((call?.ringing || []).map(String));
  const profileById = new Map();
  (call?.participantProfiles || []).forEach((p) => {
    const pid = String(p?._id || p?.id || "");
    if (pid) profileById.set(pid, p);
  });
  if (call?.peer && !call?.group) {
    const pid = String(call.peer._id || call.peer.id || "");
    if (pid && !profileById.has(pid)) profileById.set(pid, call.peer);
  }
  remotePeers.forEach((entry) => {
    if (entry.person) profileById.set(entry.id, entry.person);
  });
  participantsRef.current.forEach((person, pid) => {
    if (person && !profileById.has(pid)) profileById.set(pid, person);
  });
  const callParticipantIds = [
    ...new Set([
      ...(call?.participants || []).map(String),
      ...joinedSet,
      ...ringingSet,
      ...remotePeers.map((r) => r.id),
    ]),
  ].filter((pid) => pid && pid !== myUserId);
  const callParticipantEntries = callParticipantIds.map((pid) => {
    const remoteEntry = remotePeers.find((r) => r.id === pid);
    const status =
      joinedSet.has(pid) || Boolean(remoteEntry?.stream)
        ? "joined"
        : ringingSet.has(pid)
          ? "ringing"
          : "missed";
    return {
      id: pid,
      person:
        profileById.get(pid) ||
        remoteEntry?.person || { _id: pid, name: "Participant" },
      stream: remoteEntry?.stream || null,
      status,
    };
  });
  const isGroupGrid = Boolean(
    remotePeers.length >= 2 || (call?.group && callParticipantEntries.length >= 1),
  );

  return (
    <CallsContext.Provider
      value={{ start, join, open, currentId: call?._id || null }}
    >
      <div
        ref={dragBoundsRef}
        aria-hidden="true"
        style={{
          position: "fixed",
          inset: 12,
          pointerEvents: "none",
          zIndex: 950,
        }}
      />
      <AnimatePresence>
        {showVoicePipPill && (
          <motion.div
            key="voice-pip-pill"
            ref={voiceRef}
            onPointerDown={startVoiceDrag}
            onClick={() => {
              if (!voiceDidDragRef.current) setMinimized(false);
            }}
            className={`call-island-pill ${call.status === "answered" ? "is-live" : ""}`}
            role="region"
            aria-label="Ongoing call"
            initial={{ opacity: 0, scale: 0.85 }}
            animate={{
              opacity: 1,
              scale: 1,
              ...(voicePos ? { left: voicePos.x, top: voicePos.y } : {}),
            }}
            exit={{ opacity: 0, scale: 0.85 }}
            transition={
              voiceDraggingRef.current
                ? { duration: 0 }
                : { type: "spring", stiffness: 380, damping: 32 }
            }
            style={
              voicePos ? { right: "auto", bottom: "auto", marginInline: 0 } : undefined
            }
          >
            <div className="call-island-info" title="Return to call">
              <span
                className={`call-island-avatar-ring ${call.status === "answered" && connection === "connected" ? "is-connected" : ""}`}
              >
                <Avatar person={call.peer} size={34} />
              </span>
              <span className="call-island-copy">
                <strong className="call-island-name">
                  {call.group
                    ? call.conversationName || call.peer?.name || "Group call"
                    : call.peer?.name || "Your contact"}
                </strong>
                <span className="call-island-subrow">
                  <span className="call-island-status">{compactStatus}</span>
                  {call.status === "answered" && connection === "connected" && (
                    <span className="call-mini-wave" aria-hidden="true">
                      <i />
                      <i />
                      <i />
                    </span>
                  )}
                </span>
              </span>
            </div>

            <div className="call-island-actions">
              {call.otherDevice ? (
                <button
                  type="button"
                  data-pip-ctrl="true"
                  className="call-island-btn is-end"
                  onClick={(event) => {
                    event.stopPropagation();
                    cleanup();
                  }}
                  aria-label="Dismiss notice"
                >
                  <PhoneOff size={14} />
                </button>
              ) : (
                <>
                  {isIncomingRinging ? (
                    <button
                      type="button"
                      data-pip-ctrl="true"
                      className="call-island-btn is-accept"
                      onClick={(event) => {
                        event.stopPropagation();
                        accept();
                      }}
                      aria-label="Accept call"
                      disabled={working || !online}
                    >
                      {call.type === "video" ? (
                        <Video size={14} />
                      ) : (
                        <Phone size={14} />
                      )}
                    </button>
                  ) : (
                    <button
                      type="button"
                      data-pip-ctrl="true"
                      className={`call-island-btn ${muted ? "is-muted" : ""}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        toggleMute();
                      }}
                      aria-label={muted ? "Unmute" : "Mute"}
                    >
                      {muted ? <MicOff size={14} /> : <Mic size={14} />}
                    </button>
                  )}
                  <button
                    type="button"
                    data-pip-ctrl="true"
                    className="call-island-btn is-end"
                    onClick={(event) => {
                      event.stopPropagation();
                      end(isIncomingRinging);
                    }}
                    aria-label="End call"
                    title="End"
                  >
                    <PhoneOff size={14} />
                  </button>
                </>
              )}
            </div>
            {!call.otherDevice && (
              <>
                {remotePeers.length > 0 ? (
                  remotePeers.map((entry) => (
                    <RemoteAudioStream
                      key={`dock-audio-${entry.id}`}
                      stream={entry.stream}
                      sinkId={selectedOutputId}
                    />
                  ))
                ) : (
                  <audio
                    ref={attachRemoteAudio}
                    autoPlay
                    data-kit-remote-media="true"
                  />
                )}
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>
      {children}
      <AnimatePresence>
      {call && (!minimized || isVideoAnswered) && (
        <motion.div
          key={isVideoAnswered ? "video-call-shell" : "call-voice-shell"}
          ref={dockRef}
          drag={minimized}
          dragConstraints={minimized ? dragBoundsRef : undefined}
          dragElastic={0}
          dragMomentum={false}
          whileDrag={
            minimized ? { scale: 1.04, cursor: "grabbing" } : undefined
          }
          onPointerDown={(event) => {
            if (!minimized) return;
            pipPointerStartRef.current = {
              x: event.clientX,
              y: event.clientY,
            };
          }}
          onClick={(event) => {
            if (!minimized) return;
            const start = pipPointerStartRef.current;
            pipPointerStartRef.current = null;
            if (
              start &&
              Math.hypot(event.clientX - start.x, event.clientY - start.y) >= 8
            ) {
              return;
            }
            setMinimized(false);
          }}
          initial={minimized ? { opacity: 0, scale: 0.85 } : false}
          animate={
            minimized
              ? { opacity: 1, scale: 1 }
              : { opacity: 1, scale: 1, x: 0, y: 0 }
          }
          exit={{ opacity: 0, scale: 0.85 }}
          transition={{ type: "spring", stiffness: 360, damping: 32 }}
          style={
            minimized
              ? {
                  position: "fixed",
                  right: 14,
                  bottom: 108,
                  left: "auto",
                  top: "auto",
                  zIndex: 960,
                  touchAction: "none",
                  cursor: "grab",
                  pointerEvents: "auto",
                }
              : undefined
          }
          className={`call-screen ${minimized ? "call-pip-card" : isVideoAnswered ? "call-video-full" : "call-voice-full"}`}
          role={minimized ? "region" : "dialog"}
          aria-label={minimized ? "Minimized video call" : "Call"}
        >
          {minimized ? (
            <>
              <div className="pip-video-wrap">
                {/* Keep <video> muted & always mounted so mobile autoplay never blocks the live face */}
                <video
                  ref={attachRemoteVideo}
                  autoPlay
                  playsInline
                  poster={TRANSPARENT_POSTER}
                  controls={false}
                  muted
                  data-kit-keep-muted="true"
                  className={isRemoteVideoScreen ? "is-screen-share" : ""}
                  style={{
                    opacity: hasRemoteVideoTrack ? 1 : 0,
                    pointerEvents: "none",
                    objectFit: isRemoteVideoScreen ? "contain" : "cover",
                  }}
                />
                <audio
                  ref={pipAudioRef}
                  autoPlay
                  data-kit-remote-media="true"
                />
                {!hasRemoteVideoTrack && (
                  <div className="pip-avatar-fallback">
                    <span className="pip-avatar-ring">
                      <Avatar person={call.peer} size={56} />
                    </span>
                  </div>
                )}
              </div>

              <div className="pip-top-overlay">
                <span className="pip-top-status">
                  <i
                    className={`pip-status-dot ${connection === "connected" ? "is-live" : ""}`}
                    aria-hidden="true"
                  />
                  <span>{compactStatus}</span>
                </span>
              </div>

              <div
                className="pip-bottom-pill"
                onClick={(event) => event.stopPropagation()}
                onPointerDown={(event) => event.stopPropagation()}
              >
                <button
                  type="button"
                  className={`pip-ctrl-btn ${muted ? "is-muted" : ""}`}
                  aria-label={muted ? "Unmute" : "Mute"}
                  onClick={(event) => {
                    event.stopPropagation();
                    toggleMute();
                  }}
                >
                  {muted ? <MicOff size={13} /> : <Mic size={13} />}
                </button>
                <button
                  type="button"
                  className="pip-ctrl-btn is-end"
                  aria-label="End call"
                  onClick={(event) => {
                    event.stopPropagation();
                    end();
                  }}
                >
                  <PhoneOff size={13} />
                </button>
              </div>
            </>
          ) : isVideoAnswered ? (
            <div
              className="vid-shell"
              onClick={() => {
                if (remotePeers.length < 2 && !audioMenuOpen && !addOpen) {
                  setVideoControlsVisible((prev) => !prev);
                }
              }}
              onPointerMove={(event) => {
                if (event.pointerType === "mouse" && !videoControlsVisible) {
                  setVideoControlsVisible(true);
                }
              }}
            >
              {/* Edge-to-Edge Remote Video Stage */}
              <div
                className={`vid-stage ${isGroupGrid ? "is-group" : ""}`}
              >
                {isGroupGrid ? (() => {
                  const gridItems = [
                    ...(screenSharing
                      ? [
                          {
                            key: "__self_screen__",
                            person: user,
                            stream: screenStreamRef.current,
                            isSelf: true,
                            isMuted: muted,
                            isScreenShare: true,
                            statusLabel: "Sharing screen",
                          },
                        ]
                      : []),
                    {
                      key: "__self__",
                      person: user,
                      stream,
                      isSelf: true,
                      isMuted: muted,
                      isCameraOff: !camera,
                      isScreenShare: false,
                      statusLabel: "",
                    },
                    ...callParticipantEntries.map((entry) => ({
                      key: entry.id,
                      person: entry.person,
                      stream: entry.stream,
                      isSelf: false,
                      isMuted: false,
                      isCameraOff:
                        remoteCameraOffIds.has(entry.id) &&
                        !remoteScreenIds.has(entry.id),
                      isScreenShare: remoteScreenIds.has(entry.id),
                      statusLabel:
                        entry.status === "ringing"
                          ? "Ringing…"
                          : entry.status === "missed"
                            ? "No answer"
                            : remoteScreenIds.has(entry.id)
                              ? "Sharing screen"
                              : "",
                    })),
                  ];
                  const spotlightItem = spotlightId
                    ? gridItems.find((item) => item.key === spotlightId) || null
                    : null;
                  const stripItems = spotlightItem
                    ? gridItems.filter((item) => item.key !== spotlightItem.key)
                    : [];
                  return (
                    <div
                      className={`vc-group-stage ${spotlightItem ? "has-spotlight" : gridItems.length >= 5 ? "is-many" : "is-quad"}`}
                    >
                      {spotlightItem ? (
                        <>
                          <div className="vc-spotlight-pane">
                            <ParticipantTile
                              key={`spot-${spotlightItem.key}`}
                              person={spotlightItem.person}
                              stream={spotlightItem.stream}
                              isSelf={spotlightItem.isSelf}
                              isMuted={spotlightItem.isMuted}
                              isCameraOff={spotlightItem.isCameraOff}
                              isScreenSpotlight
                              isScreenShare={spotlightItem.isScreenShare}
                              statusLabel={spotlightItem.statusLabel}
                              spotlightHint="Tap to show all"
                              onClick={(event) => {
                                event.stopPropagation();
                                setSpotlightId(null);
                              }}
                              audioOutputId={selectedOutputId}
                              onMediaRef={
                                spotlightItem.isSelf
                                  ? undefined
                                  : (el) => {
                                      if (el)
                                        remoteAudioRefs.current[spotlightItem.key] = el;
                                      else
                                        delete remoteAudioRefs.current[spotlightItem.key];
                                    }
                              }
                            />
                          </div>
                          {stripItems.length > 0 && (
                            <div className="vc-spotlight-strip">
                              {stripItems.map((item) => (
                                <ParticipantTile
                                  key={`strip-${item.key}`}
                                  person={item.person}
                                  stream={item.stream}
                                  isSelf={item.isSelf}
                                  isMuted={item.isMuted}
                                  isCameraOff={item.isCameraOff}
                                  isScreenShare={item.isScreenShare}
                                  statusLabel={item.statusLabel}
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    setSpotlightId(item.key);
                                  }}
                                  audioOutputId={selectedOutputId}
                                  onMediaRef={
                                    item.isSelf
                                      ? undefined
                                      : (el) => {
                                          if (el)
                                            remoteAudioRefs.current[item.key] = el;
                                          else
                                            delete remoteAudioRefs.current[item.key];
                                        }
                                  }
                                />
                              ))}
                            </div>
                          )}
                        </>
                      ) : (
                        gridItems.map((item) => (
                          <ParticipantTile
                            key={`tile-${item.key}`}
                            person={item.person}
                            stream={item.stream}
                            isSelf={item.isSelf}
                            isMuted={item.isMuted}
                            isCameraOff={item.isCameraOff}
                            isScreenShare={item.isScreenShare}
                            statusLabel={item.statusLabel}
                            onClick={(event) => {
                              event.stopPropagation();
                              setSpotlightId(item.key);
                            }}
                            audioOutputId={selectedOutputId}
                            onMediaRef={
                              item.isSelf
                                ? undefined
                                : (el) => {
                                    if (el)
                                      remoteAudioRefs.current[item.key] = el;
                                    else
                                      delete remoteAudioRefs.current[item.key];
                                  }
                            }
                          />
                        ))
                      )}
                    </div>
                  );
                })() : (
                  <>
                    <video
                      ref={primaryVideoRef}
                      className={`vid-remote-video ${primaryIsScreen ? "is-screen-share" : ""} ${primaryMirror ? "is-mirrored" : ""}`}
                      autoPlay
                      playsInline
                      poster={TRANSPARENT_POSTER}
                      controls={false}
                      muted={isSelfPrimary}
                      data-kit-remote-media={
                        !isSelfPrimary ? "true" : undefined
                      }
                      style={{
                        opacity: primaryHasVideo ? 1 : 0,
                        pointerEvents: "none",
                      }}
                    />
                    {!primaryHasVideo && (
                      <div className="vid-remote-fallback">
                        <div className="vc-ambient-glows" aria-hidden="true">
                          <span className="vc-aura-blob vc-aura-lav" />
                          <span className="vc-aura-blob vc-aura-cream" />
                        </div>
                        <span className="vc-avatar-ring">
                          <Avatar
                            person={primaryShowsRemote ? call.peer : user}
                            size={118}
                          />
                        </span>
                        <strong style={{ marginTop: 12, fontSize: "1.1rem", color: "#fff3d1", zIndex: 1 }}>
                          {primaryShowsRemote
                            ? call.peer?.name || "Your contact"
                            : user?.name || "You"}
                        </strong>
                        <span className="vid-fallback-label">
                          {primaryShowsRemote
                            ? "Camera is off"
                            : "Your camera is off"}
                        </span>
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* Top & Bottom Dark Gradient Scrims */}
              <div
                className={`vid-scrim-top ${effectiveVideoControlsVisible ? "" : "is-hidden"}`}
                aria-hidden="true"
              />
              <div
                className={`vid-scrim-bottom ${effectiveVideoControlsVisible ? "" : "is-hidden"}`}
                aria-hidden="true"
              />

              {/* Minimal Floating Top Bar */}
              <motion.header
                className="vid-topbar"
                animate={{
                  opacity: effectiveVideoControlsVisible ? 1 : 0,
                  y: effectiveVideoControlsVisible ? 0 : -18,
                }}
                transition={{ duration: 0.22, ease: "easeOut" }}
                style={{
                  pointerEvents: effectiveVideoControlsVisible ? "auto" : "none",
                }}
                onClick={(event) => event.stopPropagation()}
              >
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.92 }}
                  className="vid-glass-btn"
                  onClick={backToChats}
                  aria-label="Minimize call"
                  title="Minimize"
                >
                  <Minimize2 size={18} />
                </motion.button>

                <div className="vid-identity-pill">
                  <strong>
                    {call.group
                      ? call.conversationName || call.peer?.name || "Group call"
                      : call.peer?.name || "Your contact"}
                  </strong>
                  <span role="status" className="vid-status-row">
                    <i
                      className={`vid-live-dot ${connection === "connected" ? "is-live" : ""}`}
                      aria-hidden="true"
                    />
                    <span className="vid-timer-text">{statusText}</span>
                    <span
                      className={`vc-signal-dot ${canSignal ? "is-ok" : "is-warn"}`}
                      title={canSignal ? "Connected" : "Reconnecting"}
                    >
                      {canSignal ? <Wifi size={11} /> : <WifiOff size={11} />}
                    </span>
                  </span>
                </div>

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.92 }}
                  className="vid-glass-btn"
                  onClick={openAddSheet}
                  aria-label="Add person to call"
                  title="Add person"
                >
                  <UserPlus size={18} />
                </motion.button>
              </motion.header>

              {/* Screen Sharing Floating Banner */}
              <AnimatePresence>
                {screenSharing && (
                  <motion.div
                    className="vc-screen-share-pill vid-share-banner"
                    role="status"
                    initial={{ opacity: 0, y: -12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -12 }}
                    onClick={(event) => event.stopPropagation()}
                  >
                    <MonitorUp size={14} />
                    <span>You are sharing your screen</span>
                    <button
                      type="button"
                      onClick={() => stopScreenShare()}
                    >
                      Stop
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Sleek Draggable Mini-Preview Card (Self ↔ Remote swap on tap) */}
              {!isGroupGrid && (
                <motion.div
                  ref={selfPipRef}
                  className="vid-self-pip"
                  drag
                  dragConstraints={dragBoundsRef}
                  dragElastic={0}
                  dragMomentum={false}
                  whileDrag={{ scale: 1.04, cursor: "grabbing" }}
                  onPointerDown={(event) => {
                    event.stopPropagation();
                    miniPointerStartRef.current = {
                      x: event.clientX,
                      y: event.clientY,
                    };
                  }}
                  onClick={(event) => {
                    event.stopPropagation();
                    const start = miniPointerStartRef.current;
                    miniPointerStartRef.current = null;
                    if (
                      start &&
                      Math.hypot(
                        event.clientX - start.x,
                        event.clientY - start.y,
                      ) >= 8
                    ) {
                      return;
                    }
                    setIsSelfPrimary((prev) => !prev);
                  }}
                  style={{
                    position: "fixed",
                    right: 14,
                    bottom: 108,
                    left: "auto",
                    top: "auto",
                    zIndex: 960,
                    touchAction: "none",
                    cursor: "grab",
                    pointerEvents: "auto",
                  }}
                  role="button"
                  tabIndex={0}
                  aria-label="Swap main video and mini preview"
                  title="Tap to swap view"
                >
                  <video
                    ref={miniVideoRef}
                    className={`vid-self-video ${miniIsScreen ? "is-screen-share" : miniMirror ? "is-front" : "is-rear"}`}
                    muted={!miniShowsRemote}
                    autoPlay
                    playsInline
                    poster={TRANSPARENT_POSTER}
                    controls={false}
                    data-kit-remote-media={miniShowsRemote ? "true" : undefined}
                    style={{
                      opacity: miniHasVideo ? 1 : 0,
                      pointerEvents: "none",
                      userSelect: "none",
                      WebkitUserDrag: "none",
                    }}
                  />
                  {!miniHasVideo && (
                    <div className="vid-self-fallback">
                      <Avatar
                        person={miniShowsRemote ? call.peer : user}
                        size={44}
                      />
                    </div>
                  )}
                  {!miniShowsRemote &&
                    !screenSharing &&
                    !miniIsScreen &&
                    camera &&
                    localHasVideo && (
                    <button
                      type="button"
                      className="vid-self-flip"
                      onPointerDown={(event) => event.stopPropagation()}
                      onClick={(event) => {
                        event.stopPropagation();
                        handleFlipCamera();
                      }}
                      disabled={switching}
                      aria-label="Flip camera"
                      title="Flip camera"
                    >
                      <SwitchCamera size={14} />
                    </button>
                  )}
                </motion.div>
              )}

              {/* Refined Single-Row Frosted Glass Control Capsule */}
              <motion.div
                className="vid-dock-wrap"
                animate={{
                  opacity: effectiveVideoControlsVisible ? 1 : 0,
                  y: effectiveVideoControlsVisible ? 0 : 22,
                }}
                transition={{ duration: 0.22, ease: "easeOut" }}
                style={{
                  pointerEvents: effectiveVideoControlsVisible ? "auto" : "none",
                }}
                onClick={(event) => event.stopPropagation()}
              >
                <div className="vid-dock">
                  <div className="vc-audio-anchor" ref={audioMenuRef}>
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.92 }}
                      className={`vid-ctrl-btn ${isBtActive || isHeadphoneActive ? "is-active-lav" : audioRoute === "speaker" ? "is-active-cream" : ""}`}
                      onClick={handleSpeakerClick}
                      aria-label={
                        hasMultipleOutputs
                          ? "Choose audio output"
                          : audioRoute === "speaker"
                            ? "Switch to earpiece"
                            : "Turn on speaker"
                      }
                      aria-expanded={
                        hasMultipleOutputs ? audioMenuOpen : undefined
                      }
                      title={
                        isHeadphoneActive
                          ? "Headphones"
                          : isBtActive
                            ? "Bluetooth"
                            : "Audio output"
                      }
                    >
                      {isHeadphoneActive ? (
                        <Headphones size={20} />
                      ) : isBtActive ? (
                        <Bluetooth size={20} />
                      ) : audioRoute === "speaker" ? (
                        <Volume2 size={20} />
                      ) : (
                        <Volume1 size={20} />
                      )}
                    </motion.button>
                    {renderAudioPopover()}
                  </div>

                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.92 }}
                    className={`vid-ctrl-btn ${!camera ? "is-active-cream" : ""}`}
                    onClick={toggleCamera}
                    aria-label={camera ? "Turn camera off" : "Turn camera on"}
                    title={camera ? "Camera off" : "Camera on"}
                  >
                    {camera ? <Camera size={20} /> : <CameraOff size={20} />}
                  </motion.button>

                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.92 }}
                    className={`vid-ctrl-btn ${muted ? "is-active-lav" : ""}`}
                    onClick={toggleMute}
                    aria-label={muted ? "Unmute" : "Mute"}
                    title={muted ? "Unmute" : "Mute"}
                  >
                    {muted ? <MicOff size={20} /> : <Mic size={20} />}
                  </motion.button>

                  <div className="vc-audio-anchor" ref={screenMenuRef}>
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.92 }}
                      className={`vid-ctrl-btn ${screenSharing ? "is-active-cream" : ""}`}
                      onClick={toggleScreenShare}
                      aria-label={
                        screenSharing ? "Stop sharing screen" : "Share screen"
                      }
                      title={screenSharing ? "Stop sharing" : "Share screen"}
                    >
                      <MonitorUp size={20} />
                    </motion.button>
                    {renderScreenPopover()}
                  </div>

                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.92 }}
                    className="vid-ctrl-btn is-end"
                    onClick={() => end(false)}
                    aria-label="End call"
                    title="End call"
                  >
                    <PhoneOff size={20} />
                  </motion.button>
                </div>
              </motion.div>
            </div>
          ) : (
            /* Redesigned Full-Screen Voice / Ringing Call UI */
            <div className="vc-shell">
              {/* Layer 1: Deep Obsidian + Breathing Radial Aura Blobs */}
              <div className="vc-ambient-glows" aria-hidden="true">
                <span className="vc-aura-blob vc-aura-lav" />
                <span className="vc-aura-blob vc-aura-cream" />
              </div>

              {/* Layer 2: Ultra-Subtle Dot / Grain Texture */}
              <div className="vc-grain-layer" aria-hidden="true" />

              {/* Top Floating Header Bar (WhatsApp Style) */}
              <header className="vc-topbar">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.92 }}
                  className="vc-top-btn"
                  onClick={backToChats}
                  aria-label="Minimize call"
                  title="Minimize"
                >
                  <Minimize2 size={18} />
                </motion.button>

                {isIncomingRinging ? (
                  <span
                    className={`vc-type-badge ${call.type === "video" ? "is-video" : "is-voice"}`}
                  >
                    {call.type === "video" ? (
                      <Video size={14} />
                    ) : (
                      <PhoneIncoming size={14} />
                    )}
                    <span>
                      {call.type === "video"
                        ? "Incoming video call"
                        : "Incoming voice call"}
                    </span>
                  </span>
                ) : (
                  <div className="vc-title-stack">
                    <h2>
                      {call.group
                        ? call.conversationName || call.peer?.name || "Group call"
                        : call.peer?.name || "Your contact"}
                    </h2>
                    <span
                      role="status"
                      className={`vc-status vc-status-line ${call.status === "answered" && !connectionLost ? "is-connected" : ""}`}
                    >
                      <span
                        className={`vc-signal-dot ${canSignal ? "is-ok" : "is-warn"}`}
                        title={canSignal ? "Connected" : "Reconnecting"}
                      >
                        {canSignal ? <Wifi size={12} /> : <WifiOff size={12} />}
                      </span>
                      <span>
                        {call.status === "answered" && !connectionLost
                          ? clock
                          : call.status === "ringing"
                            ? call.recipientReachable !== false
                              ? "Ringing…"
                              : "Calling…"
                            : statusText}
                      </span>
                    </span>
                  </div>
                )}

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.92 }}
                  className="vc-top-btn"
                  onClick={openAddSheet}
                  aria-label="Add person to call"
                  title="Add person"
                >
                  <UserPlus size={18} />
                </motion.button>
              </header>

              {/* Floating Screen Share Active Pill */}
              <AnimatePresence>
                {screenSharing && (
                  <motion.div
                    className="vc-screen-share-pill"
                    role="status"
                    initial={{ opacity: 0, y: -12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -12 }}
                  >
                    <MonitorUp size={14} />
                    <span>You are sharing your screen</span>
                    <button
                      type="button"
                      onClick={() => stopScreenShare()}
                    >
                      Stop
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Centered Caller Avatar OR Group Participant Cards */}
              {isGroupGrid && !isIncomingRinging ? (
                <div className="vc-voice-cards-stage">
                  {(!spotlightId || spotlightId === "__self__") && (
                    <div
                      className={`vc-voice-card ${spotlightId === "__self__" ? "is-spotlight" : ""}`}
                      role="button"
                      tabIndex={0}
                      onClick={() =>
                        setSpotlightId((prev) =>
                          prev === "__self__" ? null : "__self__",
                        )
                      }
                    >
                      <Avatar
                        person={user}
                        size={spotlightId === "__self__" ? 92 : 62}
                      />
                      <strong>You</strong>
                      <span className="vc-participant-badge is-joined">
                        {muted ? "Muted" : "In call"}
                      </span>
                    </div>
                  )}
                  {callParticipantEntries
                    .filter((entry) => !spotlightId || spotlightId === entry.id)
                    .map((entry) => (
                      <div
                        key={`voice-card-${entry.id}`}
                        role="button"
                        tabIndex={0}
                        onClick={() =>
                          setSpotlightId((prev) =>
                            prev === entry.id ? null : entry.id,
                          )
                        }
                        className={`vc-voice-card ${entry.status === "ringing" ? "is-ringing" : ""} ${spotlightId === entry.id ? "is-spotlight" : ""}`}
                      >
                        <Avatar
                          person={entry.person}
                          size={spotlightId === entry.id ? 92 : 62}
                        />
                        <strong>{entry.person?.name || "Participant"}</strong>
                        <span
                          className={`vc-participant-badge ${entry.status === "joined" ? "is-joined" : entry.status === "ringing" ? "is-ringing" : ""}`}
                        >
                          {entry.status === "joined"
                            ? "Connected"
                            : entry.status === "ringing"
                              ? "Ringing…"
                              : "No answer"}
                        </span>
                      </div>
                    ))}
                  {!call.otherDevice && (
                    <>
                      {remotePeers.length > 0 ? (
                        remotePeers.map((entry) => (
                          <RemoteAudioStream
                            key={`voice-group-audio-${entry.id}`}
                            stream={entry.stream}
                            sinkId={selectedOutputId}
                          />
                        ))
                      ) : (
                        <audio
                          ref={attachRemoteAudio}
                          autoPlay
                          data-kit-remote-media="true"
                        />
                      )}
                    </>
                  )}
                </div>
              ) : (
                <div className="vc-avatar-stage">
                  <div className="vc-avatar-wrap">
                    {[0, 0.9, 1.8].map((delay, idx) => (
                      <motion.span
                        key={idx}
                        className="vc-pulse-ring is-lav"
                        aria-hidden="true"
                        animate={
                          call.status === "ringing"
                            ? { scale: [1, 1.38, 1.72], opacity: [0.34, 0.14, 0] }
                            : { scale: [1, 1.28, 1.52], opacity: [0.22, 0.08, 0] }
                        }
                        transition={{
                          duration: call.status === "ringing" ? 2.8 : 4.2,
                          delay,
                          repeat: Infinity,
                          ease: "easeOut",
                        }}
                      />
                    ))}
                    <div className="vc-avatar-ring is-compact-128">
                      <Avatar person={call.peer} size={128} />
                    </div>
                  </div>
                  {isIncomingRinging && (
                    <div className="vc-incoming-identity">
                      <h1>
                        {call.group
                          ? call.conversationName || call.peer?.name || "Group call"
                          : call.peer?.name || "Your contact"}
                      </h1>
                      <span>
                        {call.group && call.peer?.name
                          ? `${call.peer.name} · Ringing…`
                          : call.peer?.username
                            ? `@${call.peer.username} · Ringing…`
                            : "Ringing…"}
                      </span>
                    </div>
                  )}
                  {!call.otherDevice && (
                    <>
                      {remotePeers.length > 0 ? (
                        remotePeers.map((entry) => (
                          <RemoteAudioStream
                            key={`voice-audio-${entry.id}`}
                            stream={entry.stream}
                            sinkId={selectedOutputId}
                          />
                        ))
                      ) : (
                        <audio
                          ref={attachRemoteAudio}
                          autoPlay
                          data-kit-remote-media="true"
                        />
                      )}
                    </>
                  )}
                </div>
              )}

              {/* Floating Rounded Bottom Control Sheet */}
              <div className="vc-control-sheet">
                {call.otherDevice ? (
                  <div className="vc-other-device">
                    <p>This call was answered on another device.</p>
                    <button
                      type="button"
                      className="cream-pill-btn"
                      onClick={() => cleanup()}
                    >
                      Dismiss
                    </button>
                  </div>
                ) : isIncomingRinging ? (
                  <div className="vc-incoming-grid">
                    <div className="vc-ctrl-item">
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.92 }}
                        className="vc-circle-btn is-incoming-action is-decline"
                        onClick={() => end(true)}
                        aria-label="Decline call"
                      >
                        <PhoneOff size={26} />
                      </motion.button>
                      <span>Decline</span>
                    </div>
                    <div className="vc-ctrl-item">
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.92 }}
                        animate={{
                          scale: [1, 1.07, 1],
                        }}
                        transition={{
                          duration: 1.6,
                          repeat: Infinity,
                          ease: "easeInOut",
                        }}
                        className={`vc-circle-btn is-incoming-action ${call.type === "video" ? "is-accept-video" : "is-accept"}`}
                        onClick={accept}
                        aria-label={
                          call.type === "video"
                            ? "Accept video call"
                            : "Accept voice call"
                        }
                        disabled={working || !online}
                      >
                        {call.type === "video" ? (
                          <Video size={26} />
                        ) : (
                          <Phone size={26} />
                        )}
                      </motion.button>
                      <span>Accept</span>
                    </div>
                  </div>
                ) : (
                  <div className="vc-grid">
                    {/* Row 1: Speaker / Audio Output Picker, Video, Mute */}
                    <div
                      className="vc-ctrl-item vc-audio-anchor"
                      ref={audioMenuRef}
                    >
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.92 }}
                        className={`vc-circle-btn ${isBtActive || isHeadphoneActive ? "is-active-lav" : audioRoute === "speaker" ? "is-active-cream" : ""}`}
                        onClick={handleSpeakerClick}
                        aria-label={
                          hasMultipleOutputs
                            ? "Choose audio output"
                            : audioRoute === "speaker"
                              ? "Switch to earpiece"
                              : "Turn on speaker"
                        }
                        aria-expanded={hasMultipleOutputs ? audioMenuOpen : undefined}
                        aria-pressed={audioRoute !== "earpiece"}
                      >
                        {isHeadphoneActive ? (
                          <Headphones size={21} />
                        ) : isBtActive ? (
                          <Bluetooth size={21} />
                        ) : audioRoute === "speaker" ? (
                          <Volume2 size={22} />
                        ) : (
                          <Volume1 size={22} />
                        )}
                      </motion.button>
                      <span>
                        {isHeadphoneActive
                          ? "Headphones"
                          : isBtActive
                            ? "Bluetooth"
                            : "Speaker"}
                      </span>

                      {renderAudioPopover()}
                    </div>

                    <div className="vc-ctrl-item">
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.92 }}
                        className={`vc-circle-btn ${call.type === "video" ? "is-active-cream" : ""}`}
                        onClick={toggleVideoMode}
                        disabled={switchingMode || call.status !== "answered"}
                        aria-label={
                          call.type === "video"
                            ? "Switch to voice call"
                            : "Switch to video call"
                        }
                      >
                        {call.type === "video" ? (
                          <Video size={22} />
                        ) : (
                          <VideoOff size={22} />
                        )}
                      </motion.button>
                      <span>Video</span>
                    </div>

                    <div className="vc-ctrl-item">
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.92 }}
                        className={`vc-circle-btn ${muted ? "is-active-lav" : ""}`}
                        onClick={toggleMute}
                        aria-label={muted ? "Unmute microphone" : "Mute microphone"}
                        aria-pressed={muted}
                      >
                        {muted ? <MicOff size={22} /> : <Mic size={22} />}
                      </motion.button>
                      <span>Mute</span>
                    </div>

                    {/* Row 2: More, Share, End */}
                    <div className="vc-ctrl-item vc-more-anchor" ref={moreMenuRef}>
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.92 }}
                        className={`vc-circle-btn ${moreOpen ? "is-active-lav" : ""}`}
                        onClick={() => setMoreOpen((open) => !open)}
                        aria-label="More call options"
                        aria-expanded={moreOpen}
                      >
                        <MoreHorizontal size={22} />
                      </motion.button>
                      <span>More</span>
                      <AnimatePresence>
                        {moreOpen && (
                          <motion.div
                            className="vc-more-popover"
                            role="menu"
                            initial={{ opacity: 0, y: 8, scale: 0.94 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={{ opacity: 0, y: 6, scale: 0.94 }}
                            transition={{
                              type: "spring",
                              stiffness: 440,
                              damping: 30,
                            }}
                          >
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setMoreOpen(false);
                                backToChats();
                              }}
                            >
                              <MessageCircle size={16} />
                              <span>Open chat</span>
                            </button>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>

                    <div className="vc-ctrl-item">
                      {!audioReady &&
                      ringingTone &&
                      preferences.ringtoneVolume !== 0 &&
                      (ringingTone !== "incoming"
                        ? preferences.callTones !== false
                        : preferences.ringtone !== "silent") ? (
                        <>
                          <motion.button
                            type="button"
                            whileTap={{ scale: 0.92 }}
                            className="vc-circle-btn is-active-lav"
                            onClick={() =>
                              unlockCallAudio()
                                .then(setAudioReady)
                                .catch(showError)
                            }
                            aria-label="Enable call sound"
                          >
                            <Volume2 size={21} />
                          </motion.button>
                          <span>Sound</span>
                        </>
                      ) : (
                        <>
                          <div className="vc-audio-anchor" ref={screenMenuRef}>
                            <motion.button
                              type="button"
                              whileTap={{ scale: 0.92 }}
                              className={`vc-circle-btn ${screenSharing ? "is-active-cream" : ""}`}
                              onClick={toggleScreenShare}
                              disabled={call.status !== "answered"}
                              aria-label={
                                screenSharing
                                  ? "Stop screen sharing"
                                  : "Share screen"
                              }
                            >
                              <MonitorUp size={21} />
                            </motion.button>
                            {renderScreenPopover()}
                          </div>
                          <span>Share</span>
                        </>
                      )}
                    </div>

                    <div className="vc-ctrl-item">
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.92 }}
                        className="vc-circle-btn is-decline"
                        onClick={() => end(false)}
                        aria-label="End call"
                      >
                        <PhoneOff size={23} />
                      </motion.button>
                      <span>End</span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </motion.div>
      )}
      </AnimatePresence>

      {/* Add Person Bottom Sheet (shared for Voice & Video calls) */}
      <AnimatePresence>
        {addOpen && call && !minimized && (
          <motion.div
            className="vc-add-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={(event) => {
              if (event.target === event.currentTarget) setAddOpen(false);
            }}
          >
            <motion.div
              className="vc-add-sheet"
              role="dialog"
              aria-modal="true"
              aria-label="Add to call"
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{
                type: "spring",
                stiffness: 380,
                damping: 34,
              }}
            >
              <div className="vc-add-head">
                <h3>Manage call</h3>
                <button
                  type="button"
                  className="vc-top-btn is-compact"
                  onClick={() => setAddOpen(false)}
                  aria-label="Close"
                >
                  <X size={17} />
                </button>
              </div>
              <div className="vc-add-search">
                <Search size={15} />
                <input
                  value={addQuery}
                  onChange={(e) => setAddQuery(e.target.value)}
                  placeholder="Search contacts to add…"
                  aria-label="Search contacts"
                />
              </div>
              <div className="vc-add-list">
                {callParticipantEntries.length > 0 && (
                  <div className="vc-manage-section">
                    <div className="vc-manage-label">In this call</div>
                    {callParticipantEntries.map((entry) => (
                      <div className="vc-add-row" key={`manage-${entry.id}`}>
                        <div className="vc-add-avatar-wrap">
                          <Avatar person={entry.person} size={40} />
                        </div>
                        <div className="vc-add-copy">
                          <strong>{entry.person?.name || "Participant"}</strong>
                          <small>
                            {entry.status === "joined"
                              ? "In call"
                              : entry.status === "ringing"
                                ? "Ringing…"
                                : "No answer / Left"}
                          </small>
                        </div>
                        {entry.status === "missed" ? (
                          <button
                            type="button"
                            className="vc-add-btn"
                            onClick={() => inviteToCall(entry.person)}
                          >
                            Ring
                          </button>
                        ) : (
                          <span
                            className={`vc-manage-status ${entry.status === "joined" ? "is-joined" : "is-ringing"}`}
                          >
                            {entry.status === "joined" ? "Connected" : "Ringing"}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
                <div className="vc-manage-label">Add people</div>
                {addLoading ? (
                  <p className="vc-add-empty">Loading contacts…</p>
                ) : filteredAddContacts.length > 0 ? (
                  filteredAddContacts.map((row) => (
                    <div
                      className="vc-add-row"
                      key={String(row.user?._id || row.user?.id || row._id)}
                    >
                      <div className="vc-add-avatar-wrap">
                        <Avatar person={row.user} size={40} />
                        {row.user?.online && (
                          <span
                            className="vc-add-online-dot"
                            aria-label="Online"
                          />
                        )}
                      </div>
                      <div className="vc-add-copy">
                        <strong>{row.user?.name || "Contact"}</strong>
                        <small>
                          {row.user?.username ? `@${row.user.username}` : ""}
                          {row.user?.username && row.user?.online ? " · " : ""}
                          {row.user?.online ? "Online" : ""}
                        </small>
                      </div>
                      <button
                        type="button"
                        className="vc-add-btn"
                        onClick={() => inviteToCall(row.user)}
                      >
                        Add
                      </button>
                    </div>
                  ))
                ) : (
                  <p className="vc-add-empty">
                    {addContacts.length === 0
                      ? "No other contacts available to add."
                      : "No matching contacts found."}
                  </p>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </CallsContext.Provider>
  );
}
