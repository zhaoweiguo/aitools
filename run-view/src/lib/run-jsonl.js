const KNOWN_EVENT_TYPES = new Set([
  "step_start",
  "step_finish",
  "text",
  "reasoning",
  "tool_use",
  "retry",
  "background_wait",
  "error",
]);

export const EVENT_META = {
  step_start: { label: "步骤开始", tone: "blue", group: "step" },
  step_finish: { label: "步骤结束", tone: "mint", group: "step" },
  text: { label: "文本增量", tone: "mint", group: "content" },
  reasoning: { label: "思考增量", tone: "violet", group: "content" },
  tool_use: { label: "工具调用", tone: "amber", group: "tool" },
  retry: { label: "重试", tone: "warning", group: "control" },
  background_wait: { label: "后台等待", tone: "warning", group: "control" },
  error: { label: "运行错误", tone: "danger", group: "control" },
  unknown: { label: "未知事件", tone: "muted", group: "control" },
};

export function formatNumber(value, options = {}) {
  if (value == null || Number.isNaN(Number(value))) return "—";
  return new Intl.NumberFormat("zh-CN", {
    notation: Number(value) >= 100000 ? "compact" : "standard",
    maximumFractionDigits: 1,
    ...options,
  }).format(Number(value));
}

export function formatCost(value) {
  if (value == null || Number.isNaN(Number(value))) return "—";
  const number = Number(value);
  if (number === 0) return "$0.00";
  return number < 0.01 ? `$${number.toFixed(4)}` : `$${number.toFixed(2)}`;
}

export function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return "—";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(ms < 10000 ? 1 : 0)}s`;
  const minutes = Math.floor(ms / 60000);
  const seconds = Math.round((ms % 60000) / 1000);
  return `${minutes}m ${seconds}s`;
}

function toTime(value) {
  if (value == null || value === "") return NaN;
  const time = typeof value === "number" ? value : new Date(value).getTime();
  return Number.isFinite(time) ? time : NaN;
}

export function formatDateTime(value) {
  const time = toTime(value);
  if (!Number.isFinite(time)) return "—";
  return new Date(time).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

export function formatClock(value) {
  const time = toTime(value);
  if (!Number.isFinite(time)) return "";
  return new Date(time).toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

export function contentToText(value) {
  if (value == null) return "";
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    return value
      .map((item) => {
        if (typeof item === "string") return item;
        if (item?.type === "text") return item.text || "";
        return JSON.stringify(item, null, 2);
      })
      .filter(Boolean)
      .join("\n\n");
  }
  return JSON.stringify(value, null, 2);
}

function appendStreamChunk(current, incoming) {
  if (!incoming) return current;
  if (!current) return incoming;
  if (current === incoming || current.endsWith(incoming)) return current;
  if (incoming.startsWith(current)) return incoming;
  return current + incoming;
}

function eventType(event) {
  return KNOWN_EVENT_TYPES.has(event.type) ? event.type : "unknown";
}

function eventMessageID(event) {
  return String(
    event.part?.messageID ??
      event.messageID ??
      event.part?.assistantMessageID ??
      event.raw?.messageID ??
      "",
  );
}

function parseLine(line, lineNumber) {
  let raw;
  try {
    raw = JSON.parse(line);
  } catch (error) {
    throw new Error(
      `第 ${lineNumber} 行不是有效 JSON：${error instanceof Error ? error.message : "格式错误"}`,
    );
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error(`第 ${lineNumber} 行不是 JSON 对象。`);
  }
  const part = raw.part && typeof raw.part === "object" ? raw.part : null;
  return {
    line: lineNumber,
    type: String(raw.type || "unknown"),
    timestamp: raw.timestamp ?? raw.time ?? part?.time?.end ?? part?.time?.start ?? null,
    sessionID: String(raw.sessionID ?? part?.sessionID ?? ""),
    messageID: eventMessageID({ raw, part }),
    part,
    error: raw.error && typeof raw.error === "object" ? raw.error : null,
    jobs: Array.isArray(raw.jobs) ? raw.jobs : [],
    raw,
  };
}

function normalizeTool(part, fallbackId) {
  const state = part?.state && typeof part.state === "object" ? part.state : {};
  const isError =
    state.status === "error" ||
    Boolean(state.error) ||
    ["error", "failed", "failure"].includes(String(state.status || "").toLowerCase());
  const startedAt = state.time?.start;
  const endedAt = state.time?.end;
  return {
    id: String(part?.id ?? part?.callID ?? fallbackId),
    partID: String(part?.partID ?? ""),
    name: String(part?.tool ?? "unknown_tool"),
    args: state.input && typeof state.input === "object" ? state.input : {},
    title: String(state.title || ""),
    status: String(state.status || (isError ? "error" : "completed")),
    isError,
    output: contentToText(
      state.status === "error" ? state.error : (state.output ?? state.error ?? ""),
    ),
    metadata: state.metadata && typeof state.metadata === "object" ? state.metadata : {},
    startedAt: Number.isFinite(Number(startedAt)) ? Number(startedAt) : null,
    endedAt: Number.isFinite(Number(endedAt)) ? Number(endedAt) : null,
    durationMs:
      Number.isFinite(Number(startedAt)) && Number.isFinite(Number(endedAt))
        ? Math.max(0, Number(endedAt) - Number(startedAt))
        : 0,
  };
}

function tokenMetrics(part) {
  const tokens = part?.tokens && typeof part.tokens === "object" ? part.tokens : null;
  if (!tokens && part?.cost == null) return null;
  return {
    input: Number(tokens?.input || 0),
    output: Number(tokens?.output || 0),
    reasoning: Number(tokens?.reasoning || 0),
    cacheRead: Number(tokens?.cache?.read || 0),
    cacheWrite: Number(tokens?.cache?.write || 0),
    cost: Number(part?.cost || 0),
    finishReason: String(part?.reason || ""),
  };
}

function emptyStep(messageID) {
  return {
    messageID,
    events: [],
    texts: new Map(),
    reasonings: new Map(),
    tools: [],
    startTimestamp: null,
    endTimestamp: null,
    startedAt: null,
    finishedAt: null,
    finish: "",
    metrics: null,
    retries: [],
    error: "",
    firstEventIndex: Number.MAX_SAFE_INTEGER,
  };
}

function ensureStep(steps, messageID, event, eventIndex) {
  const key = messageID || "unassigned";
  let step = steps.get(key);
  if (!step) {
    step = emptyStep(key);
    steps.set(key, step);
  }
  step.firstEventIndex = Math.min(step.firstEventIndex, eventIndex);
  step.events.push(event);
  return step;
}

function aggregatePart(map, part, field) {
  const id = String(part?.id ?? `${field}-${map.size + 1}`);
  const existing = map.get(id) || {
    id,
    text: "",
    startTimestamp: null,
    endTimestamp: null,
  };
  existing.text = appendStreamChunk(existing.text, contentToText(part?.[field]));
  if (existing.startTimestamp == null) {
    existing.startTimestamp = part?.time?.start ?? null;
  }
  if (part?.time?.end != null) existing.endTimestamp = part.time.end;
  map.set(id, existing);
}

function buildStep(rawStep, index) {
  const tools = rawStep.tools.map((tool, toolIndex) => ({
    ...tool,
    id: tool.id || `tool-${index + 1}-${toolIndex + 1}`,
  }));
  const text = [...rawStep.texts.values()].map((item) => item.text).join("");
  const reasoning = [...rawStep.reasonings.values()].map((item) => item.text).join("");
  const status = rawStep.error
    ? "failed"
    : rawStep.finish
      ? rawStep.finish
      : rawStep.finishedAt
        ? "finished"
        : "incomplete";
  return {
    id: index + 1,
    index: index + 1,
    messageID: rawStep.messageID,
    timestamp: rawStep.startTimestamp ?? rawStep.events[0]?.timestamp ?? null,
    startedAt: rawStep.startedAt,
    finishedAt: rawStep.finishedAt,
    durationMs:
      Number.isFinite(rawStep.startedAt) && Number.isFinite(rawStep.finishedAt)
        ? Math.max(0, rawStep.finishedAt - rawStep.startedAt)
        : 0,
    text,
    reasoning,
    tools,
    status,
    finish: rawStep.finish,
    metrics: rawStep.metrics,
    retries: rawStep.retries,
    error: rawStep.error,
    events: rawStep.events,
  };
}

function summarizeEvents(events) {
  const counts = {};
  for (const event of events) {
    const type = eventType(event);
    counts[type] = (counts[type] || 0) + 1;
  }
  return counts;
}

export function parseRunJsonl(text, fileName = "opencode-run.jsonl") {
  const source = String(text || "").replace(/^\uFEFF/, "");
  if (!source.trim()) throw new Error("文件为空。");
  const lines = source.split(/\r?\n/);
  const events = [];
  lines.forEach((line, index) => {
    const trimmed = line.trim();
    if (trimmed) events.push(parseLine(trimmed, index + 1));
  });
  if (!events.length) throw new Error("文件中没有 JSONL 事件。");
  const recognized = events.some(
    (event) => event.sessionID || event.part || KNOWN_EVENT_TYPES.has(event.type),
  );
  if (!recognized) {
    throw new Error("文件不是 OpenCode run --format json 输出的 JSONL 事件流。");
  }

  const steps = new Map();
  events.forEach((event, index) => {
    const type = eventType(event);
    const messageID = eventMessageID(event);

    if (type === "background_wait" || type === "error" || type === "unknown") {
      const step = messageID ? ensureStep(steps, messageID, event, index) : null;
      if (step && type === "error") {
        step.error = String(event.error?.message || event.raw?.message || "运行失败");
      }
      return;
    }

    const step = ensureStep(steps, messageID, event, index);
    if (!step) return;
    if (event.timestamp != null) {
      if (step.startTimestamp == null) step.startTimestamp = event.timestamp;
      step.endTimestamp = event.timestamp;
    }

    if (type === "step_start") {
      step.startedAt = toTime(event.timestamp);
      const startedParts = step.events.filter((item) => eventType(item) === "step_start");
      step.startTimestamp =
        startedParts.find((item) => item.timestamp != null)?.timestamp ?? event.timestamp;
    } else if (type === "step_finish") {
      step.finishedAt = toTime(event.timestamp);
      step.finish = String(event.part?.reason || "");
      step.metrics = tokenMetrics(event.part);
    } else if (type === "text") {
      aggregatePart(step.texts, event.part, "text");
    } else if (type === "reasoning") {
      aggregatePart(step.reasonings, event.part, "text");
    } else if (type === "tool_use") {
      step.tools.push(normalizeTool(event.part, `${index + 1}`));
      const error = event.part?.state?.error;
      if (error) step.error = contentToText(error);
    } else if (type === "retry") {
      step.retries.push({
        attempt: Number(event.raw?.attempt || 0),
        nextRetryAt: event.raw?.nextRetryAt ?? null,
        error: event.error,
      });
    }
  });

  const normalizedSteps = [...steps.values()]
    .sort((a, b) => a.firstEventIndex - b.firstEventIndex)
    .map(buildStep);
  const timestamps = events
    .map((event) => toTime(event.timestamp))
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  const firstTimestamp = timestamps[0] ?? null;
  const lastTimestamp = timestamps[timestamps.length - 1] ?? null;
  const sessionID = events.find((event) => event.sessionID)?.sessionID || "";
  const runError =
    events.find((event) => eventType(event) === "error")?.error?.message || "";
  const metrics = normalizedSteps.reduce(
    (total, step) => {
      total.toolCalls += step.tools.length;
      if (step.metrics) {
        total.inputTokens += step.metrics.input;
        total.outputTokens += step.metrics.output;
        total.reasoningTokens += step.metrics.reasoning;
        total.cachedTokens += step.metrics.cacheRead;
        total.cacheWriteTokens += step.metrics.cacheWrite;
        total.costUsd += step.metrics.cost;
      }
      return total;
    },
    {
      inputTokens: 0,
      outputTokens: 0,
      reasoningTokens: 0,
      cachedTokens: 0,
      cacheWriteTokens: 0,
      costUsd: 0,
      toolCalls: 0,
    },
  );
  const eventCounts = summarizeEvents(events);
  return {
    type: "opencode-run-v2",
    fileName,
    importedAt: new Date().toISOString(),
    sourceBytes: new Blob([source]).size,
    source,
    sessionID,
    error: runError,
    events,
    eventCounts,
    steps: normalizedSteps,
    metrics: {
      ...metrics,
      totalSteps: normalizedSteps.length,
      totalEvents: events.length,
      failedSteps: normalizedSteps.filter((step) => step.error || step.status === "failed").length,
      retries: eventCounts.retry || 0,
      backgroundWaits: eventCounts.background_wait || 0,
    },
    firstTimestamp,
    lastTimestamp,
    durationMs:
      firstTimestamp != null && lastTimestamp != null
        ? Math.max(0, lastTimestamp - firstTimestamp)
        : 0,
    title: sessionID ? `OpenCode run · ${sessionID.replace(/^ses_/, "").slice(0, 10)}` : "OpenCode run",
  };
}

export function getRunHistoryMetadata({ fileName = "", view = "timeline" } = {}, run) {
  const labels = {
    timeline: "时间线",
    events: "事件流",
    tools: "工具调用",
    metrics: "运行指标",
  };
  return {
    title: run?.title || fileName || "OpenCode run",
    summary: [
      fileName,
      `${run?.metrics.totalSteps || 0} 步`,
      `${run?.metrics.totalEvents || 0} 个事件`,
      `${run?.metrics.toolCalls || 0} 次工具调用`,
      labels[view] || labels.timeline,
    ]
      .filter(Boolean)
      .join(" · "),
  };
}

export function getRunBundleStats(run) {
  return {
    steps: run?.metrics.totalSteps || 0,
    events: run?.metrics.totalEvents || 0,
    tools: run?.metrics.toolCalls || 0,
    errors: run?.metrics.failedSteps || 0,
  };
}

export function argumentValue(args, keys = []) {
  if (!args || typeof args !== "object") return "";
  const normalize = (value) =>
    String(value || "")
      .replace(/[_-]/g, "")
      .toLowerCase();
  const wanted = keys.map(normalize);
  const entry = Object.entries(args).find(([key]) => wanted.includes(normalize(key)));
  if (!entry || entry[1] == null) return "";
  return typeof entry[1] === "string" ? entry[1] : JSON.stringify(entry[1]);
}
