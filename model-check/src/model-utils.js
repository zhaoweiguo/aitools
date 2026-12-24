export const GPT_LIVE_MODEL = "GPT-Live-1.2";
export const QWEN_REALTIME_MODEL = "qwen3.8-omni-flash-realtime";
export const DEFAULT_MODEL = GPT_LIVE_MODEL;
export const DEFAULT_VOICE = "marin";
export const DEFAULT_WEBRTC_ENDPOINT = "https://api.openai.com/v1/live/sessions";
export const LIVE_HISTORY_VERSION = 3;

export const QWEN_WEBRTC_ENDPOINT_TEMPLATE =
  "https://<WorkspaceId>.cn-beijing.maas.aliyuncs.com/api/v1/webrtc/realtime?model=qwen3.8-omni-flash-realtime";

export const MODEL_PRESETS = [
  {
    id: "gpt-live-1.2",
    vendor: "OpenAI",
    label: "GPT-Live-1.2",
    model: GPT_LIVE_MODEL,
    protocol: "gpt-live",
    endpoint: DEFAULT_WEBRTC_ENDPOINT,
    endpointPlaceholder: DEFAULT_WEBRTC_ENDPOINT,
    voice: DEFAULT_VOICE,
    voiceLabel: "输出音色",
    supportsEagerness: true,
    supportsVideo: true,
    videoCodec: "H264",
    iceGatherTimeoutMs: 2500,
    turnDetection: "speech_eagerness",
    description:
      "通过 /live/sessions 交换 SDP，收到 session.started 后发送媒体与播报事件。",
  },
  {
    id: "qwen3.8-omni-flash-realtime",
    vendor: "Alibaba Cloud",
    label: "Qwen3.8-Omni-Flash-Realtime",
    model: QWEN_REALTIME_MODEL,
    protocol: "qwen-omni",
    endpoint: QWEN_WEBRTC_ENDPOINT_TEMPLATE,
    endpointPlaceholder: "Workspace ID 或完整 WebRTC 接口地址",
    voice: "Tina",
    voiceLabel: "输出音色",
    supportsEagerness: false,
    supportsVideo: true,
    videoCodec: "",
    iceGatherTimeoutMs: 15000,
    turnDetection: "server_vad",
    description:
      "通过阿里云百炼 WebRTC 端点交换原始 SDP，收到 session.created 后发送 session.update。",
  },
];

export const EAGERNESS_OPTIONS = [
  { id: "low", label: "慢" },
  { id: "medium", label: "中" },
  { id: "high", label: "快" },
];

export const CHECK_DEFINITIONS = [
  {
    id: "handshake",
    title: "会话握手",
    description: "建立实时会话并完成服务端会话初始化。",
  },
  {
    id: "voice-output",
    title: "实时语音输出",
    description: "收到远端音频轨道，模型能够输出实时语音。",
  },
  {
    id: "output-transcript",
    title: "输出转写",
    description: "由模型回复触发输出语音转写事件。",
  },
  {
    id: "voice-input",
    title: "麦克风输入",
    description: "本地音频轨道已发送，并确认上下行媒体通道已协商。",
  },
  {
    id: "video-input",
    title: "摄像头视频输入",
    description: "WebRTC 初始 SDP 启用视频轨道，且服务端接受该媒体段。",
  },
  {
    id: "duplex",
    title: "双向音频通道",
    description: "同一会话内输入与输出音频通道同时在线。",
  },
];

export function getModelPreset(id) {
  return (
    MODEL_PRESETS.find((preset) => preset.id === id) ||
    MODEL_PRESETS[0]
  );
}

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

export function normalizeSessionEndpoint(value, protocol = "gpt-live") {
  const raw = String(value || "").trim();
  if (!raw) {
    throw new Error(
      protocol === "qwen-omni"
        ? "请填写 Qwen WebRTC 接口地址，或使用你的同源代理地址。"
        : "请填写会话接口地址。",
    );
  }

  if (protocol === "qwen-omni") {
    if (raw.startsWith("/") && !raw.startsWith("//")) {
      return raw;
    }
    if (/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(raw)) {
      return `https://${raw}.cn-beijing.maas.aliyuncs.com/api/v1/webrtc/realtime?model=${QWEN_REALTIME_MODEL}`;
    }
    if (raw.includes("<WorkspaceId>") || raw.includes("{WorkspaceId}")) {
      throw new Error("请只填写 Workspace ID，或替换完整地址中的 WorkspaceId。");
    }
    let url;
    try {
      url = new URL(raw);
    } catch {
      throw new Error("Qwen 接口地址不是有效的 URL。");
    }
    if (!["http:", "https:"].includes(url.protocol)) {
      throw new Error("Qwen 接口地址必须以 http:// 或 https:// 开头。");
    }
    if (
      url.pathname.endsWith("/api/v1/webrtc/realtime") &&
      !url.searchParams.get("model")
    ) {
      url.searchParams.set("model", QWEN_REALTIME_MODEL);
    }
    return url.toString();
  }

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

export function normalizeApiKey(value) {
  const key = String(value || "").trim();
  if (!key) return "";
  if (/[^\x21-\x7E]/.test(key)) {
    throw new Error(
      "API Key 只能包含 ASCII 可见字符；请检查是否混入了中文、全角符号、换行或零宽字符。",
    );
  }
  return key;
}

export function buildSessionUpdate({
  protocol = "gpt-live",
  model = DEFAULT_MODEL,
  voice = DEFAULT_VOICE,
  speechEagerness = "medium",
  instructions = "",
} = {}) {
  const selectedModel = String(model || "").trim();
  if (!selectedModel) throw new Error("请填写模型或部署名称。");
  const selectedVoice = String(voice || "").trim();
  if (!selectedVoice) throw new Error("请填写输出音色。");
  const cleanInstructions = String(instructions || "").trim();

  if (protocol === "qwen-omni") {
    const session = {
      model: selectedModel,
      modalities: ["text", "audio"],
      audio: { output: { voice: selectedVoice } },
      input_audio_transcription: { model: "qwen3-asr-flash-realtime" },
      turn_detection: { type: "server_vad" },
    };
    if (cleanInstructions) session.instructions = cleanInstructions;
    return {
      type: "session.update",
      event_id: makeEventId("session-update"),
      session,
    };
  }

  if (!["low", "medium", "high"].includes(speechEagerness)) {
    throw new Error("speech_eagerness 只能是 low、medium 或 high。");
  }

  const session = {
    model: selectedModel,
    audio: { output: { voice: selectedVoice } },
    speech_eagerness: speechEagerness,
    delegation: { type: "client" },
  };
  if (cleanInstructions) session.instructions = cleanInstructions;
  return session;
}

export function buildWebRtcSessionRequest({
  protocol = "gpt-live",
  session,
  offerSdp,
}) {
  const sdp = String(offerSdp || "");
  if (!sdp.trim()) throw new Error("缺少 WebRTC SDP offer。");
  if (protocol === "qwen-omni") {
    return {
      headers: { "Content-Type": "application/sdp" },
      body: sdp,
    };
  }
  return {
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      session,
      transport: { type: "webrtc", sdp },
    }),
  };
}

export function parseWebRtcAnswer({ protocol = "gpt-live", bodyText }) {
  if (protocol === "qwen-omni") {
    const trimmed = String(bodyText || "").trim();
    if (!trimmed) {
      throw new Error("会话接口响应中没有 SDP answer。");
    }
    return {
      answerSdp: trimmed.replace(/\r?\n/g, "\r\n") + "\r\n",
      sessionId: "",
      session: null,
    };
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
  return {
    answerSdp: body.transport.sdp,
    sessionId: body.session?.id || "",
    session: body.session || null,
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

export function buildQwenUserMessage(content, eventId = "model-check-input") {
  const text = String(content || "").trim();
  if (!text) throw new Error("输入内容不能为空。");
  return {
    type: "conversation.item.create",
    event_id: eventId,
    item: {
      type: "message",
      role: "user",
      content: [{ type: "input_text", text }],
    },
  };
}

export function buildQwenResponseCreate(eventId = "model-check-response") {
  return { type: "response.create", event_id: eventId };
}

export function makeEventId(prefix = "event") {
  if (typeof crypto !== "undefined" && crypto.randomUUID) {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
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

export function getEventSummary(event) {
  const type = event?.type || "unknown";
  if (
    type === "session.output_transcript.delta" ||
    type === "response.audio_transcript.delta" ||
    type === "response.text.delta"
  ) {
    return event.delta || "";
  }
  if (type === "session.input_transcript.delta") {
    return event.delta || "";
  }
  if (
    type === "conversation.item.input_audio_transcription.delta"
  ) {
    return event.stash || event.text || "";
  }
  if (type === "conversation.item.input_audio_transcription.completed") {
    return event.transcript || "";
  }
  if (type === "error") {
    return extractEventError(event);
  }
  if (type === "session.started" || type === "session.created") {
    return event.session?.id
      ? `会话 ${event.session.id}`
      : event.session?.model || "会话已创建";
  }
  if (type === "session.updated") {
    return event.session?.model || "会话配置已生效";
  }
  return type;
}

export function extractUsage(event) {
  if (event?.usage?.seconds !== undefined) {
    return { seconds: Number(event.usage.seconds || 0) };
  }
  const usage = event?.response?.usage;
  if (usage) {
    const totalTokens = Number(usage.total_tokens || 0);
    if (totalTokens > 0) return { totalTokens };
  }
  return null;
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
  if (Number(usage.totalTokens || 0) > 0) {
    return `${Number(usage.totalTokens).toLocaleString("zh-CN")} tokens`;
  }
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
