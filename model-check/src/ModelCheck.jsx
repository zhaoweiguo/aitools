import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  CameraOff,
  CheckCircle2,
  CircleDashed,
  Clock3,
  Eye,
  EyeOff,
  Gauge,
  LoaderCircle,
  Mic,
  MicOff,
  Play,
  Radio,
  RotateCcw,
  ShieldCheck,
  Square,
  Video,
  XCircle,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useToolHistory } from "../../shared/history/use-tool-history.js";
import HistoryDrawer, { HistoryButton } from "../../shared/history/HistoryDrawer.jsx";
import {
  analyzeSdp,
  buildCommentaryEvent,
  buildModelCheckHistoryMetadata,
  buildQwenResponseCreate,
  buildQwenUserMessage,
  buildSessionCloseEvent,
  buildSessionUpdate,
  buildWebRtcSessionRequest,
  canReceiveMedia,
  canSendMedia,
  CHECK_DEFINITIONS,
  createInitialChecks,
  EAGERNESS_OPTIONS,
  extractEventError,
  extractUsage,
  formatUsage,
  getEventSummary,
  getModelPreset,
  isAllowedHistoryCheck,
  LIVE_HISTORY_VERSION,
  makeEventId,
  MODEL_PRESETS,
  normalizeApiKey,
  normalizeSessionEndpoint,
  normalizeStableChecks,
  parseLiveEvent,
  parseWebRtcAnswer,
} from "./model-utils.js";

const STATUS_LABELS = {
  pending: "等待中",
  running: "检测中",
  pass: "通过",
  fail: "未通过",
  error: "请求失败",
  cancelled: "已结束",
};

const VOICE_PROMPT =
  "请用一句简短的话向用户问好，并说明你已经准备好进行实时语音和视频对话。";
const VIDEO_PROMPT =
  "请查看当前摄像头画面，并用一句简短的话说明你看到了什么。";

function StatusIcon({ status, size = 16 }) {
  if (status === "pass") return <CheckCircle2 size={size} />;
  if (status === "fail") return <XCircle size={size} />;
  if (status === "error") return <AlertTriangle size={size} />;
  if (status === "running") {
    return <LoaderCircle className="mc-spin" size={size} />;
  }
  return <CircleDashed size={size} />;
}

function getVerdict(checks, running, startedOnce) {
  const values = Object.values(checks);
  const passed = values.filter((item) => item.status === "pass").length;
  const errors = values.filter((item) => item.status === "error").length;

  if (running) return { label: "实时检测中", tone: "running" };
  if (!startedOnce && !passed && !errors) {
    return { label: "未检测", tone: "idle" };
  }
  if (passed === values.length) return { label: "模型可用", tone: "pass" };
  if (passed > 0) return { label: "部分能力可用", tone: "warn" };
  if (errors === values.length) return { label: "无法连接", tone: "error" };
  return { label: "可用性较低", tone: "error" };
}

function waitForIceGathering(pc, signal, timeoutMs = 2500) {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(resolve, timeoutMs);
    const finish = (error) => {
      window.clearTimeout(timer);
      pc.removeEventListener("icegatheringstatechange", onChange);
      signal.removeEventListener("abort", onAbort);
      if (error) reject(error);
      else resolve();
    };
    const onChange = () => {
      if (pc.iceGatheringState === "complete") finish();
    };
    const onAbort = () => finish(new Error("检测已取消。"));
    pc.addEventListener("icegatheringstatechange", onChange);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function preferCodec(pc, kind, preferredCodec) {
  if (
    typeof RTCRtpSender === "undefined" ||
    !RTCRtpSender.getCapabilities
  ) {
    return false;
  }
  const capabilities = RTCRtpSender.getCapabilities(kind);
  const codecs = capabilities?.codecs || [];
  if (!codecs.length) return true;
  const preferred = codecs.filter((codec) =>
    new RegExp(`^${kind}/${preferredCodec}$`, "i").test(codec.mimeType),
  );
  const selected = preferred.length ? preferred : codecs;
  const transceiver = pc.getTransceivers().find(
    (item) =>
      item.sender?.track?.kind === kind ||
      item.receiver?.track?.kind === kind,
  );
  if (transceiver?.setCodecPreferences) {
    transceiver.setCodecPreferences(selected);
  }
  return preferred.length > 0;
}

function disposeSession(active) {
  if (!active || active.disposed) return;
  active.disposed = true;
  active.controller?.abort();
  for (const timer of active.timers || []) window.clearTimeout(timer);
  active.timers = [];
  active.cancelled = true;

  if (
    active.preset.protocol === "gpt-live" &&
    active.dataChannel?.readyState === "open"
  ) {
    try {
      active.dataChannel.send(JSON.stringify(buildSessionCloseEvent()));
    } catch {
      // Closing the transport still releases the session.
    }
  }
  active.channels?.forEach((channel) => channel.close());
  active.dataChannel?.close();
  active.pc?.close();
  active.stream?.getTracks().forEach((track) => track.stop());
}

function appendTranscript(previous, delta) {
  return `${previous || ""}${delta || ""}`.slice(-1200);
}

export default function ModelCheck() {
  const initialPreset = getModelPreset("gpt-live-1.2");
  const [presetId, setPresetId] = useState(initialPreset.id);
  const [endpoint, setEndpoint] = useState(initialPreset.endpoint);
  const [model, setModel] = useState(initialPreset.model);
  const [voice, setVoice] = useState(initialPreset.voice);
  const [speechEagerness, setSpeechEagerness] = useState("medium");
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [includeVideo, setIncludeVideo] = useState(true);
  const [checks, setChecks] = useState(createInitialChecks);
  const [events, setEvents] = useState([]);
  const [usage, setUsage] = useState({ seconds: 0, totalTokens: 0 });
  const [running, setRunning] = useState(false);
  const [startedOnce, setStartedOnce] = useState(false);
  const [formError, setFormError] = useState("");
  const [transportError, setTransportError] = useState("");
  const [mediaStream, setMediaStream] = useState(null);
  const [remoteAudio, setRemoteAudio] = useState(null);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [microphoneOn, setMicrophoneOn] = useState(false);

  const activeSessionRef = useRef(null);
  const audioElementRef = useRef(null);
  const videoElementRef = useRef(null);
  const preset = getModelPreset(presetId);

  const historySnapshot = useMemo(
    () => ({
      schemaVersion: LIVE_HISTORY_VERSION,
      presetId,
      endpoint,
      model,
      voice,
      speechEagerness,
      includeVideo,
      checks,
    }),
    [
      presetId,
      endpoint,
      model,
      voice,
      speechEagerness,
      includeVideo,
      checks,
    ],
  );
  const history = useToolHistory({
    toolId: "model-check",
    snapshot: historySnapshot,
    hasContent: startedOnce || events.length > 0,
    buildMetadata: () =>
      buildModelCheckHistoryMetadata({
        endpoint,
        model,
        checks,
      }),
    onRestore: (payload = {}) => {
      closeActiveSession(false);
      if (payload.schemaVersion !== LIVE_HISTORY_VERSION) {
        const fallback = getModelPreset("gpt-live-1.2");
        setPresetId(fallback.id);
        setEndpoint(fallback.endpoint);
        setModel(fallback.model);
        setVoice(fallback.voice);
        setSpeechEagerness("medium");
        setIncludeVideo(true);
        setApiKey("");
        setShowKey(false);
        setChecks(createInitialChecks());
        setEvents([]);
        setUsage({ seconds: 0, totalTokens: 0 });
        setStartedOnce(false);
        setFormError("");
        setTransportError("");
        setAudioBlocked(false);
        setRunning(false);
        setMediaStream(null);
        setRemoteAudio(null);
        setMicrophoneOn(false);
        setCameraOn(false);
        return;
      }
      const restoredPreset = getModelPreset(payload.presetId);
      setPresetId(restoredPreset.id);
      setEndpoint(payload.endpoint || restoredPreset.endpoint);
      setModel(payload.model || restoredPreset.model);
      setVoice(payload.voice || restoredPreset.voice);
      setSpeechEagerness(
        EAGERNESS_OPTIONS.some((item) => item.id === payload.speechEagerness)
          ? payload.speechEagerness
          : "medium",
      );
      setApiKey("");
      setShowKey(false);
      setIncludeVideo(payload.includeVideo !== false);
      const restored = normalizeStableChecks(payload.checks || {});
      setChecks({
        ...createInitialChecks(),
        ...Object.fromEntries(
          CHECK_DEFINITIONS.flatMap((definition) => {
            const check = restored[definition.id];
            return check && isAllowedHistoryCheck(check)
              ? [[definition.id, check]]
              : [];
          }),
        ),
      });
      setEvents([]);
      setUsage({ seconds: 0, totalTokens: 0 });
      setStartedOnce(Boolean(Object.keys(restored).length));
      setFormError("");
      setTransportError("");
      setAudioBlocked(false);
      setRunning(false);
      setMediaStream(null);
      setRemoteAudio(null);
      setMicrophoneOn(false);
      setCameraOn(false);
    },
    onNew: () => {
      closeActiveSession(false);
      setApiKey("");
      setShowKey(false);
      setChecks(createInitialChecks());
      setEvents([]);
      setUsage({ seconds: 0, totalTokens: 0 });
      setStartedOnce(false);
      setFormError("");
      setTransportError("");
      setAudioBlocked(false);
      setRunning(false);
      setMediaStream(null);
      setRemoteAudio(null);
      setMicrophoneOn(false);
      setCameraOn(false);
    },
  });

  useEffect(() => {
    if (videoElementRef.current) {
      videoElementRef.current.srcObject = mediaStream;
    }
  }, [mediaStream, cameraOn]);

  useEffect(() => {
    if (!audioElementRef.current) return;
    audioElementRef.current.srcObject = remoteAudio;
    if (!remoteAudio) return;
    audioElementRef.current.play().catch(() => setAudioBlocked(true));
  }, [remoteAudio]);

  useEffect(() => {
    const active = activeSessionRef.current;
    if (!active || active.disposed) return;
    if (
      !active.started ||
      active.dataChannel?.readyState !== "open"
    ) {
      return;
    }
    if (
      active.preset.protocol === "gpt-live" &&
      includeVideo &&
      active.videoSend &&
      !active.videoPromptSent
    ) {
      active.videoPromptSent = true;
      sendEvent(
        active,
        buildCommentaryEvent(VIDEO_PROMPT, "model-check-video"),
      );
    }
  }, [includeVideo, running]);

  useEffect(
    () => () => {
      const active = activeSessionRef.current;
      if (!active) return;
      active.cancelled = true;
      disposeSession(active);
      activeSessionRef.current = null;
    },
    [],
  );

  function patchCheck(id, updates) {
    setChecks((current) => ({
      ...current,
      [id]: { ...(current[id] || createInitialChecks()[id]), ...updates },
    }));
  }

  function recordEvent(event) {
    setEvents((current) => [
      ...current.slice(-79),
      {
        type: event.type || "unknown",
        at: Date.now(),
        summary: getEventSummary(event),
      },
    ]);
  }

  function failActiveSession(active, message, checkId = "handshake") {
    if (!active || active.disposed || active !== activeSessionRef.current) {
      return;
    }
    setTransportError(message);
    patchCheck(checkId, {
      status: "error",
      detail: "实时会话失败",
      error: message,
    });
    disposeSession(active);
    activeSessionRef.current = null;
    setRunning(false);
    setMediaStream(null);
    setRemoteAudio(null);
    setMicrophoneOn(false);
    setCameraOn(false);
  }

  function sendEvent(active, event) {
    if (
      !active ||
      active.disposed ||
      active.dataChannel?.readyState !== "open"
    ) {
      return false;
    }
    active.dataChannel.send(JSON.stringify(event));
    return true;
  }

  function sendQwenPrompt(active, content, prefix) {
    if (active.preset.protocol !== "qwen-omni") return false;
    const sent = sendEvent(
      active,
      buildQwenUserMessage(content, makeEventId(`${prefix}-input`)),
    );
    if (!sent) return false;
    return sendEvent(
      active,
      buildQwenResponseCreate(makeEventId(`${prefix}-response`)),
    );
  }

  function startQwenInstructions(active) {
    if (active.preset.protocol !== "qwen-omni") return;
    if (!sendQwenPrompt(active, VOICE_PROMPT, "voice")) {
      window.setTimeout(() => {
        if (!active.disposed && !active.voicePromptSent) {
          active.voicePromptSent = sendQwenPrompt(
            active,
            VOICE_PROMPT,
            "voice",
          );
        }
      }, 500);
      return;
    }
    active.voicePromptSent = true;
  }

  function handleQwenEvent(active, event) {
    if (event.type === "session.created") {
      active.sessionCreated = true;
      active.sessionId = event.session?.id || active.sessionId;
      if (!active.updateSent) {
        active.updateSent = true;
        const sendUpdate = () => {
          if (active.disposed || active.dataChannel?.readyState !== "open") {
            return;
          }
          sendEvent(active, active.sessionUpdate);
        };
        if (!sendEvent(active, active.sessionUpdate)) {
          active.timers.push(window.setTimeout(sendUpdate, 300));
        }
      }
      return;
    }

    if (event.type === "session.updated") {
      active.started = true;
      active.modelReady = true;
      patchCheck("handshake", {
        status: "pass",
        detail: `会话 ${active.sessionId || "已创建"} 配置已生效`,
      });
      const tracks = active.stream?.getTracks() || [];
      Promise.all(
        tracks.map((track) => {
          const sender = active.senders?.get(track.kind);
          return sender?.replaceTrack ? sender.replaceTrack(track) : null;
        }),
      )
        .then(() => {
          if (active.disposed) return;
          if (active.audioSend) {
            patchCheck("voice-input", {
              status: "pass",
              detail: "麦克风音频轨道已挂载",
            });
          }
          if (active.videoSend) {
            patchCheck("video-input", {
              status: "pass",
              detail: "摄像头视频轨道已挂载",
            });
          }
          if (active.audioReceive) {
            patchCheck("voice-output", {
              status: "pass",
              detail: "服务端已协商语音输出通道",
            });
          }
          if (active.audioSend && active.audioReceive) {
            patchCheck("duplex", {
              status: "pass",
              detail: "音频发送与接收通道均已协商",
            });
          }
          startQwenInstructions(active);
        })
        .catch((error) =>
          failActiveSession(
            active,
            error instanceof Error ? error.message : "无法挂载媒体轨道。",
          ),
        );
      return;
    }

    if (event.type === "response.created") {
      patchCheck("voice-output", {
        status: "pass",
        detail: "模型已开始生成实时语音响应",
      });
      return;
    }

    if (
      event.type === "response.audio_transcript.delta" ||
      event.type === "response.text.delta"
    ) {
      setChecks((current) => ({
        ...current,
        "output-transcript": {
          ...current["output-transcript"],
          status: "pass",
          detail: "收到模型输出文本",
          transcript: appendTranscript(
            current["output-transcript"]?.transcript,
            event.delta,
          ),
        },
      }));
      return;
    }

    if (event.type === "response.audio_transcript.done") {
      setChecks((current) => ({
        ...current,
        "output-transcript": {
          ...current["output-transcript"],
          status: "pass",
          detail: "收到完整的模型输出转写",
          transcript: event.transcript || current["output-transcript"]?.transcript,
        },
      }));
      return;
    }

    if (event.type === "response.text.done") {
      setChecks((current) => ({
        ...current,
        "output-transcript": {
          ...current["output-transcript"],
          status: "pass",
          detail: "收到完整的模型文本输出",
          transcript: event.text || current["output-transcript"]?.transcript,
        },
      }));
      return;
    }

    if (
      event.type ===
      "conversation.item.input_audio_transcription.delta"
    ) {
      setChecks((current) => ({
        ...current,
        "voice-input": {
          ...current["voice-input"],
          transcript: appendTranscript(
            current["voice-input"]?.transcript,
            event.stash || event.text || "",
          ),
        },
      }));
      return;
    }

    if (
      event.type ===
      "conversation.item.input_audio_transcription.completed"
    ) {
      setChecks((current) => ({
        ...current,
        "voice-input": {
          ...current["voice-input"],
          transcript:
            event.transcript || current["voice-input"]?.transcript,
        },
      }));
      return;
    }

    if (event.type === "input_audio_buffer.speech_started") {
      patchCheck("voice-input", {
        status: "pass",
        detail: "服务端检测到麦克风语音输入",
      });
      return;
    }

    if (event.type === "response.done") {
      const nextUsage = extractUsage(event);
      if (nextUsage) setUsage(nextUsage);
      if (
        includeVideo &&
        active.videoSend &&
        !active.videoPromptSent &&
        active.voicePromptSent
      ) {
        active.videoPromptSent = true;
        sendQwenPrompt(active, VIDEO_PROMPT, "video");
      }
      return;
    }

    if (event.type === "error") {
      failActiveSession(active, extractEventError(event));
    }
  }

  function handleGptEvent(active, event) {
    if (event.type === "session.started") {
      active.started = true;
      active.sessionId = event.session?.id || active.sessionId;
      patchCheck("handshake", {
        status: "pass",
        detail: `会话 ${active.sessionId || "已创建"} 已启动`,
      });
      if (!active.voicePromptSent) {
        active.voicePromptSent = sendEvent(
          active,
          buildCommentaryEvent(
            VOICE_PROMPT,
            "model-check-voice",
          ),
        );
      }
      if (includeVideo && active.videoSend && !active.videoPromptSent) {
        active.videoPromptSent = sendEvent(
          active,
          buildCommentaryEvent(
            VIDEO_PROMPT,
            "model-check-video",
          ),
        );
      }
      return;
    }

    if (event.type === "session.output_transcript.delta") {
      setChecks((current) => ({
        ...current,
        "output-transcript": {
          ...current["output-transcript"],
          status: "pass",
          detail: "收到模型输出语音转写",
          transcript: appendTranscript(
            current["output-transcript"]?.transcript,
            event.delta,
          ),
        },
      }));
      return;
    }

    if (event.type === "session.input_transcript.delta") {
      setChecks((current) => ({
        ...current,
        "voice-input": {
          ...current["voice-input"],
          transcript: appendTranscript(
            current["voice-input"]?.transcript,
            event.delta,
          ),
        },
      }));
      return;
    }

    if (event.type === "session.commentary.appended") {
      return;
    }

    if (
      event.type === "session.usage.updated" ||
      event.type === "session.closed"
    ) {
      const nextUsage = extractUsage(event);
      if (nextUsage) setUsage(nextUsage);
      if (event.type === "session.closed" && !active.cancelled) {
        failActiveSession(
          active,
          `会话由服务端关闭：${event.reason || "unknown"}`,
        );
      }
      return;
    }

    if (event.type === "error") {
      failActiveSession(active, extractEventError(event));
    }
  }

  function handleServerEvent(active, event, channel) {
    if (!active || active.disposed) return;
    if (
      channel &&
      ["session.created", "session.started"].includes(event.type)
    ) {
      active.dataChannel = channel;
    }
    recordEvent(event);
    if (event.type === "error") {
      failActiveSession(active, extractEventError(event));
      return;
    }
    const nextUsage = extractUsage(event);
    if (nextUsage) setUsage(nextUsage);
    if (active.preset.protocol === "qwen-omni") {
      handleQwenEvent(active, event);
    } else {
      handleGptEvent(active, event);
    }
  }

  function bindDataChannel(active, channel) {
    active.channels.add(channel);
    channel.addEventListener("message", ({ data }) => {
      try {
        handleServerEvent(active, parseLiveEvent(data), channel);
      } catch (error) {
        failActiveSession(
          active,
          error instanceof Error ? error.message : "无法解析 Live 事件。",
        );
      }
    });
    channel.addEventListener("close", () => {
      active.channels.delete(channel);
      if (
        !active.disposed &&
        !active.cancelled &&
        channel === active.dataChannel &&
        active === activeSessionRef.current
      ) {
        failActiveSession(active, "事件数据通道已关闭。");
      }
    });
    if (channel.readyState === "open") {
      patchCheck("handshake", {
        status: active.started ? "pass" : "running",
        detail: active.started
          ? "事件数据通道已打开"
          : "数据通道已打开，等待会话初始化",
      });
    } else {
      channel.addEventListener("open", () => {
        if (active.disposed) return;
        patchCheck("handshake", {
          status: active.started ? "pass" : "running",
          detail: active.started
            ? "事件数据通道已打开"
            : "数据通道已打开，等待会话初始化",
        });
      });
    }
  }

  async function updateSessionConfig() {
    const current = getModelPreset(presetId);
    let url;
    let sessionUpdate;
    let requestApiKey;
    try {
      url = normalizeSessionEndpoint(endpoint, current.protocol);
      requestApiKey = normalizeApiKey(apiKey);
      sessionUpdate = buildSessionUpdate({
        protocol: current.protocol,
        model,
        voice,
        speechEagerness,
        instructions:
          "You are being checked for real-time voice and video availability. Answer concisely and naturally.",
      });
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "配置有误。");
      return null;
    }
    return { current, url, sessionUpdate, requestApiKey };
  }

  async function startSession() {
    if (activeSessionRef.current) return;

    const config = await updateSessionConfig();
    if (!config) return;
    const { current, url, sessionUpdate, requestApiKey } = config;

    if (!navigator.mediaDevices?.getUserMedia) {
      setFormError("当前浏览器不支持麦克风和摄像头访问。");
      return;
    }

    const active = {
      preset: current,
      controller: new AbortController(),
      timers: [],
      disposed: false,
      cancelled: false,
      started: false,
      voicePromptSent: false,
      videoPromptSent: false,
      sessionUpdate,
      channels: new Set(),
      senders: new Map(),
    };
    activeSessionRef.current = active;

    setFormError("");
    setTransportError("");
    setStartedOnce(true);
    setRunning(true);
    setEvents([]);
    setUsage({ seconds: 0, totalTokens: 0 });
    setAudioBlocked(false);
    setChecks({
      ...createInitialChecks(),
      handshake: {
        id: "handshake",
        status: "running",
        detail: "正在申请媒体权限",
        transcript: "",
        error: "",
      },
    });

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: includeVideo
          ? current.protocol === "qwen-omni"
            ? {
                width: { ideal: 640 },
                height: { ideal: 480 },
                frameRate: { ideal: 2, max: 2 },
              }
            : { facingMode: "user" }
          : false,
      });
      if (active.disposed) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      active.stream = stream;
      setMediaStream(stream);
      setMicrophoneOn(stream.getAudioTracks().some((track) => track.enabled));
      setCameraOn(stream.getVideoTracks().length > 0);

      const pc = new RTCPeerConnection({
        iceServers: current.protocol === "qwen-omni" ? [] : undefined,
      });
      active.pc = pc;
      const remoteStream = new MediaStream();
      active.remoteStream = remoteStream;

      if (current.protocol === "qwen-omni") {
        if (includeVideo) {
          const audioTransceiver = pc.addTransceiver("audio", {
            direction: "sendrecv",
          });
          const videoTransceiver = pc.addTransceiver("video", {
            direction: "sendonly",
          });
          active.senders.set("audio", audioTransceiver.sender);
          active.senders.set("video", videoTransceiver.sender);
        } else {
          const audioTransceiver = pc.addTransceiver("audio", {
            direction: "sendrecv",
          });
          active.senders.set("audio", audioTransceiver.sender);
        }
      } else {
        stream.getTracks().forEach((track) => pc.addTrack(track, stream));
        const hasVideo = stream.getVideoTracks().length > 0;
        if (includeVideo && !hasVideo) {
          throw new Error("没有得到摄像头视频轨道。");
        }
        if (includeVideo) {
          if (!preferCodec(pc, "video", current.videoCodec)) {
            throw new Error(
              `当前浏览器不支持 ${current.videoCodec} 视频编码，无法发送视频输入。`,
            );
          }
        }
      }

      const dataChannel = pc.createDataChannel("oai-events");
      active.dataChannel = dataChannel;
      pc.ondatachannel = ({ channel }) => {
        bindDataChannel(active, channel);
      };
      bindDataChannel(active, dataChannel);

      pc.ontrack = (trackEvent) => {
        if (active.disposed) return;
        remoteStream.addTrack(trackEvent.track);
        setRemoteAudio(remoteStream);
        if (trackEvent.track.kind === "audio") {
          patchCheck("voice-output", {
            status: "pass",
            detail: "已收到远端音频轨道，可播放模型语音",
          });
        }
      };
      pc.onconnectionstatechange = () => {
        if (active.disposed) return;
        if (pc.connectionState === "failed") {
          failActiveSession(active, "WebRTC 连接失败。");
        } else if (
          current.protocol === "qwen-omni" &&
          pc.connectionState === "connected" &&
          active.started
        ) {
          patchCheck("handshake", {
            status: "pass",
            detail: "WebRTC 与事件通道均已连接",
          });
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await waitForIceGathering(
        pc,
        active.controller.signal,
        current.iceGatherTimeoutMs,
      );
      const localSdp = pc.localDescription?.sdp || offer.sdp || "";
      const local = analyzeSdp(localSdp);
      if (!local.audio.present) {
        throw new Error("WebRTC offer 中没有音频媒体段。");
      }
      if (includeVideo && !local.video.present) {
        throw new Error("WebRTC offer 中没有视频媒体段。");
      }

      patchCheck("handshake", {
        status: "running",
        detail:
          current.protocol === "qwen-omni"
            ? "正在交换 SDP 并等待 session.created"
            : "正在创建 Live 会话并交换 SDP",
      });
      const request = buildWebRtcSessionRequest({
        protocol: current.protocol,
        session: current.protocol === "gpt-live" ? sessionUpdate : undefined,
        offerSdp: localSdp,
      });
      const response = await fetch(url, {
        method: "POST",
        headers: {
          ...request.headers,
          ...(requestApiKey
            ? { Authorization: `Bearer ${requestApiKey}` }
            : {}),
        },
        body: request.body,
        signal: active.controller.signal,
      });
      const bodyText = await response.text();
      if (!response.ok) {
        throw new Error(
          bodyText.trim().slice(0, 300) ||
            `会话接口返回 HTTP ${response.status}`,
        );
      }

      const answer = parseWebRtcAnswer({
        protocol: current.protocol,
        bodyText,
      });
      const remote = analyzeSdp(answer.answerSdp);
      const audioSend =
        canSendMedia(local.audio) && canReceiveMedia(remote.audio);
      const audioReceive =
        canReceiveMedia(local.audio) && canSendMedia(remote.audio);
      const videoSend =
        includeVideo &&
        canSendMedia(local.video) &&
        canReceiveMedia(remote.video);

      await pc.setRemoteDescription({
        type: "answer",
        sdp: answer.answerSdp,
      });
      active.sessionId = answer.sessionId;
      active.audioSend = audioSend;
      active.audioReceive = audioReceive;
      active.videoSend = videoSend;

      if (audioSend && current.protocol === "gpt-live") {
        patchCheck("voice-input", {
          status: "pass",
          detail: "麦克风音频轨道已发送",
        });
      }
      if (videoSend && current.protocol === "gpt-live") {
        patchCheck("video-input", {
          status: "pass",
          detail: `${current.videoCodec} 摄像头视频轨道已被服务端接受`,
        });
      } else if (!includeVideo) {
        patchCheck("video-input", {
          status: "pending",
          detail: "视频检测已关闭",
        });
      }
      if (audioSend && audioReceive) {
        patchCheck("duplex", {
          status: "pass",
          detail: "本地与服务端均协商了音频发送和接收通道",
        });
      }

      active.timers.push(
        window.setTimeout(() => {
          if (!active.started && !active.disposed) {
            failActiveSession(
              active,
              current.protocol === "qwen-omni"
                ? "等待 session.created / session.updated 超时。"
                : "等待 session.started 超时。",
            );
          }
        }, 12000),
      );
    } catch (error) {
      if (active.disposed) return;
      const message =
        error instanceof DOMException && error.name === "NotAllowedError"
          ? "浏览器未授予麦克风或摄像头权限。"
          : error instanceof DOMException && error.name === "NotFoundError"
            ? "没有找到可用的麦克风或摄像头设备。"
            : error instanceof Error
              ? error.message
              : "无法建立会话。";
      failActiveSession(active, message);
    }
  }

  function closeActiveSession(updateState = true) {
    const active = activeSessionRef.current;
    if (!active) return;
    activeSessionRef.current = null;
    disposeSession(active);
    if (!updateState) return;
    setEvents((current) => [
      ...current,
      {
        type: "session.close.requested",
        at: Date.now(),
        summary: "已结束当前实时会话",
      },
    ]);
    setRunning(false);
    setMediaStream(null);
    setRemoteAudio(null);
    setMicrophoneOn(false);
    setCameraOn(false);
    setChecks((current) => {
      const next = { ...current };
      for (const [id, check] of Object.entries(next)) {
        if (check.status === "running") {
          next[id] = {
            ...check,
            status: "cancelled",
            detail: "会话已由用户结束",
          };
        }
      }
      return next;
    });
  }

  function resetAll() {
    closeActiveSession(false);
    setChecks(createInitialChecks());
    setEvents([]);
    setUsage({ seconds: 0, totalTokens: 0 });
    setStartedOnce(false);
    setFormError("");
    setTransportError("");
    setAudioBlocked(false);
    setRunning(false);
    setMediaStream(null);
    setRemoteAudio(null);
    setMicrophoneOn(false);
    setCameraOn(false);
  }

  function selectPreset(nextId) {
    if (running) return;
    const next = getModelPreset(nextId);
    setPresetId(next.id);
    setEndpoint(next.endpoint);
    setModel(next.model);
    setVoice(next.voice);
    setChecks(createInitialChecks());
    setEvents([]);
    setUsage({ seconds: 0, totalTokens: 0 });
    setStartedOnce(false);
    setFormError("");
    setTransportError("");
  }

  function toggleMicrophone() {
    if (!mediaStream) return;
    const next = !microphoneOn;
    mediaStream.getAudioTracks().forEach((track) => {
      track.enabled = next;
    });
    setMicrophoneOn(next);
  }

  function toggleCamera() {
    if (!mediaStream) return;
    const next = !cameraOn;
    mediaStream.getVideoTracks().forEach((track) => {
      track.enabled = next;
    });
    setCameraOn(next);
  }

  const isQwen = preset.protocol === "qwen-omni";
  const values = Object.values(checks);
  const passed = values.filter((item) => item.status === "pass").length;
  const failed = values.filter((item) => item.status === "fail").length;
  const errors = values.filter((item) => item.status === "error").length;
  const verdict = getVerdict(checks, running, startedOnce);
  const progress = Math.round((passed / values.length) * 100);

  return (
    <div className="mc-shell">
      <header className="mc-header">
        <div className="mc-header-left">
          <a className="mc-brand" href="/" aria-label="返回工具首页">
            <span className="mc-brand-mark"><Radio size={17} /></span>
            <span>
              <strong>Model Check</strong>
              <small>Live voice &amp; video probe</small>
            </span>
          </a>
          <span className="mc-header-separator" />
          <a className="mc-back-link" href="/">
            <ArrowLeft size={14} />
            所有工具
          </a>
        </div>
        <div className="mc-header-actions">
          <span className="mc-local-badge">
            <ShieldCheck size={13} />
            本地媒体控制
          </span>
          <HistoryButton
            count={history.records.length}
            saveState={history.saveState}
            onClick={() => history.setOpen(true)}
          />
          <button
            type="button"
            className={running ? "mc-primary-button stop" : "mc-primary-button"}
            onClick={running ? () => closeActiveSession(true) : startSession}
          >
            {running ? <Square size={14} /> : <Play size={15} />}
            {running ? "结束会话" : "开始检测"}
          </button>
        </div>
      </header>

      <main className="mc-main">
        <div className="mc-title-row">
          <div>
            <span className="mc-eyebrow">LIVE MODEL / REAL-TIME VOICE &amp; VIDEO</span>
            <h1>实时语音视频模型验证</h1>
            <p>
              建立真实实时会话，验证语音输入输出、转写、摄像头视频输入与双向音频能力。
            </p>
          </div>
          <div className={`mc-verdict ${verdict.tone}`}>
            <span className="mc-verdict-icon">
              <StatusIcon
                status={
                  running
                    ? "running"
                    : errors && !passed
                      ? "error"
                      : startedOnce && passed === values.length
                        ? "pass"
                        : "pending"
                }
                size={18}
              />
            </span>
            <span>
              <small>当前结论</small>
              <strong>{verdict.label}</strong>
            </span>
          </div>
        </div>

        <section className="mc-config-panel" aria-label="实时接口配置">
          <div className="mc-config-heading">
            <div>
              <span className="mc-section-kicker">LIVE SESSION</span>
              <h2>模型与会话</h2>
            </div>
            <span className="mc-config-note">
              <ShieldCheck size={14} />
              API Key 不写入历史记录；媒体仅在当前会话中发送
            </span>
          </div>

          <div className="mc-preset-switch" role="group" aria-label="模型预设">
            {MODEL_PRESETS.map((item) => (
              <button
                type="button"
                key={item.id}
                className={presetId === item.id ? "active" : ""}
                onClick={() => selectPreset(item.id)}
                disabled={running}
              >
                <small>{item.vendor}</small>
                <strong>{item.label}</strong>
              </button>
            ))}
          </div>

          <div className="mc-config-grid">
            <label className="mc-field mc-field-wide">
              <span>
                {preset.protocol === "qwen-omni"
                  ? "Workspace ID / 会话接口地址"
                  : "会话接口地址"}
              </span>
              <input
                type={preset.protocol === "qwen-omni" ? "text" : "url"}
                value={endpoint}
                onChange={(event) => setEndpoint(event.target.value)}
                placeholder={preset.endpointPlaceholder}
                spellCheck="false"
                disabled={running}
              />
            </label>
            <label className="mc-field">
              <span>模型或部署名称</span>
              <input
                type="text"
                value={model}
                onChange={(event) => setModel(event.target.value)}
                placeholder={preset.model}
                spellCheck="false"
                disabled={running}
              />
            </label>
            <label className="mc-field">
              <span>{preset.voiceLabel}</span>
              <input
                type="text"
                value={voice}
                onChange={(event) => setVoice(event.target.value)}
                placeholder={preset.voice}
                spellCheck="false"
                disabled={running}
              />
            </label>
            <label className="mc-field">
              <span>API Key / 访问令牌</span>
              <span className="mc-key-input">
                <input
                  type={showKey ? "text" : "password"}
                  value={apiKey}
                  onChange={(event) => setApiKey(event.target.value)}
                  placeholder={isQwen ? "DashScope API Key 或代理鉴权" : "由接口或代理决定"}
                  autoComplete="off"
                  spellCheck="false"
                  disabled={running}
                />
                <button
                  type="button"
                  onClick={() => setShowKey((value) => !value)}
                  title={showKey ? "隐藏密钥" : "显示密钥"}
                  aria-label={showKey ? "隐藏密钥" : "显示密钥"}
                >
                  {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </span>
            </label>
          </div>

          <div className="mc-config-row">
            {preset.supportsEagerness ? (
              <div className="mc-field">
                <span>接话时机 speech_eagerness</span>
                <div className="mc-eagerness" role="group" aria-label="接话时机">
                  {EAGERNESS_OPTIONS.map((option) => (
                    <button
                      type="button"
                      key={option.id}
                      className={speechEagerness === option.id ? "active" : ""}
                      onClick={() => setSpeechEagerness(option.id)}
                      disabled={running}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="mc-field">
                <span>轮次检测</span>
                <div className="mc-static-setting">
                  <strong>server_vad</strong>
                  <small>服务端自动判断说话结束并触发响应</small>
                </div>
              </div>
            )}
            <label className="mc-toggle-row">
              <span>
                <strong>发送摄像头视频</strong>
                <small>
                  {isQwen
                    ? "Qwen 使用浏览器原生 WebRTC 视频轨道，建议 640×480、2 fps"
                    : `使用 ${preset.videoCodec} WebRTC 视频轨道，浏览器会请求摄像头和麦克风权限`}
                </small>
              </span>
              <input
                type="checkbox"
                checked={includeVideo}
                onChange={(event) => setIncludeVideo(event.target.checked)}
                disabled={running}
              />
              <i />
            </label>
          </div>

          <div className="mc-config-footer">
            <p>
              {isQwen
                ? "默认已填入北京百炼 WebRTC 地址，替换 <WorkspaceId> 即可；也可直接填写 Workspace ID，或使用完整 URL / 同源 SDP 代理路径。请求需要 DashScope API Key。"
                : "浏览器向接口发送 JSON SDP offer，接口需创建 GPT-Live 会话并返回 SDP answer。官方接口需要 Authorization 请求头；跨域受限时应使用同源代理。"}
            </p>
            <div className="mc-config-actions">
              {running ? (
                <button
                  type="button"
                  className="mc-stop-button"
                  onClick={() => closeActiveSession(true)}
                >
                  <Square size={14} />
                  结束会话
                </button>
              ) : (
                <button
                  type="button"
                  className="mc-run-button"
                  onClick={startSession}
                >
                  <Play size={15} />
                  启动实时会话
                </button>
              )}
              <button
                type="button"
                className="mc-secondary-button"
                onClick={resetAll}
                disabled={!startedOnce && !events.length}
              >
                <RotateCcw size={14} />
                重置
              </button>
            </div>
          </div>

          {(formError || transportError) && (
            <div className="mc-form-error" role="alert">
              <AlertTriangle size={15} />
              <span>{formError || transportError}</span>
            </div>
          )}
        </section>

        <section className="mc-summary" aria-label="实时检测摘要">
          <div className="mc-summary-score">
            <span className="mc-score-value">
              {startedOnce ? `${progress}%` : "—"}
            </span>
            <span>
              <small>SESSION READINESS</small>
              <strong>
                {startedOnce
                  ? `${passed}/${values.length} 项通过`
                  : "等待启动会话"}
              </strong>
            </span>
          </div>
          <div className="mc-summary-metrics">
            <div>
              <CheckCircle2 size={15} />
              <span><small>通过</small><strong>{passed}</strong></span>
            </div>
            <div>
              <XCircle size={15} />
              <span><small>未通过</small><strong>{failed}</strong></span>
            </div>
            <div>
              <AlertTriangle size={15} />
              <span><small>请求失败</small><strong>{errors}</strong></span>
            </div>
            <div>
              <Clock3 size={15} />
              <span><small>用量</small><strong>{formatUsage(usage)}</strong></span>
            </div>
            <div>
              <Radio size={15} />
              <span><small>事件</small><strong>{events.length}</strong></span>
            </div>
          </div>
          <div className="mc-progress" aria-hidden="true">
            <i style={{ width: `${startedOnce ? progress : 0}%` }} />
          </div>
        </section>

        <div className="mc-live-grid">
          <section className="mc-media-panel" aria-label="本地媒体预览">
            <div className="mc-panel-heading">
              <div>
                <span className="mc-section-kicker">LOCAL MEDIA</span>
                <h2>会话媒体</h2>
              </div>
              <span className={`mc-live-state ${running ? "live" : ""}`}>
                <i />
                {running ? "会话进行中" : "未连接"}
              </span>
            </div>

            <div className={`mc-video-stage ${cameraOn ? "active" : ""}`}>
              {includeVideo && mediaStream ? (
                <video ref={videoElementRef} autoPlay muted playsInline />
              ) : (
                <div className="mc-video-empty">
                  {includeVideo ? <Camera size={25} /> : <CameraOff size={25} />}
                  <strong>{includeVideo ? "等待摄像头" : "视频检测已关闭"}</strong>
                  <span>本地画面仅通过当前实时会话发送</span>
                </div>
              )}
              <div className="mc-media-controls">
                <button
                  type="button"
                  onClick={toggleMicrophone}
                  disabled={!mediaStream}
                  title={microphoneOn ? "静音输入" : "取消静音"}
                >
                  {microphoneOn ? <Mic size={14} /> : <MicOff size={14} />}
                  {microphoneOn ? "静音" : "取消静音"}
                </button>
                <button
                  type="button"
                  onClick={toggleCamera}
                  disabled={!mediaStream?.getVideoTracks().length}
                  title={cameraOn ? "关闭摄像头画面" : "打开摄像头画面"}
                >
                  {cameraOn ? <Camera size={14} /> : <CameraOff size={14} />}
                  {cameraOn ? "关闭画面" : "开启画面"}
                </button>
                {running && (
                  <button type="button" onClick={() => closeActiveSession(true)}>
                    <Square size={13} />
                    结束
                  </button>
                )}
              </div>
            </div>

            <audio
              ref={audioElementRef}
              autoPlay
              controls
              className="mc-remote-audio"
            />
            {audioBlocked && (
              <p className="mc-audio-note">
                浏览器阻止了自动播放。请点击上方音频控件播放模型回复。
              </p>
            )}
          </section>

          <section className="mc-live-checks" aria-label="能力检查项">
            <div className="mc-tests-heading">
              <div>
                <span className="mc-section-kicker">LIVE CAPABILITIES</span>
                <h2>检查项目</h2>
              </div>
              <span>基于当前会话和 SDP 协商结果</span>
            </div>
            <div className="mc-test-list">
              {CHECK_DEFINITIONS.map((definition, index) => {
                const check = checks[definition.id] || {
                  status: "pending",
                  detail: "等待会话",
                };
                return (
                  <article
                    className={`mc-test-card ${check.status}`}
                    key={definition.id}
                  >
                    <div className="mc-test-index">
                      {String(index + 1).padStart(2, "0")}
                    </div>
                    <div className="mc-test-main">
                      <div className="mc-test-topline">
                        <div>
                          <span className="mc-test-category">
                            {preset.vendor}
                          </span>
                          <h3>{definition.title}</h3>
                        </div>
                        <span className={`mc-status-badge ${check.status}`}>
                          <StatusIcon status={check.status} size={14} />
                          {STATUS_LABELS[check.status] || STATUS_LABELS.pending}
                        </span>
                      </div>
                      <p className="mc-test-description">
                        {definition.description}
                      </p>
                      <div className="mc-test-result">
                        <div className="mc-result-detail">
                          <StatusIcon status={check.status} size={15} />
                          <span>{check.detail}</span>
                        </div>
                        {check.transcript && (
                          <p className="mc-transcript">“{check.transcript}”</p>
                        )}
                        {check.error && (
                          <p className="mc-result-error">{check.error}</p>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        </div>

        <section className="mc-events-panel" aria-label="实时事件流">
          <div className="mc-panel-heading">
            <div>
              <span className="mc-section-kicker">EVENT STREAM</span>
              <h2>实时事件</h2>
            </div>
            <span>{events.length} 条</span>
          </div>
          <div className="mc-event-list">
            {events.length ? (
              events
                .slice()
                .reverse()
                .map((event, index) => (
                  <div className="mc-event-row" key={`${event.at}-${index}`}>
                    <span>
                      {new Date(event.at).toLocaleTimeString("zh-CN", {
                        hour12: false,
                      })}
                    </span>
                    <code>{event.type}</code>
                    <p>{event.summary}</p>
                  </div>
                ))
            ) : (
              <div className="mc-event-empty">
                <Radio size={22} />
                <strong>暂无事件</strong>
                <span>
                  启动会话后，这里会显示握手、转写、音频和错误事件。
                </span>
              </div>
            )}
          </div>
        </section>

        <section className="mc-info-strip">
          <div>
            <Video size={15} />
            <span>
              {isQwen
                ? "Qwen 通过 WebRTC 音频与视频轨道传输媒体，事件走 oai-events 数据通道。"
                : "视频输入通过 WebRTC 视频轨道发送，模型输出为实时语音。"}
            </span>
          </div>
          <div>
            <Gauge size={15} />
            <span>
              {isQwen
                ? "Qwen 会话先接收 session.created，再发送 session.update，收到 session.updated 后才挂载媒体轨道。"
                : "GPT-Live 使用 /live/sessions 与 session.started 事件，不使用 chat/completions。"}
            </span>
          </div>
        </section>
      </main>

      <HistoryDrawer
        open={history.open}
        onClose={() => history.setOpen(false)}
        toolName="Model Check"
        records={history.records}
        currentId={history.currentId}
        saveState={history.saveState}
        error={history.error}
        setError={history.setError}
        notice={history.notice}
        onNew={history.startNew}
        onRestore={history.restoreRecord}
        onDelete={history.removeRecord}
        onClear={history.clearHistory}
      />
    </div>
  );
}
