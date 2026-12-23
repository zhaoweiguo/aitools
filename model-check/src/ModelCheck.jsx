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
  buildSessionCloseEvent,
  buildSessionConfig,
  buildWebRtcSessionRequest,
  canReceiveMedia,
  canSendMedia,
  CHECK_DEFINITIONS,
  createInitialChecks,
  DEFAULT_MODEL,
  DEFAULT_VOICE,
  DEFAULT_WEBRTC_ENDPOINT,
  EAGERNESS_OPTIONS,
  extractEventError,
  formatUsage,
  isAllowedHistoryCheck,
  LIVE_HISTORY_VERSION,
  normalizeSessionEndpoint,
  normalizeStableChecks,
  parseLiveEvent,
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

function preferH264(pc) {
  if (
    typeof RTCRtpSender === "undefined" ||
    !RTCRtpSender.getCapabilities
  ) {
    return false;
  }
  const capabilities = RTCRtpSender.getCapabilities("video");
  const h264 = (capabilities?.codecs || []).filter((codec) =>
    /^video\/h264$/i.test(codec.mimeType),
  );
  if (!h264.length) return false;

  const transceiver = pc.getTransceivers().find(
    (item) => item.sender?.track?.kind === "video",
  );
  if (transceiver?.setCodecPreferences) {
    transceiver.setCodecPreferences(h264);
  }
  return true;
}

function disposeSession(active) {
  if (!active || active.disposed) return;
  active.disposed = true;
  active.controller?.abort();
  for (const timer of active.timers || []) window.clearTimeout(timer);
  active.timers = [];
  active.cancelled = true;

  if (active.dataChannel?.readyState === "open") {
    try {
      active.dataChannel.send(JSON.stringify(buildSessionCloseEvent()));
    } catch {
      // Closing the transport still releases the session.
    }
  }
  active.dataChannel?.close();
  active.pc?.close();
  active.stream?.getTracks().forEach((track) => track.stop());
  active.audioContext?.close?.().catch?.(() => {});
}

function appendTranscript(previous, delta) {
  return `${previous || ""}${delta || ""}`.slice(-1200);
}

export default function ModelCheck() {
  const [endpoint, setEndpoint] = useState(DEFAULT_WEBRTC_ENDPOINT);
  const [model, setModel] = useState(DEFAULT_MODEL);
  const [voice, setVoice] = useState(DEFAULT_VOICE);
  const [speechEagerness, setSpeechEagerness] = useState("medium");
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [includeVideo, setIncludeVideo] = useState(true);
  const [checks, setChecks] = useState(createInitialChecks);
  const [events, setEvents] = useState([]);
  const [usage, setUsage] = useState({ seconds: 0 });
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

  const historySnapshot = useMemo(
    () => ({
      schemaVersion: LIVE_HISTORY_VERSION,
      endpoint,
      model,
      voice,
      speechEagerness,
      includeVideo,
      checks,
    }),
    [endpoint, model, voice, speechEagerness, includeVideo, checks],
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
        setEndpoint(DEFAULT_WEBRTC_ENDPOINT);
        setModel(DEFAULT_MODEL);
        setVoice(DEFAULT_VOICE);
        setSpeechEagerness("medium");
        setIncludeVideo(true);
        setApiKey("");
        setShowKey(false);
        setChecks(createInitialChecks());
        setEvents([]);
        setUsage({ seconds: 0 });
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
      setEndpoint(payload.endpoint || DEFAULT_WEBRTC_ENDPOINT);
      setModel(payload.model || DEFAULT_MODEL);
      setVoice(payload.voice || DEFAULT_VOICE);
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
      setUsage({ seconds: 0 });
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
      setUsage({ seconds: 0 });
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
    const type = event.type || "unknown";
    let summary = type;
    if (type === "session.output_transcript.delta") {
      summary = event.delta || "";
    } else if (type === "session.input_transcript.delta") {
      summary = event.delta || "";
    } else if (type === "error") {
      summary = extractEventError(event);
    } else if (type === "session.started") {
      summary = event.session?.id
        ? `会话 ${event.session.id}`
        : event.session?.model || "会话已启动";
    }

    setEvents((current) => [
      ...current.slice(-79),
      { type, at: Date.now(), summary },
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

  function sendCommentary(active, content, eventId) {
    if (
      !active ||
      active.disposed ||
      active.dataChannel?.readyState !== "open"
    ) {
      return false;
    }
    active.dataChannel.send(
      JSON.stringify(buildCommentaryEvent(content, eventId)),
    );
    return true;
  }

  function handleServerEvent(active, event) {
    if (!active || active.disposed) return;
    recordEvent(event);

    if (event.type === "session.started") {
      active.started = true;
      patchCheck("handshake", {
        status: "pass",
        detail: `会话 ${event.session?.id || "已创建"} 已启动`,
      });
      if (!active.voicePromptSent) {
        active.voicePromptSent = sendCommentary(
          active,
          VOICE_PROMPT,
          "model-check-voice",
        );
      }
      if (includeVideo && active.videoSend && !active.videoPromptSent) {
        active.videoPromptSent = sendCommentary(
          active,
          VIDEO_PROMPT,
          "model-check-video",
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
      if (includeVideo && active.videoSend && !active.videoPromptSent) {
        active.videoPromptSent = sendCommentary(
          active,
          VIDEO_PROMPT,
          "model-check-video",
        );
      }
      return;
    }

    if (event.type === "session.usage.updated" || event.type === "session.closed") {
      if (event.usage) setUsage(event.usage);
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

  async function startSession() {
    if (activeSessionRef.current) return;

    let sessionConfig;
    let url;
    try {
      url = normalizeSessionEndpoint(endpoint);
      sessionConfig = buildSessionConfig({
        model,
        voice,
        speechEagerness,
        instructions:
          "You are being checked for real-time voice and video availability. Answer concisely and naturally.",
      });
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "配置有误。");
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setFormError("当前浏览器不支持麦克风和摄像头访问。");
      return;
    }

    const active = {
      controller: new AbortController(),
      timers: [],
      disposed: false,
      cancelled: false,
      started: false,
      voicePromptSent: false,
    };
    activeSessionRef.current = active;

    setFormError("");
    setTransportError("");
    setStartedOnce(true);
    setRunning(true);
    setEvents([]);
    setUsage({ seconds: 0 });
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
        video: includeVideo ? { facingMode: "user" } : false,
      });
      if (active.disposed) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      active.stream = stream;
      setMediaStream(stream);
      setMicrophoneOn(stream.getAudioTracks().some((track) => track.enabled));
      setCameraOn(stream.getVideoTracks().length > 0);

      const pc = new RTCPeerConnection();
      active.pc = pc;
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      const hasVideo = stream.getVideoTracks().length > 0;
      if (includeVideo && !hasVideo) {
        throw new Error("没有得到摄像头视频轨道。");
      }
      if (includeVideo && !preferH264(pc)) {
        throw new Error("当前浏览器不支持 H.264 视频编码，无法发送 GPT-Live 视频输入。");
      }

      const dataChannel = pc.createDataChannel("oai-events");
      active.dataChannel = dataChannel;
      active.remoteStream = new MediaStream();

      dataChannel.addEventListener("open", () => {
        if (active.disposed) return;
        patchCheck("handshake", {
          status: active.started ? "pass" : "running",
          detail: active.started
            ? "oai-events 数据通道已打开"
            : "数据通道已打开，等待 session.started",
        });
      });
      dataChannel.addEventListener("message", ({ data }) => {
        try {
          handleServerEvent(active, parseLiveEvent(data));
        } catch (error) {
          failActiveSession(
            active,
            error instanceof Error ? error.message : "无法解析 Live 事件。",
          );
        }
      });
      dataChannel.addEventListener("close", () => {
        if (!active.disposed && !active.cancelled && active === activeSessionRef.current) {
          failActiveSession(active, "oai-events 数据通道已关闭。");
        }
      });

      pc.ontrack = (trackEvent) => {
        if (active.disposed) return;
        active.remoteStream.addTrack(trackEvent.track);
        setRemoteAudio(active.remoteStream);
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
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await waitForIceGathering(pc, active.controller.signal);
      const localSdp =
        pc.localDescription?.sdp || offer.sdp || "";
      const local = analyzeSdp(localSdp);
      if (!local.audio.present) {
        throw new Error("WebRTC offer 中没有音频媒体段。");
      }
      if (includeVideo) {
        if (!local.video.present || !local.video.codecs.includes("H264")) {
          throw new Error("WebRTC offer 中没有启用 H.264 视频媒体段。");
        }
      }

      patchCheck("handshake", {
        status: "running",
        detail: "正在创建 Live 会话并交换 SDP",
      });
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(apiKey.trim()
            ? { Authorization: `Bearer ${apiKey.trim()}` }
            : {}),
        },
        body: JSON.stringify(
          buildWebRtcSessionRequest({
            session: sessionConfig,
            offerSdp: localSdp,
          }),
        ),
        signal: active.controller.signal,
      });
      const bodyText = await response.text();
      if (!response.ok) {
        throw new Error(
          bodyText.trim().slice(0, 300) ||
            `会话接口返回 HTTP ${response.status}`,
        );
      }

      let body;
      try {
        body = JSON.parse(bodyText);
      } catch {
        throw new Error("会话接口返回的内容不是合法 JSON。");
      }
      if (!body?.transport?.sdp) {
        throw new Error("会话接口响应中没有 SDP answer。");
      }
      const remote = analyzeSdp(body.transport.sdp);
      const audioSend =
        canSendMedia(local.audio) && canReceiveMedia(remote.audio);
      const audioReceive =
        canReceiveMedia(local.audio) && canSendMedia(remote.audio);
      const videoSend =
        includeVideo &&
        canSendMedia(local.video) &&
        canReceiveMedia(remote.video) &&
        local.video.codecs.includes("H264") &&
        remote.video.codecs.includes("H264");

      await pc.setRemoteDescription({ type: "answer", sdp: body.transport.sdp });
      active.sessionId = body.session?.id || "";

      if (audioSend) {
        patchCheck("voice-input", {
          status: "pass",
          detail: "麦克风音频轨道已发送",
        });
      }
      if (videoSend) {
        patchCheck("video-input", {
          status: "pass",
          detail: "H.264 摄像头视频轨道已被服务端接受",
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
            failActiveSession(active, "等待 session.started 超时。");
          }
        }, 10000),
      );

      active.videoSend = videoSend;
      if (includeVideo && videoSend && active.started) {
        active.videoPromptSent = sendCommentary(
          active,
          VIDEO_PROMPT,
          "model-check-video",
        );
      }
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
        summary: "已结束当前 Live 会话",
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
    setUsage({ seconds: 0 });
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
            <h1>GPT-Live-1.2 能力验证</h1>
            <p>
              通过真实的 Live 会话验证全双工语音、实时语音输入与摄像头视频输入。
              它不是单轮文本模型，不通过 Chat Completions 检测。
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

        <section className="mc-config-panel" aria-label="Live 接口配置">
          <div className="mc-config-heading">
            <div>
              <span className="mc-section-kicker">LIVE SESSION</span>
              <h2>会话配置</h2>
            </div>
            <span className="mc-config-note">
              <ShieldCheck size={14} />
              API Key 不写入历史记录；媒体仅在当前会话中发送
            </span>
          </div>

          <div className="mc-config-grid">
            <label className="mc-field mc-field-wide">
              <span>会话接口地址</span>
              <input
                type="url"
                value={endpoint}
                onChange={(event) => setEndpoint(event.target.value)}
                placeholder={DEFAULT_WEBRTC_ENDPOINT}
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
                placeholder={DEFAULT_MODEL}
                spellCheck="false"
                disabled={running}
              />
            </label>
            <label className="mc-field">
              <span>输出音色</span>
              <input
                type="text"
                value={voice}
                onChange={(event) => setVoice(event.target.value)}
                placeholder={DEFAULT_VOICE}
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
                  placeholder="由接口或代理决定"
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
            <label className="mc-toggle-row">
              <span>
                <strong>发送摄像头视频</strong>
                <small>使用 H.264 WebRTC 视频轨道，浏览器会请求摄像头和麦克风权限</small>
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
              浏览器向接口发送 SDP offer，接口需创建 GPT-Live-1.2
              会话并返回 SDP answer。官方 OpenAI 接口需要 Authorization
              请求头；跨域受限时应使用你的同源代理。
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
              <span><small>对话时长</small><strong>{formatUsage(usage)}</strong></span>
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
                  <span>本地画面仅通过当前 Live 会话发送</span>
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
                          <span className="mc-test-category">LIVE</span>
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

        <section className="mc-events-panel" aria-label="Live 事件流">
          <div className="mc-panel-heading">
            <div>
              <span className="mc-section-kicker">EVENT STREAM</span>
              <h2>Live 事件</h2>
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
                  启动会话后，这里会显示 session.started、转写、用量和错误事件。
                </span>
              </div>
            )}
          </div>
        </section>

        <section className="mc-info-strip">
          <div>
            <Video size={15} />
            <span>视频输入通过 WebRTC H.264 轨道发送，模型输出为实时语音。</span>
          </div>
          <div>
            <Gauge size={15} />
            <span>GPT-Live 使用 /live/sessions 与事件流，不使用 chat/completions。</span>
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
