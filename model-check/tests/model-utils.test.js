import test from "node:test";
import assert from "node:assert/strict";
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
  extractEventError,
  extractUsage,
  formatUsage,
  getEventSummary,
  getModelPreset,
  isAllowedHistoryCheck,
  MODEL_PRESETS,
  normalizeApiKey,
  normalizeSessionEndpoint,
  normalizeStableChecks,
  parseLiveEvent,
  parseWebRtcAnswer,
  QWEN_REALTIME_MODEL,
} from "../src/model-utils.js";

const SDP = `v=0
m=audio 9 UDP/TLS/RTP/SAVPF 111
a=sendrecv
a=rtpmap:111 opus/48000/2
m=video 9 UDP/TLS/RTP/SAVPF 102
a=sendonly
a=rtpmap:102 VP8/90000
`;

test("registers both GPT-Live-1.2 and Qwen Omni Flash Realtime presets", () => {
  assert.deepEqual(
    MODEL_PRESETS.map((preset) => preset.model),
    ["GPT-Live-1.2", "qwen3.8-omni-flash-realtime"],
  );
  assert.equal(getModelPreset("qwen3.8-omni-flash-realtime").vendor, "Alibaba Cloud");
  assert.equal(
    getModelPreset("qwen3.8-omni-flash-realtime").endpoint,
    "https://<WorkspaceId>.cn-beijing.maas.aliyuncs.com/api/v1/webrtc/realtime?model=qwen3.8-omni-flash-realtime",
  );
  assert.equal(getModelPreset("qwen3.8-omni-flash-realtime").turnDetection, "server_vad");
  assert.equal(getModelPreset("qwen3.8-omni-flash-realtime").videoCodec, "");
  assert.equal(getModelPreset("gpt-live-1.2").supportsEagerness, true);
});

test("normalizes GPT and Qwen endpoint shapes", () => {
  assert.equal(
    normalizeSessionEndpoint("https://api.openai.com/v1", "gpt-live"),
    "https://api.openai.com/v1/live/sessions",
  );
  assert.equal(
    normalizeSessionEndpoint("ws_123", "qwen-omni"),
    `https://ws_123.cn-beijing.maas.aliyuncs.com/api/v1/webrtc/realtime?model=${QWEN_REALTIME_MODEL}`,
  );
  assert.equal(
    normalizeSessionEndpoint("ws-123", "qwen-omni"),
    `https://ws-123.cn-beijing.maas.aliyuncs.com/api/v1/webrtc/realtime?model=${QWEN_REALTIME_MODEL}`,
  );
  assert.equal(
    normalizeSessionEndpoint(
      "https://ws123.cn-beijing.maas.aliyuncs.com/api/v1/webrtc/realtime",
      "qwen-omni",
    ),
    `https://ws123.cn-beijing.maas.aliyuncs.com/api/v1/webrtc/realtime?model=${QWEN_REALTIME_MODEL}`,
  );
  assert.equal(
    normalizeSessionEndpoint("/api/realtime/sdp", "qwen-omni"),
    "/api/realtime/sdp",
  );
  assert.throws(
    () =>
      normalizeSessionEndpoint(
        "https://<WorkspaceId>.cn-beijing.maas.aliyuncs.com/api/v1/webrtc/realtime",
        "qwen-omni",
      ),
    /WorkspaceId/,
  );
  assert.throws(
    () => normalizeSessionEndpoint("wss://example.com/live", "gpt-live"),
    /http/,
  );
});

test("validates API keys before placing them in Authorization headers", () => {
  assert.equal(normalizeApiKey("  sk-abc_123-xyz  "), "sk-abc_123-xyz");
  assert.equal(normalizeApiKey(" sk-abc\n"), "sk-abc");
  assert.equal(normalizeApiKey(""), "");
  assert.throws(() => normalizeApiKey("sk-密钥"), /ASCII/);
  assert.throws(() => normalizeApiKey("sk-abc\nxyz"), /ASCII/);
  assert.throws(() => normalizeApiKey("sk-abc\u200b"), /ASCII/);
  assert.throws(() => normalizeApiKey("sk-abc def"), /ASCII/);
});

test("builds GPT-Live session configuration with speech_eagerness", () => {
  assert.deepEqual(
    buildSessionUpdate({
      protocol: "gpt-live",
      model: "GPT-Live-1.2",
      voice: "marin",
      speechEagerness: "high",
      instructions: "Be concise.",
    }),
    {
      model: "GPT-Live-1.2",
      audio: { output: { voice: "marin" } },
      speech_eagerness: "high",
      delegation: { type: "client" },
      instructions: "Be concise.",
    },
  );
  assert.throws(
    () =>
      buildSessionUpdate({
        protocol: "gpt-live",
        speechEagerness: "fast",
      }),
    /speech_eagerness/,
  );
});

test("builds Qwen session.update with automatic server VAD", () => {
  const event = buildSessionUpdate({
    protocol: "qwen-omni",
    model: QWEN_REALTIME_MODEL,
    voice: "Tina",
  });
  assert.equal(event.type, "session.update");
  assert.match(event.event_id, /^session-update-/);
  assert.deepEqual(event.session, {
    model: QWEN_REALTIME_MODEL,
    modalities: ["text", "audio"],
    audio: { output: { voice: "Tina" } },
    input_audio_transcription: { model: "qwen3-asr-flash-realtime" },
    turn_detection: { type: "server_vad" },
  });
});

test("builds protocol-specific WebRTC SDP requests and answers", () => {
  const gptRequest = buildWebRtcSessionRequest({
    protocol: "gpt-live",
    session: { model: "GPT-Live-1.2" },
    offerSdp: SDP,
  });
  assert.equal(gptRequest.headers["Content-Type"], "application/json");
  assert.equal(JSON.parse(gptRequest.body).transport.sdp, SDP);

  const qwenRequest = buildWebRtcSessionRequest({
    protocol: "qwen-omni",
    offerSdp: SDP,
  });
  assert.equal(qwenRequest.headers["Content-Type"], "application/sdp");
  assert.equal(qwenRequest.body, SDP);

  assert.deepEqual(
    parseWebRtcAnswer({
      protocol: "gpt-live",
      bodyText: JSON.stringify({
        session: { id: "sess_123" },
        transport: { type: "webrtc", sdp: SDP },
      }),
    }),
    {
      answerSdp: SDP,
      sessionId: "sess_123",
      session: { id: "sess_123" },
    },
  );
  assert.equal(
    parseWebRtcAnswer({ protocol: "qwen-omni", bodyText: SDP }).answerSdp,
    SDP.replace(/\n/g, "\r\n"),
  );
});

test("builds Qwen and GPT-Session event payloads", () => {
  assert.deepEqual(buildCommentaryEvent("hello", "event-1"), {
    type: "session.commentary.append",
    event_id: "event-1",
    delegation_id: null,
    content: "hello",
  });
  assert.deepEqual(buildSessionCloseEvent(), {
    type: "session.close",
    event_id: "model-check-close",
  });
  assert.deepEqual(buildQwenUserMessage("你好", "input-1"), {
    type: "conversation.item.create",
    event_id: "input-1",
    item: {
      type: "message",
      role: "user",
      content: [{ type: "input_text", text: "你好" }],
    },
  });
  assert.deepEqual(buildQwenResponseCreate("resp-1"), {
    type: "response.create",
    event_id: "resp-1",
  });
});

test("parses shared and Qwen-specific Live events", () => {
  assert.deepEqual(parseLiveEvent('{"type":"session.created"}'), {
    type: "session.created",
  });
  assert.throws(() => parseLiveEvent(""), /为空/);
  assert.throws(() => parseLiveEvent("not json"), /JSON/);
  assert.throws(() => parseLiveEvent('{"event":"bad"}'), /type/);

  assert.equal(
    getEventSummary({
      type: "conversation.item.input_audio_transcription.delta",
      stash: "你好",
    }),
    "你好",
  );
  assert.equal(
    getEventSummary({
      type: "response.audio_transcript.delta",
      delta: "欢迎",
    }),
    "欢迎",
  );
  assert.equal(
    getEventSummary({
      type: "session.updated",
      session: { model: QWEN_REALTIME_MODEL },
    }),
    QWEN_REALTIME_MODEL,
  );
});

test("extracts errors and usage from both protocols", () => {
  assert.equal(
    extractEventError({
      type: "error",
      error: { code: "invalid_audio", message: "PCM16 must be even" },
    }),
    "invalid_audio: PCM16 must be even",
  );
  assert.equal(
    extractEventError({ error: { type: "invalid_request_error" } }),
    "invalid_request_error",
  );
  assert.deepEqual(extractUsage({ usage: { seconds: 12 } }), { seconds: 12 });
  assert.deepEqual(
    extractUsage({
      response: { usage: { total_tokens: 377 } },
    }),
    { totalTokens: 377 },
  );
  assert.equal(formatUsage({ totalTokens: 377 }), "377 tokens");
  assert.equal(formatUsage({ seconds: 128 }), "2 分 8 秒");
});

test("analyzes WebRTC SDP audio/video directions and codecs", () => {
  const local = analyzeSdp(SDP);
  assert.deepEqual(local.audio, {
    present: true,
    direction: "sendrecv",
    codecs: ["OPUS"],
  });
  assert.deepEqual(local.video, {
    present: true,
    direction: "sendonly",
    codecs: ["VP8"],
  });
  assert.equal(canSendMedia(local.audio), true);
  assert.equal(canReceiveMedia(local.audio), true);
  assert.equal(canSendMedia(local.video), true);
  assert.equal(canReceiveMedia(local.video), false);
  assert.equal(canSendMedia({ present: true, direction: "recvonly" }), false);
});

test("normalizes transient history checks and builds metadata", () => {
  const initial = createInitialChecks();
  initial.handshake = {
    ...initial.handshake,
    status: "pass",
    detail: "ready",
  };
  initial["voice-output"] = {
    ...initial["voice-output"],
    status: "running",
    detail: "waiting",
  };
  const normalized = normalizeStableChecks(initial);
  assert.equal(normalized.handshake.status, "pass");
  assert.equal(normalized["voice-output"].status, "cancelled");
  assert.equal(isAllowedHistoryCheck(normalized.handshake), true);
  assert.equal(isAllowedHistoryCheck(normalized["voice-output"]), true);
  assert.equal(
    isAllowedHistoryCheck({ status: "pending", detail: "等待会话" }),
    false,
  );

  assert.deepEqual(
    buildModelCheckHistoryMetadata({
      endpoint: "https://example.test/api/v1/webrtc/realtime",
      model: QWEN_REALTIME_MODEL,
      checks: initial,
    }),
    {
      title: `${QWEN_REALTIME_MODEL} · WebRTC`,
      summary:
        "1/6 项通过 · https://example.test/api/v1/webrtc/realtime",
    },
  );
});

test("exposes six capability checks", () => {
  assert.deepEqual(
    CHECK_DEFINITIONS.map((item) => item.id),
    [
      "handshake",
      "voice-output",
      "output-transcript",
      "voice-input",
      "video-input",
      "duplex",
    ],
  );
});
