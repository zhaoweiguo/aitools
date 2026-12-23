import test from "node:test";
import assert from "node:assert/strict";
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
  extractEventError,
  formatUsage,
  isAllowedHistoryCheck,
  normalizeSessionEndpoint,
  normalizeStableChecks,
  parseLiveEvent,
} from "../src/model-utils.js";

const SDP = `v=0
m=audio 9 UDP/TLS/RTP/SAVPF 111
a=sendrecv
a=rtpmap:111 opus/48000/2
m=video 9 UDP/TLS/RTP/SAVPF 102
a=sendonly
a=rtpmap:102 H264/90000
a=fmtp:102 level-asymmetry-allowed=1;packetization-mode=1
`;

test("describes GPT-Live-1.2 as a realtime voice and video model", () => {
  assert.equal(DEFAULT_MODEL, "GPT-Live-1.2");
  assert.equal(CHECK_DEFINITIONS.length, 6);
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

test("normalizes Live session endpoints without appending chat paths", () => {
  assert.equal(
    normalizeSessionEndpoint("https://api.openai.com/v1"),
    "https://api.openai.com/v1/live/sessions",
  );
  assert.equal(
    normalizeSessionEndpoint("https://api.openai.com/v1/live/sessions/"),
    "https://api.openai.com/v1/live/sessions",
  );
  assert.equal(
    normalizeSessionEndpoint(
      "https://resource.openai.azure.com/openai/v1",
    ),
    "https://resource.openai.azure.com/openai/v1/live/sessions",
  );
  assert.equal(
    normalizeSessionEndpoint("https://proxy.example/live"),
    "https://proxy.example/live",
  );
  assert.throws(
    () => normalizeSessionEndpoint("wss://example.com/live"),
    /http/,
  );
});

test("builds startup session configuration using speech_eagerness", () => {
  assert.deepEqual(
    buildSessionConfig({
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
    () => buildSessionConfig({ speechEagerness: "fast" }),
    /speech_eagerness/,
  );
});

test("builds WebRTC session creation payload with an SDP offer", () => {
  const session = buildSessionConfig();
  const body = buildWebRtcSessionRequest({ session, offerSdp: SDP });
  assert.equal(body.transport.type, "webrtc");
  assert.equal(body.transport.sdp, SDP);
  assert.equal(body.session.model, "GPT-Live-1.2");
  assert.throws(
    () => buildWebRtcSessionRequest({ session, offerSdp: "" }),
    /SDP offer/,
  );
});

test("builds commentary and close events for a Live session", () => {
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
});

test("parses Live events and extracts typed error messages", () => {
  assert.deepEqual(parseLiveEvent('{"type":"session.started"}'), {
    type: "session.started",
  });
  assert.throws(() => parseLiveEvent(""), /为空/);
  assert.throws(() => parseLiveEvent("not json"), /JSON/);
  assert.throws(() => parseLiveEvent('{"event":"bad"}'), /type/);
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
  assert.equal(extractEventError({ error: "broken" }), "broken");
});

test("analyzes local and remote SDP media directions and codecs", () => {
  const local = analyzeSdp(SDP);
  assert.deepEqual(local.audio, {
    present: true,
    direction: "sendrecv",
    codecs: ["OPUS"],
  });
  assert.deepEqual(local.video, {
    present: true,
    direction: "sendonly",
    codecs: ["H264"],
  });
  assert.equal(canSendMedia(local.audio), true);
  assert.equal(canReceiveMedia(local.audio), true);
  assert.equal(canSendMedia(local.video), true);
  assert.equal(canReceiveMedia(local.video), false);
  assert.equal(canSendMedia({ present: true, direction: "recvonly" }), false);
  assert.equal(canReceiveMedia({ present: true, direction: "recvonly" }), true);
});

test("normalizes transient running history checks as cancelled", () => {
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
  assert.equal(normalized["voice-output"].detail, "会话在检测完成前已结束");
  assert.equal(isAllowedHistoryCheck(normalized.handshake), true);
  assert.equal(
    isAllowedHistoryCheck(normalized["voice-output"]),
    true,
  );
  assert.equal(
    isAllowedHistoryCheck({
      status: "error",
      detail: "会话接口返回 HTTP 401",
    }),
    true,
  );
  assert.equal(
    isAllowedHistoryCheck({ status: "pending", detail: "等待会话" }),
    false,
  );
});

test("formats session usage and history metadata", () => {
  assert.equal(formatUsage({ seconds: 0 }), "0 秒");
  assert.equal(formatUsage({ seconds: 128 }), "2 分 8 秒");
  const checks = createInitialChecks();
  checks.handshake.status = "pass";
  checks["voice-output"].status = "pass";
  assert.deepEqual(
    buildModelCheckHistoryMetadata({
      endpoint: "https://api.openai.com/v1/live/sessions",
      model: "GPT-Live-1.2",
      checks,
    }),
    {
      title: "GPT-Live-1.2 · WebRTC",
      summary:
        "2/6 项通过 · https://api.openai.com/v1/live/sessions",
    },
  );
});
