const started = Date.UTC(2026, 11, 8, 10, 32, 0);
const sessionID = "ses_demo_run_7f82a143";
const firstMessage = "msg_demo_assistant_001";
const secondMessage = "msg_demo_assistant_002";

const events = [
  {
    type: "step_start",
    timestamp: started,
    sessionID,
    part: {
      id: "prt_step_start_001",
      sessionID,
      messageID: firstMessage,
      type: "step-start",
      snapshot: "snapshot_001",
    },
  },
  {
    type: "reasoning",
    timestamp: started + 140,
    sessionID,
    part: {
      id: "prt_reasoning_001",
      sessionID,
      messageID: firstMessage,
      type: "reasoning",
      text: "先确认入口和现有错误路径，",
      time: { start: started + 80, end: started + 140 },
    },
  },
  {
    type: "reasoning",
    timestamp: started + 270,
    sessionID,
    part: {
      id: "prt_reasoning_001",
      sessionID,
      messageID: firstMessage,
      type: "reasoning",
      text: "再运行最小范围测试。",
      time: { start: started + 80, end: started + 270 },
    },
  },
  {
    type: "text",
    timestamp: started + 410,
    sessionID,
    part: {
      id: "prt_text_001",
      sessionID,
      messageID: firstMessage,
      type: "text",
      text: "我会先检查入口配置和失败分支，",
      time: { start: started + 350, end: started + 410 },
    },
  },
  {
    type: "text",
    timestamp: started + 520,
    sessionID,
    part: {
      id: "prt_text_001",
      sessionID,
      messageID: firstMessage,
      type: "text",
      text: "再针对问题做最小修改。",
      time: { start: started + 350, end: started + 520 },
    },
  },
  {
    type: "tool_use",
    timestamp: started + 820,
    sessionID,
    part: {
      partID: "prt_tool_read_001",
      sessionID,
      messageID: firstMessage,
      type: "tool",
      id: "call_demo_read_001",
      tool: "read",
      state: {
        status: "completed",
        input: { filePath: "src/http/routes.ts" },
        output:
          "import { paymentWebhook } from '../webhooks/payment'\n\nrouter.post('/webhooks/payment', paymentWebhook)",
        title: "src/http/routes.ts",
        metadata: { preview: "routes.ts" },
        time: { start: started + 560, end: started + 820 },
      },
    },
  },
  {
    type: "tool_use",
    timestamp: started + 1260,
    sessionID,
    part: {
      partID: "prt_tool_bash_001",
      sessionID,
      messageID: firstMessage,
      type: "tool",
      id: "call_demo_bash_001",
      tool: "bash",
      state: {
        status: "completed",
        input: { command: "npm test -- payment-webhook" },
        output:
          "PASS tests/webhooks/payment.test.ts\nTests: 1 failed, 3 passed\nDuplicate delivery did not release the claimed event.",
        title: "Run payment webhook tests",
        metadata: { exit: 1 },
        time: { start: started + 860, end: started + 1260 },
      },
    },
  },
  {
    type: "step_finish",
    timestamp: started + 1300,
    sessionID,
    part: {
      id: "prt_step_finish_001",
      sessionID,
      messageID: firstMessage,
      type: "step-finish",
      reason: "tool-calls",
      snapshot: "snapshot_001",
      cost: 0.0031,
      tokens: {
        input: 8421,
        output: 612,
        reasoning: 322,
        cache: { read: 4096, write: 0 },
      },
    },
  },
  {
    type: "step_start",
    timestamp: started + 1380,
    sessionID,
    part: {
      id: "prt_step_start_002",
      sessionID,
      messageID: secondMessage,
      type: "step-start",
      snapshot: "snapshot_002",
    },
  },
  {
    type: "text",
    timestamp: started + 1580,
    sessionID,
    part: {
      id: "prt_text_002",
      sessionID,
      messageID: secondMessage,
      type: "text",
      text: "失败原因是异常路径没有释放占位记录。",
      time: { start: started + 1430, end: started + 1580 },
    },
  },
  {
    type: "tool_use",
    timestamp: started + 1880,
    sessionID,
    part: {
      partID: "prt_tool_edit_001",
      sessionID,
      messageID: secondMessage,
      type: "tool",
      id: "call_demo_edit_001",
      tool: "edit",
      state: {
        status: "completed",
        input: {
          filePath: "src/webhooks/payment.ts",
          oldString: "throw error",
          newString:
            "await releasePaymentEvent(event.id)\n    throw error",
        },
        output:
          "Successfully updated src/webhooks/payment.ts\n\n+ await releasePaymentEvent(event.id)",
        title: "src/webhooks/payment.ts",
        metadata: { additions: 1, deletions: 0 },
        time: { start: started + 1620, end: started + 1880 },
      },
    },
  },
  {
    type: "tool_use",
    timestamp: started + 2460,
    sessionID,
    part: {
      partID: "prt_tool_bash_002",
      sessionID,
      messageID: secondMessage,
      type: "tool",
      id: "call_demo_bash_002",
      tool: "bash",
      state: {
        status: "completed",
        input: { command: "npm test -- payment-webhook" },
        output:
          "PASS tests/webhooks/payment.test.ts\n  ok duplicates a delivery\n  ok releases the claim after failure\n\nTests: 4 passed, 4 total",
        title: "Run payment webhook tests",
        metadata: { exit: 0 },
        time: { start: started + 1940, end: started + 2460 },
      },
    },
  },
  {
    type: "background_wait",
    timestamp: started + 2510,
    sessionID,
    jobs: [],
  },
  {
    type: "text",
    timestamp: started + 2720,
    sessionID,
    part: {
      id: "prt_text_003",
      sessionID,
      messageID: secondMessage,
      type: "text",
      text: "已补上失败路径的占位释放，4 个 webhook 测试全部通过。",
      time: { start: started + 2520, end: started + 2720 },
    },
  },
  {
    type: "step_finish",
    timestamp: started + 2790,
    sessionID,
    part: {
      id: "prt_step_finish_002",
      sessionID,
      messageID: secondMessage,
      type: "step-finish",
      reason: "stop",
      snapshot: "snapshot_002",
      cost: 0.0048,
      tokens: {
        input: 12380,
        output: 744,
        reasoning: 188,
        cache: { read: 7172, write: 512 },
      },
    },
  },
];

export const demoJsonl = events.map((event) => JSON.stringify(event)).join("\n");

export default demoJsonl;
