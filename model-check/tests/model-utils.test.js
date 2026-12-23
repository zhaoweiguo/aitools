import test from "node:test";
import assert from "node:assert/strict";
import {
  buildChatRequest,
  buildModelCheckHistoryMetadata,
  DEFAULT_MODEL,
  extractChatResponse,
  MODEL_TESTS,
  normalizeEndpoint,
  runModelCheck,
  summarizeResults,
} from "../src/model-utils.js";

test("defaults to GPT-Live-1.2 and exposes six capability tests", () => {
  assert.equal(DEFAULT_MODEL, "GPT-Live-1.2");
  assert.equal(MODEL_TESTS.length, 6);
  assert.deepEqual(
    MODEL_TESTS.map((item) => item.id),
    ["availability", "instruction", "structured", "reasoning", "chinese", "coding"],
  );
});

test("normalizes common OpenAI-compatible endpoint forms", () => {
  assert.equal(
    normalizeEndpoint("https://example.com/v1"),
    "https://example.com/v1/chat/completions",
  );
  assert.equal(
    normalizeEndpoint("https://example.com/v1/"),
    "https://example.com/v1/chat/completions",
  );
  assert.equal(
    normalizeEndpoint("https://example.com/v1/chat/completions"),
    "https://example.com/v1/chat/completions",
  );
  assert.equal(
    normalizeEndpoint("https://example.com"),
    "https://example.com/v1/chat/completions",
  );
  assert.throws(() => normalizeEndpoint("file:///tmp/model"), /http/);
});

test("builds a deterministic OpenAI chat request", () => {
  const request = buildChatRequest({
    model: "GPT-Live-1.2",
    prompt: "ping",
    systemPrompt: "be concise",
  });
  assert.deepEqual(request, {
    model: "GPT-Live-1.2",
    messages: [
      { role: "system", content: "be concise" },
      { role: "user", content: "ping" },
    ],
    temperature: 0,
    stream: false,
  });
});

test("extracts text, reasoning, and usage from chat responses", () => {
  const extracted = extractChatResponse({
    model: "GPT-Live-1.2",
    choices: [
      {
        finish_reason: "stop",
        message: {
          content: [{ type: "text", text: "OK" }],
          reasoning_content: "checking",
        },
      },
    ],
    usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 },
  });
  assert.deepEqual(extracted, {
    content: "OK",
    reasoning: "checking",
    model: "GPT-Live-1.2",
    finishReason: "stop",
    usage: { promptTokens: 10, completionTokens: 2, totalTokens: 12 },
  });
});

test("runs availability probe through injected fetch", async () => {
  let request;
  const fakeFetch = async (url, options) => {
    request = { url, options, body: JSON.parse(options.body) };
    return {
      ok: true,
      status: 200,
      statusText: "OK",
      text: async () =>
        JSON.stringify({
          model: "GPT-Live-1.2",
          choices: [{ message: { content: "OK" }, finish_reason: "stop" }],
          usage: { total_tokens: 9 },
        }),
    };
  };

  const result = await runModelCheck({
    endpoint: "https://example.com/v1",
    apiKey: "secret",
    model: "GPT-Live-1.2",
    testCase: MODEL_TESTS[0],
    fetchImpl: fakeFetch,
  });

  assert.equal(request.url, "https://example.com/v1/chat/completions");
  assert.equal(request.options.headers.Authorization, "Bearer secret");
  assert.equal(request.body.model, "GPT-Live-1.2");
  assert.equal(request.body.temperature, 0);
  assert.equal(result.status, "pass");
  assert.equal(result.pass, true);
  assert.equal(result.content, "OK");
  assert.equal(result.usage.totalTokens, 9);
});

test("reports HTTP errors without throwing", async () => {
  const result = await runModelCheck({
    endpoint: "https://example.com/v1",
    model: "GPT-Live-1.2",
    testCase: MODEL_TESTS[0],
    fetchImpl: async () => ({
      ok: false,
      status: 401,
      statusText: "Unauthorized",
      text: async () => JSON.stringify({ error: { message: "Invalid API key" } }),
    }),
  });

  assert.equal(result.status, "error");
  assert.equal(result.httpStatus, 401);
  assert.equal(result.error, "Invalid API key");
});

test("fails validation when model ignores the requested format", () => {
  const instruction = MODEL_TESTS.find((item) => item.id === "instruction");
  const structured = MODEL_TESTS.find((item) => item.id === "structured");
  const reasoning = MODEL_TESTS.find((item) => item.id === "reasoning");

  assert.equal(instruction.validate('"ALPHA-7-BRAVO"').pass, false);
  assert.equal(instruction.validate("ALPHA-7-BRAVO").pass, true);
  assert.equal(structured.validate('```json\n{"status":"ok","score":7,"items":["a","b"]}\n```').pass, true);
  assert.equal(structured.validate('{"status":"ok"}').pass, false);
  assert.equal(reasoning.validate("答案是 23。").pass, true);
  assert.equal(reasoning.validate("24").pass, false);
});

test("validates Chinese and coding probes", () => {
  const chinese = MODEL_TESTS.find((item) => item.id === "chinese");
  const coding = MODEL_TESTS.find((item) => item.id === "coding");

  assert.equal(chinese.validate("缓存是存放热点数据以加速读取的临时存储。").pass, true);
  assert.equal(chinese.validate("cache").pass, false);
  assert.equal(
    coding.validate(
      "function sumEven(numbers) { return numbers.reduce((sum, n) => n % 2 === 0 ? sum + n : sum, 0); }",
    ).pass,
    true,
  );
  assert.equal(
    coding.validate(
      "function sumEven(numbers) { let total = 0; for (const n of numbers) { if (n % 2 === 0) total += n; } return total; }",
    ).pass,
    true,
  );
  assert.equal(coding.validate("const sumEven = (n) => n;").pass, false);
});

test("summarizes results and builds history metadata", () => {
  const results = [
    { status: "pass", latencyMs: 100, usage: { totalTokens: 10 } },
    { status: "pass", latencyMs: 140, usage: { totalTokens: 20 } },
    { status: "fail", latencyMs: 120, usage: { totalTokens: 30 } },
    { status: "error", latencyMs: 200, usage: { totalTokens: 0 } },
  ];
  assert.deepEqual(summarizeResults(results), {
    total: 4,
    passed: 2,
    failed: 1,
    errors: 1,
    passRate: 50,
    averageLatencyMs: 140,
    totalTokens: 60,
  });
  assert.deepEqual(
    buildModelCheckHistoryMetadata({
      endpoint: "https://example.com/v1",
      model: "GPT-Live-1.2",
      results,
    }),
    {
      title: "GPT-Live-1.2 · https://example.com/v1",
      summary: "2/4 通过 · 平均 140 ms",
    },
  );
});
