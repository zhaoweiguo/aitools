export const DEFAULT_MODEL = "GPT-Live-1.2";
export const DEFAULT_VOICE = "marin";
export const DEFAULT_WEBRTC_ENDPOINT = "https://api.openai.com/v1/live/sessions";
export const LIVE_HISTORY_VERSION = 2;

export const EAGERNESS_OPTIONS = [
  { id: "low", label: "慢" },
  { id: "medium", label: "中" },
  { id: "high", label: "快" },
];

export const CHECK_DEFINITIONS = [
  {
    id: "handshake",
    title: "会话握手",
    description: "建立 Live 会话并收到 session.started。",
  },
  {
    id: "voice-output",
    title: "实时语音输出",
    description: "收到远端音频轨道或 session.output_audio.delta。",
  },
  {
    id: "output-transcript",
    title: "输出转写",
    description: "由模型回复触发 session.output_transcript.delta。",
  },
  {
    id: "voice-input",
    title: "麦克风输入",
    description: "本地音频轨道已发送，并确认上下行媒体通道已协商。",
  },
  {
    id: "video-input",
    title: "摄像头视频输入",
    description: "WebRTC 初始 SDP 启用 H.264 视频轨道，且服务端接受该媒体段。",
  },
  {
    id: "duplex",
    title: "双向音频通道",
    description: "同一会话内输入与输出音频通道同时在线。",
  },
];

export function createInitialChecks() {
  return CHECK_DEFINITIONS.reduce((checks, definition) => {
    checks[definition.id] = {
      id: definition.id,
      status: "pending",
      detail: "等待会话",
      transcript: "",
      error: "",
    };
    return checks;
  }, {});
}

export function normalizeStableChecks(checks = {}) {
  return Object.fromEntries(
    Object.entries(checks).map(([id, check]) => [
      id,
      check?.status === "running"
        ? {
            ...check,
            status: "cancelled",
            detail: "会话在检测完成前已结束",
          }
        : check,
    ]),
  );
}

export function normalizeSessionEndpoint(value) {
  const raw = String(value || "").trim();
  if (!raw) throw new Error("请填写会话接口地址。");

  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("会话接口地址不是有效的 URL。");
  }

  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error("会话接口地址必须以 http:// 或 https:// 开头。");
  }

  let path = url.pathname.replace(/\/+$/, "");
  if (!path) {
    path = "/v1/live/sessions";
  } else if (path.endsWith("/v1")) {
    path = `${path}/live/sessions`;
  }
  url.pathname = path;
  return url.toString();
}

export function buildSessionConfig({
  model = DEFAULT_MODEL,
  voice = DEFAULT_VOICE,
  speechEagerness = "medium",
  instructions = "",
} = {}) {
  const selectedModel = String(model || "").trim();
  if (!selectedModel) throw new Error("请填写模型或部署名称。");
  const selectedVoice = String(voice || DEFAULT_VOICE).trim();
  if (!selectedVoice) throw new Error("请填写输出音色。");
  if (!["low", "medium", "high"].includes(speechEagerness)) {
    throw new Error("speech_eagerness 只能是 low、medium 或 high。");
  }

  const audio = {
    output: { voice: selectedVoice },
  };

  const session = {
    model: selectedModel,
    audio,
    speech_eagerness: speechEagerness,
    delegation: { type: "client" },
  };
  const cleanInstructions = String(instructions || "").trim();
  if (cleanInstructions) session.instructions = cleanInstructions;
  return session;
}

export function buildWebRtcSessionRequest({ session, offerSdp }) {
  const sdp = String(offerSdp || "");
  if (!sdp.trim()) throw new Error("缺少 WebRTC SDP offer。");
  return {
    session,
    transport: { type: "webrtc", sdp },
  };
}

export function buildCommentaryEvent(content, eventId, delegationId = null) {
  const text = String(content || "").trim();
  if (!text) throw new Error("播报内容不能为空。");
  return {
    type: "session.commentary.append",
    event_id: eventId,
    delegation_id: delegationId,
    content: text,
  };
}

export function buildSessionCloseEvent(eventId = "model-check-close") {
  return { type: "session.close", event_id: eventId };
}

export function parseLiveEvent(raw) {
  let text;
  if (typeof raw === "string") {
    text = raw;
  } else if (raw instanceof ArrayBuffer) {
    text = new TextDecoder().decode(raw);
  } else if (ArrayBuffer.isView(raw)) {
    text = new TextDecoder().decode(raw);
  } else {
    text = String(raw ?? "");
  }
  if (!text.trim()) throw new Error("Live 事件为空。");

  let event;
  try {
    event = JSON.parse(text);
  } catch {
    throw new Error("Live 事件不是合法 JSON。");
  }
  if (
    !event ||
    typeof event !== "object" ||
    Array.isArray(event) ||
    typeof event.type !== "string"
  ) {
    throw new Error("Live 事件缺少 type 字段。");
  }
  return event;
}

export function extractEventError(event) {
  const error = event?.error;
  if (typeof error === "string") return error.slice(0, 400);
  if (error && typeof error === "object") {
    const code = typeof error.code === "string" ? `${error.code}: ` : "";
    const message =
      typeof error.message === "string"
        ? error.message
        : typeof error.type === "string"
          ? error.type
          : "Live 会话返回错误";
    return `${code}${message}`.slice(0, 400);
  }
  return "Live 会话返回错误";
}

export function analyzeSdp(sdp) {
  const result = {
    audio: { present: false, direction: "sendrecv", codecs: [] },
    video: { present: false, direction: "sendrecv", codecs: [] },
  };
  let current = null;

  for (const line of String(sdp || "").split(/\r?\n/)) {
    const media = line.match(/^m=(audio|video)\s+\d+\s+/);
    if (media) {
      current = result[media[1]];
      current.present = true;
      current.direction = "sendrecv";
      continue;
    }
    if (!current) continue;
    if (/^a=(sendrecv|sendonly|recvonly|inactive)$/.test(line)) {
      current.direction = line.slice(2);
      continue;
    }
    const rtpmap = line.match(/^a=rtpmap:\d+\s+([^/]+)\//i);
    if (rtpmap && !current.codecs.includes(rtpmap[1].toUpperCase())) {
      current.codecs.push(rtpmap[1].toUpperCase());
    }
  }
  return result;
}

export function canSendMedia(section) {
  return (
    section?.present &&
    (section.direction === "sendrecv" || section.direction === "sendonly")
  );
}

export function canReceiveMedia(section) {
  return (
    section?.present &&
    (section.direction === "sendrecv" || section.direction === "recvonly")
  );
}

export function formatUsage(usage = {}) {
  const seconds = Math.max(0, Number(usage.seconds || 0));
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return minutes ? `${minutes} 分 ${remainder} 秒` : `${remainder} 秒`;
}

export function isAllowedHistoryCheck(check) {
  return (
    check &&
    ["pass", "fail", "error", "cancelled"].includes(check?.status) &&
    typeof check.detail === "string" &&
    check.detail.length > 0
  );
}

export function buildModelCheckHistoryMetadata({
  endpoint,
  model,
  checks = {},
}) {
  const values = Object.values(checks);
  const passed = values.filter((item) => item?.status === "pass").length;
  return {
    title: `${model || DEFAULT_MODEL} · WebRTC`,
    summary: values.length
      ? `${passed}/${values.length} 项通过 · ${endpoint || "未配置接口"}`
      : "尚未运行检测",
  };
}
