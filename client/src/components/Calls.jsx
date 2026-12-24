import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Camera,
  CameraOff,
  Maximize,
  Maximize2,
  MessageCircle,
  Mic,
  MicOff,
  Minimize2,
  Phone,
  PhoneIncoming,
  PhoneOff,
  PictureInPicture2,
  Share2,
  SwitchCamera,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
} from "lucide-react";
import { useSelector } from "react-redux";
import { useLocation, useNavigate } from "react-router-dom";
import { Avatar } from "./common";
import { emit, refresh, request, showError, socket, store } from "../store";
import { playCallTone, unlockCallAudio } from "../services/callAudio";
import {
  hasActivePushSubscription,
  showLocalNotification,
} from "../services/push";

const Context = createContext(null);
export const useCalls = () => useContext(Context);
const CALL_KEY = "kit-active-call";
const CALL_MIN_KEY = "kit-call-minimized";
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
  const applyingAnswers = useRef(new WeakSet());
  const local = useRef(null);
  const remote = useRef(null);
  const candidates = useRef([]);
  const disconnectTimer = useRef(null);
  const [stream, setStream] = useState(null);
  const [remoteStream, setRemoteStream] = useState(null);
  const [remoteTrackTick, setRemoteTrackTick] = useState(0);
  const pipAudioRef = useRef(null);
  const [connection, setConnection] = useState("Connecting");
  const [muted, setMuted] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(true);
  const [camera, setCamera] = useState(true);
  const [switching, setSwitching] = useState(false);
  const switchingCamera = useRef(false);
  const facingModeRef = useRef("user");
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
  function resetPeer() {
    clearTimeout(disconnectTimer.current);
    if (pc.current) pc.current.onconnectionstatechange = null;
    pc.current?.close();
    pc.current = null;
    remote.current = null;
    candidates.current = [];
    setRemoteStream(null);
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
  function toggleSpeaker() {
    setSpeakerOn((prev) => {
      const next = !prev;
      if (remoteVideo.current) remoteVideo.current.muted = !next;
      return next;
    });
  }
  function toggleCamera() {
    const nextCamera = !cameraRef.current;
    local.current
      ?.getVideoTracks()
      .forEach((track) => (track.enabled = nextCamera));
    cameraRef.current = nextCamera;
    setCamera(nextCamera);
  }
  function cleanup(clearStorage = true) {
    resetPeer();
    releaseWakeLock();
    clearMediaSession();
    exitSystemPip();
    renegotiatingRef.current = false;
    lastRecoveryRef.current = 0;
    local.current?.getTracks().forEach((track) => track.stop());
    local.current = null;
    setStream(null);
    setMuted(false);
    setSpeakerOn(true);
    setCamera(true);
    facingModeRef.current = "user";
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
    const captured = await acquireMedia({
      audio: true,
      video: type === "video" ? { facingMode: "user" } : false,
    });
    if (type === "video") {
      const detected = captured.getVideoTracks()[0]?.getSettings?.().facingMode;
      facingModeRef.current =
        detected === "environment" ? "environment" : "user";
    }
    return captured;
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
  async function peer(id) {
    if (pc.current) return pc.current;
    const iceServers = await request("get", "/calls/ice");
    if (current.current?._id !== id) throw new Error("Call has ended");
    const connection = new RTCPeerConnection({ iceServers });
    pc.current = connection;
    for (const track of local.current?.getTracks() || [])
      connection.addTrack(track, local.current);
    connection.ontrack = (event) => {
      remote.current = event.streams[0] || new MediaStream([event.track]);
      setRemoteStream(remote.current);
    };
    connection.onicecandidate = (event) => {
      if (event.candidate)
        emit("call:ice", { id, signal: event.candidate.toJSON() }).catch(
          showError,
        );
    };
    connection.onconnectionstatechange = () => {
      if (current.current?._id !== id) return;
      setConnection(connection.connectionState);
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
  async function flush(connection) {
    for (const candidate of candidates.current)
      await connection.addIceCandidate(candidate);
    candidates.current = [];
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
    unlockCallAudio().then(setAudioReady).catch(() => {});
    busy.current = true;
    setWorking(true);
    try {
      if (!(await ensureSocket()))
        throw new Error("You're not connected. Try again when you're online.");
      const value = await media(row.type);
      if (current.current?._id !== row._id) { value.getTracks().forEach(track => track.stop()); return; }
      setLocalMedia(value);
      await peer(row._id);
      if (current.current?._id !== row._id) return;
      const accepted = await emit("call:accept", { id: row._id });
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
        update({ ...row, direction: "incoming" });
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
      if (current.current?._id === row._id && !current.current.otherDevice)
        emit("call:alerting", { id: row._id }).catch(() => {});
    };
    const restore = async (row) => {
      clearStale();
      if (row.status === "answered") answerPlayed.current = row._id;
      update(row);
      try {
        await ensureLiveMedia(row.type, row._id);
        if (current.current?._id !== row._id) return;
        if (row.status === "answered") {
          await renegotiatePeer(row, true);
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
    const rejoin = async ({ id }) => {
      const active = current.current;
      if (!active || active._id !== id || active.direction !== "outgoing")
        return;
      try {
        resetPeer();
        const conn = await peer(id);
        const offer = await conn.createOffer();
        await conn.setLocalDescription(offer);
        await emit("call:offer", {
          id,
          signal: { type: offer.type, sdp: offer.sdp },
        });
      } catch (err) {
        showError(err);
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
      if (active.direction === "outgoing")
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
    const offer = async ({ id, signal }) => {
      if (current.current?._id !== id || current.current.otherDevice) return;
      try {
        if (pc.current) resetPeer();
        const connection = await peer(id);
        await connection.setRemoteDescription(signal);
        await flush(connection);
        const answer = await connection.createAnswer();
        await connection.setLocalDescription(answer);
        await emit("call:answer", {
          id,
          signal: { type: answer.type, sdp: answer.sdp },
        });
      } catch (err) {
        showError(err);
        end();
      }
    };
    const answer = async ({ id, signal }) => {
      if (current.current?._id !== id || current.current.otherDevice) return;
      const connection = pc.current;
      if (
        !connection ||
        signal?.type !== "answer" ||
        connection.signalingState !== "have-local-offer" ||
        applyingAnswers.current.has(connection)
      ) return;
      applyingAnswers.current.add(connection);
      try {
        await connection.setRemoteDescription(signal);
        if (pc.current === connection) await flush(connection);
      } catch (err) {
        if (pc.current === connection && current.current?._id === id) {
          showError(err);
          end();
        }
      } finally {
        applyingAnswers.current.delete(connection);
      }
    };
    const ice = async ({ id, signal }) => {
      if (current.current?._id !== id || current.current.otherDevice) return;
      try {
        if (pc.current?.remoteDescription)
          await pc.current.addIceCandidate(signal);
        else candidates.current.push(signal);
      } catch (err) {
        showError(err);
      }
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
  const connectionLost = !call?.otherDevice && call?.status === "answered" && (!online || ["disconnected", "failed"].includes(connection));
  useEffect(() => {
    const tone = ringingTone || (connectionLost ? "unavailable" : null);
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
      if (remoteStream) el.play?.().catch(() => {});
      const keepPlaying = () => el.play?.().catch(() => {});
      el.addEventListener("leavepictureinpicture", keepPlaying);
      return () => el.removeEventListener("leavepictureinpicture", keepPlaying);
    }
  }, [remoteStream, call?.status, minimized]);
  useEffect(() => {
    const audioEl = pipAudioRef.current;
    if (!audioEl) return;
    if (audioEl.srcObject !== remoteStream) audioEl.srcObject = remoteStream;
    if (remoteStream) audioEl.play?.().catch(() => {});
  }, [remoteStream, minimized, call?.status, speakerOn]);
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
          title: call.peer?.name || "Your contact",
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
        if (active.type === "video") enterSystemPip();
        return;
      }
      requestWakeLock();
      exitSystemPip();
      remoteVideo.current?.play?.().catch(() => {});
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
  async function switchCamera() {
    const streamNow = local.current;
    if (!streamNow || switchingCamera.current) return;
    switchingCamera.current = true;
    setSwitching(true);
    let stoppedTrack = false;
    const oldTrack = streamNow.getVideoTracks()[0];
    const previousDeviceId = oldTrack?.getSettings?.().deviceId;
    const wasEnabled = oldTrack ? oldTrack.enabled : camera;
    const videoSender = pc.current
      ?.getSenders()
      .find((sender) => sender.track?.kind === "video" || sender.track === oldTrack);

    try {
      const devices = (await navigator.mediaDevices.enumerateDevices()).filter(
        (device) => device.kind === "videoinput",
      );
      if (devices.length < 2) return;

      const currentFacing =
        oldTrack?.getSettings?.().facingMode || facingModeRef.current || "user";
      const targetFacing =
        currentFacing === "environment" ? "user" : "environment";
      const currentIndex = devices.findIndex(
        (device) => device.deviceId === previousDeviceId,
      );
      const otherDevices = [];
      const start = currentIndex >= 0 ? currentIndex + 1 : 0;
      for (let i = 0; i < devices.length; i += 1) {
        const candidate = devices[(start + i) % devices.length];
        if (candidate?.deviceId && candidate.deviceId !== previousDeviceId) {
          otherDevices.push(candidate);
        }
      }

      // Stop the active video track first because mobile/single-ISP hardware rejects opening
      // a second camera stream with NotReadableError ("Could not start video source").
      if (oldTrack) {
        streamNow.removeTrack(oldTrack);
        oldTrack.stop();
        stoppedTrack = true;
        await new Promise((resolve) => setTimeout(resolve, 60));
      }

      const attempts = [
        { constraint: { facingMode: { exact: targetFacing } }, facing: targetFacing },
        ...otherDevices.map((device) => ({
          constraint: { deviceId: { exact: device.deviceId } },
          facing: null,
        })),
      ];

      let fresh = null;
      let usedFacing = null;
      let lastError = null;
      for (const attempt of attempts) {
        try {
          const candidateStream = await acquireMedia({ video: attempt.constraint });
          const candidateId = candidateStream
            .getVideoTracks()[0]
            ?.getSettings?.().deviceId;
          if (
            previousDeviceId &&
            candidateId &&
            candidateId === previousDeviceId &&
            otherDevices.length > 0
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

      if (!fresh) throw lastError || new Error("Could not switch camera.");
      if (local.current !== streamNow || !current.current) {
        fresh.getTracks().forEach((t) => t.stop());
        return;
      }

      const next = fresh.getVideoTracks()[0];
      next.enabled = wasEnabled;
      const detectedFacing = next.getSettings?.().facingMode;
      if (detectedFacing === "user" || detectedFacing === "environment") {
        facingModeRef.current = detectedFacing;
      } else if (usedFacing) {
        facingModeRef.current = usedFacing;
      }

      if (videoSender) await videoSender.replaceTrack(next);
      streamNow.addTrack(next);
      setStream(new MediaStream(streamNow.getTracks()));
    } catch (err) {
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
              : { facingMode: "user" },
          }).catch(() => acquireMedia({ video: true }));
          const restoredTrack = fallback?.getVideoTracks()[0];
          if (restoredTrack && local.current === streamNow && current.current) {
            restoredTrack.enabled = wasEnabled;
            await videoSender?.replaceTrack(restoredTrack);
            streamNow.addTrack(restoredTrack);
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
    call.type === "video" &&
    call.status === "answered";
  const attachRemoteVideo = (videoEl) => {
    remoteVideo.current = videoEl;
    if (videoEl && remoteStream && videoEl.srcObject !== remoteStream) {
      videoEl.srcObject = remoteStream;
    }
    if (videoEl && remoteStream) {
      videoEl.play?.().catch(() => {});
    }
  };
  const showVoicePipPill = Boolean(call) && minimized && !isVideoAnswered;
  const hasRemoteVideoTrack = (() => {
    void remoteTrackTick;
    return Boolean(
      remoteStream
        ?.getVideoTracks?.()
        .some((track) => track.readyState === "live" && track.enabled),
    );
  })();

  return (
    <Context.Provider value={{ start }}>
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
                  {call.peer?.name || "Your contact"}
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
              <audio ref={remoteVideo} autoPlay muted={!speakerOn} />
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
          onPointerDown={startDockDrag}
          onClick={() => {
            if (minimized && !pipDidDragRef.current) setMinimized(false);
          }}
          initial={minimized ? { opacity: 0, scale: 0.85 } : false}
          animate={
            minimized
              ? {
                  opacity: 1,
                  scale: 1,
                  ...(dockPos ? { left: dockPos.x, top: dockPos.y } : {}),
                }
              : { opacity: 1, scale: 1 }
          }
          exit={{ opacity: 0, scale: 0.85 }}
          transition={
            pipDraggingRef.current
              ? { duration: 0 }
              : { type: "spring", stiffness: 360, damping: 32 }
          }
          style={
            minimized && dockPos
              ? {
                  right: "auto",
                  bottom: "auto",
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
                  muted
                  style={{ opacity: hasRemoteVideoTrack ? 1 : 0 }}
                />
                <audio ref={pipAudioRef} autoPlay muted={!speakerOn} />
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
            <>
              <div className="call-header">
                <div className="call-heading">
                  <strong>{`Kit · ${call.type} call`}</strong>
                  <span role="status">{statusText}</span>
                </div>
                <button
                  className="call-minimize"
                  type="button"
                  onClick={backToChats}
                  aria-label="Minimize call and return to chats"
                  title="Back to chats"
                >
                  <MessageCircle size={20} />
                  <span>Back to chats</span>
                </button>
              </div>
              <div className="video-frame">
                <video ref={attachRemoteVideo} autoPlay playsInline />
                <video
                  ref={localVideo}
                  className="local-video"
                  muted
                  autoPlay
                  playsInline
                />
              </div>
              <div className="call-controls">
                  <button
                    className="call-button"
                    onClick={toggleMute}
                    aria-label={muted ? "Unmute" : "Mute"}
                  >
                    {muted ? <MicOff /> : <Mic />}
                  </button>
                  <button
                    className="call-button"
                    onClick={toggleCamera}
                    aria-label="Toggle camera"
                  >
                    {camera ? <Camera /> : <CameraOff />}
                  </button>
                  <button
                    className="call-button"
                    onClick={switchCamera}
                    disabled={switching}
                    aria-label="Switch camera"
                  >
                    <SwitchCamera />
                  </button>
                  <button
                    className="call-button"
                    onClick={() =>
                      remoteVideo.current
                        ?.requestFullscreen?.()
                        .catch(showError)
                    }
                    aria-label="Fullscreen"
                  >
                    <Maximize />
                  </button>
                  {(document.pictureInPictureEnabled ||
                    typeof HTMLVideoElement?.prototype
                      ?.webkitSetPresentationMode === "function") && (
                    <button
                      className="call-button"
                      aria-label="Picture in picture"
                      onClick={() =>
                        enterSystemPip().then((ok) => {
                          if (!ok)
                            showError(
                              new Error(
                                "Picture-in-picture is unavailable on this browser.",
                              ),
                            );
                        })
                      }
                    >
                      <PictureInPicture2 />
                    </button>
                  )}
                  <button
                    className="call-button decline"
                    onClick={() => end(false)}
                    aria-label="End call"
                  >
                    <PhoneOff />
                  </button>
                </div>
            </>
          ) : (
            /* Redesigned Full-Screen Voice / Ringing Call UI */
            <div className="vc-shell">
              {/* Layer 1: Deep Ambient Lighting */}
              <div className="vc-ambient-glows" aria-hidden="true">
                <span className="vc-glow vc-glow-top" />
                <span className="vc-glow vc-glow-bottom" />
              </div>

              {/* Layer 2: Micro-Pattern Doodle Watermark */}
              <div className="vc-doodle-layer" aria-hidden="true" />

              {/* Layer 4: Soft Floating Micro-Particles */}
              <div className="vc-particles" aria-hidden="true">
                {[
                  ["12%", "18%", 4, 0, 9.5],
                  ["84%", "16%", 3, 1.2, 11],
                  ["22%", "42%", 3, 0.6, 10.2],
                  ["76%", "38%", 5, 2.1, 12],
                  ["10%", "68%", 4, 1.4, 9.8],
                  ["88%", "64%", 3, 0.3, 10.6],
                  ["32%", "26%", 3, 2.8, 11.4],
                  ["68%", "24%", 4, 1.8, 10],
                  ["18%", "82%", 3, 0.9, 12.2],
                  ["80%", "78%", 4, 2.4, 9.4],
                ].map(([left, top, size, delay, dur], idx) => (
                  <motion.span
                    key={idx}
                    className={`vc-particle ${idx % 2 ? "is-lav" : "is-cream"}`}
                    style={{ left, top, width: size, height: size }}
                    animate={{
                      y: [0, -18, 0],
                      x: [0, idx % 2 ? 8 : -8, 0],
                      opacity: [0.06, 0.16, 0.06],
                    }}
                    transition={{
                      duration: dur,
                      delay,
                      repeat: Infinity,
                      ease: "easeInOut",
                    }}
                  />
                ))}
              </div>

              {/* Layer 3: Subtle static + breathing orbital base rings */}
              <div className="vc-orbit-bg" aria-hidden="true">
                <span className="vc-orbit ring-a" />
                <span className="vc-orbit ring-b" />
                <span className="vc-orbit ring-c" />
                <span className="vc-orbit ring-d" />
              </div>

              {/* Minimal Top Header */}
              <header className="vc-topbar">
                <button
                  type="button"
                  className={isIncomingRinging ? "vc-top-btn is-compact" : "vc-top-btn"}
                  onClick={backToChats}
                  aria-label="Minimize call"
                  title="Minimize"
                >
                  <Minimize2 size={17} />
                </button>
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
                    <h2>{call.peer?.name || "Your contact"}</h2>
                    <span
                      role="status"
                      className={`vc-status ${call.status === "answered" && !connectionLost ? "is-connected" : ""}`}
                    >
                      {call.status === "answered" && !connectionLost
                        ? clock
                        : call.status === "ringing"
                          ? call.recipientReachable !== false
                            ? "Ringing…"
                            : "Calling…"
                          : statusText}
                    </span>
                  </div>
                )}
                <span
                  className={`vc-net-indicator ${canSignal ? "is-ok" : "is-warn"}`}
                  title={canSignal ? "Connected" : "Reconnecting"}
                  aria-label={canSignal ? "Connected" : "Reconnecting"}
                >
                  {canSignal ? <Wifi size={16} /> : <WifiOff size={16} />}
                </span>
              </header>

              {/* Centered Caller Avatar with Cream Ring & Multi-Layered Ripple Waves */}
              <div className="vc-avatar-stage">
                <div className="vc-avatar-wrap">
                  {[0, 0.85, 1.7, 2.55].map((delay, idx) => (
                    <motion.span
                      key={idx}
                      className={`vc-pulse-ring ${idx % 2 ? "is-lav" : "is-cream"}`}
                      aria-hidden="true"
                      animate={
                        call.status === "ringing"
                          ? { scale: [1, 1.35, 1.65], opacity: [0.35, 0.15, 0] }
                          : { scale: [1, 1.24, 1.45], opacity: [0.16, 0.08, 0] }
                      }
                      transition={{
                        duration: call.status === "ringing" ? 3.2 : 4.6,
                        delay: call.status === "ringing" ? delay : delay * 1.4,
                        repeat: Infinity,
                        ease: "easeOut",
                      }}
                    />
                  ))}
                  {call.status === "ringing" && (
                    <motion.span
                      className="vc-direct-pulse"
                      aria-hidden="true"
                      animate={{ scale: [1, 1.18, 1], opacity: [0.45, 0.12, 0.45] }}
                      transition={{
                        duration: 1.8,
                        repeat: Infinity,
                        ease: "easeInOut",
                      }}
                    />
                  )}
                  <div className="vc-avatar-ring">
                    <Avatar person={call.peer} size={190} />
                  </div>
                </div>
                {isIncomingRinging && (
                  <div className="vc-incoming-identity">
                    <h1>{call.peer?.name || "Your contact"}</h1>
                    <span>
                      {call.peer?.username
                        ? `@${call.peer.username} · Ringing…`
                        : "Ringing…"}
                    </span>
                  </div>
                )}
                {!call.otherDevice && <audio ref={remoteVideo} autoPlay muted={!speakerOn} />}
              </div>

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
                    {/* Row 1: Speaker, Video, Mute */}
                    <div className="vc-ctrl-item">
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.92 }}
                        className={`vc-circle-btn ${!speakerOn ? "is-active-lav" : ""}`}
                        onClick={toggleSpeaker}
                        aria-label={speakerOn ? "Mute speaker" : "Unmute speaker"}
                        aria-pressed={!speakerOn}
                      >
                        {speakerOn ? <Volume2 size={22} /> : <VolumeX size={22} />}
                      </motion.button>
                      <span>Speaker</span>
                    </div>

                    <div className="vc-ctrl-item">
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.92 }}
                        className={`vc-circle-btn ${call.type === "video" && !camera ? "is-active-cream" : ""}`}
                        onClick={call.type === "video" ? toggleCamera : undefined}
                        disabled={call.type !== "video"}
                        aria-label="Video camera"
                      >
                        {call.type === "video" && !camera ? (
                          <CameraOff size={22} />
                        ) : (
                          <Camera size={22} />
                        )}
                      </motion.button>
                      <span>Video</span>
                    </div>

                    <div className="vc-ctrl-item">
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.92 }}
                        className={`vc-circle-btn ${muted ? "is-active-cream" : ""}`}
                        onClick={toggleMute}
                        aria-label={muted ? "Unmute microphone" : "Mute microphone"}
                        aria-pressed={muted}
                      >
                        {muted ? <MicOff size={22} /> : <Mic size={22} />}
                      </motion.button>
                      <span>Mute</span>
                    </div>

                    {/* Row 2: Minimize, Share/Sound, End */}
                    <div className="vc-ctrl-item">
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.92 }}
                        className="vc-circle-btn"
                        onClick={backToChats}
                        aria-label="Minimize call"
                      >
                        <Minimize2 size={21} />
                      </motion.button>
                      <span>Minimize</span>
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
                              unlockCallAudio().then(setAudioReady).catch(showError)
                            }
                            aria-label="Enable call sound"
                          >
                            <Volume2 size={21} />
                          </motion.button>
                          <span>Sound</span>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="vc-circle-btn"
                            disabled
                            aria-label="Screen sharing unavailable"
                          >
                            <Share2 size={20} />
                          </button>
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
    </Context.Provider>
  );
}
