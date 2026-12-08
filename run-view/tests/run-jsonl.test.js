import test from "node:test";
import assert from "node:assert/strict";
import demoJsonl from "../src/lib/demo.js";
import {
  getRunBundleStats,
  getRunHistoryMetadata,
  parseRunJsonl,
} from "../src/lib/run-jsonl.js";

test("parses OpenCode run JSONL and aggregates streamed parts by message", () => {
  const run = parseRunJsonl(demoJsonl, "opencode-run.jsonl");
  assert.equal(run.type, "opencode-run-v2");
  assert.equal(run.sessionID, "ses_demo_run_7f82a143");
  assert.equal(run.steps.length, 2);
  assert.match(run.steps[0].text, /检查入口配置/);
  assert.match(run.steps[0].text, /最小修改/);
  assert.equal(run.steps[0].reasoning, "先确认入口和现有错误路径，再运行最小范围测试。");
  assert.equal(run.steps[1].text, "失败原因是异常路径没有释放占位记录。已补上失败路径的占位释放，4 个 webhook 测试全部通过。");
});

test("normalizes tool events and usage metrics", () => {
  const run = parseRunJsonl(demoJsonl, "opencode-run.jsonl");
  assert.equal(run.metrics.toolCalls, 4);
  assert.equal(run.metrics.inputTokens, 20801);
  assert.equal(run.metrics.outputTokens, 1356);
  assert.equal(run.metrics.reasoningTokens, 510);
  assert.equal(run.metrics.cachedTokens, 11268);
  assert.equal(run.steps[0].tools[0].name, "read");
  assert.equal(run.steps[0].tools[1].status, "completed");
  assert.match(run.steps[0].tools[1].output, /1 failed, 3 passed/);
  assert.equal(run.steps[1].finish, "stop");
  assert.equal(run.eventCounts.background_wait, 1);
});

test("preserves a tool error as a failed call", () => {
  const line = JSON.stringify({
    type: "tool_use",
    timestamp: 1765189930000,
    sessionID: "ses_error",
    part: {
      partID: "prt_error",
      sessionID: "ses_error",
      messageID: "msg_error",
      type: "tool",
      id: "call_error",
      tool: "bash",
      state: {
        status: "error",
        input: { command: "npm test" },
        error: "Command exited with code 1",
        time: { start: 1765189929000, end: 1765189930000 },
      },
    },
  });
  const run = parseRunJsonl(line, "error.jsonl");
  assert.equal(run.steps[0].tools[0].isError, true);
  assert.match(run.steps[0].tools[0].output, /code 1/);
  assert.equal(run.steps[0].status, "failed");
  assert.equal(run.metrics.failedSteps, 1);
});

test("accepts an error-only run event", () => {
  const run = parseRunJsonl(
    JSON.stringify({
      type: "error",
      timestamp: 1765189930000,
      sessionID: "ses_failed",
      error: { type: "unknown", message: "Prompt was not promoted" },
    }),
    "failed.jsonl",
  );
  assert.equal(run.sessionID, "ses_failed");
  assert.equal(run.error, "Prompt was not promoted");
  assert.equal(run.steps.length, 0);
  assert.equal(run.metrics.totalEvents, 1);
});

test("reports malformed lines with their source line number", () => {
  assert.throws(
    () => parseRunJsonl('{"type":"step_start"}\nnot-json', "broken.jsonl"),
    /第 2 行不是有效 JSON/,
  );
  assert.throws(() => parseRunJsonl("", "empty.jsonl"), /文件为空/);
  assert.throws(() => parseRunJsonl("{}", "other.jsonl"), /不是 OpenCode run/);
});

test("builds history metadata and compact bundle stats", () => {
  const run = parseRunJsonl(demoJsonl, "run.jsonl");
  assert.deepEqual(getRunBundleStats(run), {
    steps: 2,
    events: 15,
    tools: 4,
    errors: 0,
  });
  assert.deepEqual(getRunHistoryMetadata({ fileName: "run.jsonl", view: "events" }, run), {
    title: "OpenCode run · demo_run_7",
    summary: "run.jsonl · 2 步 · 15 个事件 · 4 次工具调用 · 事件流",
  });
});
