export const DEFAULT_MODEL = "GPT-Live-1.2";
export const DEFAULT_BASE_URL = "https://api.openai.com/v1";
export const DEFAULT_TIMEOUT_MS = 30000;

export const MODEL_TESTS = [
  {
    id: "availability",
    title: "基础可用性",
    category: "可用性",
    description: "确认接口可连接、鉴权有效，并能返回非空文本。",
    prompt: "请只回复：OK",
    validate(content) {
      const pass = /\bok\b/i.test(content);
      return {
        pass,
        detail: pass ? "收到有效响应 OK" : "响应中没有找到 OK",
      };
    },
  },
  {
    id: "instruction",
    title: "指令遵循",
    category: "指令",
    description: "检查模型是否严格按格式输出，不添加多余内容。",
    prompt: "请严格只输出以下内容，不要添加引号、解释或其他字符：ALPHA-7-BRAVO",
    validate(content) {
      const pass = content.trim() === "ALPHA-7-BRAVO";
      return {
        pass,
        detail: pass ? "输出与目标字符串完全一致" : "输出包含额外字符或内容不一致",
      };
    },
  },
  {
    id: "structured",
    title: "结构化输出",
    category: "数据",
    description: "要求返回合法 JSON，并校验字段与值是否准确。",
    prompt:
      '请只返回一个合法 JSON 对象，不要使用代码块或解释：{"status":"ok","score":7,"items":["a","b"]}',
    validate(content) {
      const cleaned = content
        .trim()
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```$/, "");
      try {
        const value = JSON.parse(cleaned);
        const pass =
          value &&
          value.status === "ok" &&
          value.score === 7 &&
          Array.isArray(value.items) &&
          value.items.length === 2 &&
          value.items[0] === "a" &&
          value.items[1] === "b";
        return {
          pass,
          detail: pass ? "JSON 可解析且字段完全匹配" : "JSON 可解析但字段或值不匹配",
        };
      } catch {
        return { pass: false, detail: "返回内容不是合法 JSON" };
      }
    },
  },
  {
    id: "reasoning",
    title: "算术推理",
    category: "推理",
    description: "通过多步计算检查模型的基础推理准确性。",
    prompt:
      "一个书架有 3 层，每层放 12 本书。借出 17 本后，又放回 4 本。现在书架上有多少本书？只输出最终数字。",
    validate(content) {
      const match = content.trim().match(/-?\d+/);
      const pass = Boolean(match && Number(match[0]) === 23);
      return {
        pass,
        detail: pass ? "计算结果正确：23" : "计算结果应为 23",
      };
    },
  },
  {
    id: "chinese",
    title: "中文表达",
    category: "语言",
    description: "检查中文理解与简洁表达能力。",
    prompt: "请用一句不超过 20 个汉字的话说明什么是缓存。只输出这句话。",
    validate(content) {
      const text = content.trim();
      const chineseCharacters = text.match(/[\u4e00-\u9fff]/g) || [];
      const pass =
        chineseCharacters.length >= 6 &&
        chineseCharacters.length <= 20 &&
        text.length <= 24;
      return {
        pass,
        detail: pass
          ? `中文表达有效，共 ${chineseCharacters.length} 个汉字`
          : "句子为空、过长或缺少足够的中文内容",
      };
    },
  },
  {
    id: "coding",
    title: "代码生成",
    category: "代码",
    description: "检查模型能否生成结构完整、逻辑正确的 JavaScript 函数。",
    prompt:
      "请只输出一个 JavaScript 函数定义，不要解释，不要使用 Markdown 代码块。函数名为 sumEven，接收数字数组 numbers，返回所有偶数的和。",
    validate(content) {
      const text = content.trim();
      const hasFunction = /(?:function\s+sumEven\s*\(|(?:const|let|var)\s+sumEven\s*=)/.test(
        text,
      );
      const hasEvenCheck = /%\s*2\s*===?\s*0|!\s*\(\s*\w+\s*%\s*2\s*\)/.test(text);
      const hasAccumulation = /(?:\+=\s*\w+|return\b[\s\S]*(?:\+|\+=))/.test(text);
      const pass = hasFunction && hasEvenCheck && hasAccumulation;
      return {
        pass,
        detail: pass
          ? "函数定义、偶数判断和累加逻辑均已出现"
          : "缺少函数定义、偶数判断或累加逻辑",
      };
    },
  },
];

export function normalizeEndpoint(value) {
  const raw = String(value || "").trim();
  if (!raw) throw new Error("请填写接口地址。");

  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("接口地址不是有效的 URL。");
  }
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error("接口地址只支持 http 或 https。");
  }

  let path = url.pathname.replace(/\/+$/, "");
  if (!path.endsWith("/chat/completions")) {
    path = path ? `${path}/chat/completions` : "/v1/chat/completions";
  }
  url.pathname = path;
  return url.toString();
}

export function buildChatRequest({ model, prompt, systemPrompt = "" }) {
  const selectedModel = String(model || "").trim();
  if (!selectedModel) throw new Error("请填写模型名称。");
  const userPrompt = String(prompt || "").trim();
  if (!userPrompt) throw new Error("测试提示词不能为空。");

  const messages = [];
  if (systemPrompt) {
    messages.push({ role: "system", content: systemPrompt });
  }
  messages.push({ role: "user", content: userPrompt });

  return {
    model: selectedModel,
    messages,
    temperature: 0,
    stream: false,
  };
}

export function extractChatResponse(payload) {
  const choice = payload?.choices?.[0];
  const message = choice?.message;
  let content = message?.content;
  let reasoning = message?.reasoning_content || message?.reasoning || "";

  if (Array.isArray(content)) {
    content = content
      .map((part) => {
        if (typeof part === "string") return part;
        return part?.text || part?.content || "";
      })
      .join("");
  }
  if (typeof content !== "string") content = "";

  if (!content && typeof payload?.output_text === "string") {
    content = payload.output_text;
  }
  if (!content && Array.isArray(payload?.output)) {
    content = payload.output
      .flatMap((item) => item?.content || [])
      .map((part) => part?.text || part?.content || "")
      .join("");
  }
  if (!reasoning && typeof payload?.reasoning_content === "string") {
    reasoning = payload.reasoning_content;
  }

  const usage = payload?.usage || {};
  return {
    content,
    reasoning: String(reasoning || ""),
    model: payload?.model || "",
    finishReason: choice?.finish_reason || "",
    usage: {
      promptTokens: Number(usage.prompt_tokens ?? usage.input_tokens ?? 0),
      completionTokens: Number(
        usage.completion_tokens ?? usage.output_tokens ?? 0,
      ),
      totalTokens: Number(usage.total_tokens ?? 0),
    },
  };
}

function readErrorMessage(bodyText, fallback) {
  try {
    const body = JSON.parse(bodyText);
    return (
      body?.error?.message ||
      body?.message ||
      body?.error ||
      fallback
    );
  } catch {
    return bodyText.trim().slice(0, 300) || fallback;
  }
}

export async function runModelCheck({
  endpoint,
  apiKey = "",
  model = DEFAULT_MODEL,
  testCase,
  fetchImpl = globalThis.fetch,
  signal,
  timeoutMs = DEFAULT_TIMEOUT_MS,
}) {
  if (typeof fetchImpl !== "function") {
    throw new Error("当前环境不支持 fetch。");
  }
  if (!testCase) throw new Error("缺少测试用例。");

  const url = normalizeEndpoint(endpoint);
  const startedAt = Date.now();
  const controller = new AbortController();
  let timedOut = false;
  const timeoutId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const handleAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener("abort", handleAbort, { once: true });
  }

  const headers = { "Content-Type": "application/json" };
  if (String(apiKey || "").trim()) {
    headers.Authorization = `Bearer ${String(apiKey).trim()}`;
  }

  try {
    const response = await fetchImpl(url, {
      method: "POST",
      headers,
      body: JSON.stringify(
        buildChatRequest({
          model,
          prompt: testCase.prompt,
          systemPrompt:
            "You are running a concise capability check. Follow the user's output format exactly.",
        }),
      ),
      signal: controller.signal,
    });
    const bodyText = await response.text();
    const latencyMs = Date.now() - startedAt;

    if (!response.ok) {
      return {
        testId: testCase.id,
        status: "error",
        pass: false,
        detail: `接口返回 HTTP ${response.status}`,
        error: readErrorMessage(bodyText, response.statusText || "请求失败"),
        content: "",
        reasoning: "",
        model: "",
        finishReason: "",
        usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
        httpStatus: response.status,
        latencyMs,
      };
    }

    let payload;
    try {
      payload = JSON.parse(bodyText);
    } catch {
      return {
        testId: testCase.id,
        status: "error",
        pass: false,
        detail: "接口返回的内容不是合法 JSON",
        error: bodyText.trim().slice(0, 300) || "响应为空",
        content: "",
        reasoning: "",
        model: "",
        finishReason: "",
        usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
        httpStatus: response.status,
        latencyMs,
      };
    }

    const extracted = extractChatResponse(payload);
    if (!extracted.content.trim()) {
      return {
        testId: testCase.id,
        status: "error",
        pass: false,
        detail: "接口响应中没有文本内容",
        error: payload?.error?.message || "模型返回了空内容",
        content: "",
        reasoning: extracted.reasoning,
        model: extracted.model,
        finishReason: extracted.finishReason,
        usage: extracted.usage,
        httpStatus: response.status,
        latencyMs,
      };
    }

    const validation = testCase.validate(extracted.content);
    return {
      testId: testCase.id,
      status: validation.pass ? "pass" : "fail",
      pass: validation.pass,
      detail: validation.detail,
      error: "",
      content: extracted.content,
      reasoning: extracted.reasoning,
      model: extracted.model,
      finishReason: extracted.finishReason,
      usage: extracted.usage,
      httpStatus: response.status,
      latencyMs,
    };
  } catch (error) {
    const latencyMs = Date.now() - startedAt;
    const aborted = error?.name === "AbortError" || controller.signal.aborted;
    return {
      testId: testCase.id,
      status: "error",
      pass: false,
      detail: timedOut ? "请求超时" : aborted ? "请求已取消" : "网络请求失败",
      error: timedOut
        ? `超过 ${timeoutMs} ms 未完成响应`
        : aborted
          ? "请求已取消"
          : error instanceof Error
            ? error.message
            : "未知网络错误",
      content: "",
      reasoning: "",
      model: "",
      finishReason: "",
      usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
      httpStatus: 0,
      latencyMs,
    };
  } finally {
    clearTimeout(timeoutId);
    if (signal) signal.removeEventListener("abort", handleAbort);
  }
}

export function summarizeResults(results = []) {
  const total = results.length;
  const passed = results.filter((item) => item.status === "pass").length;
  const failed = results.filter((item) => item.status === "fail").length;
  const errors = results.filter((item) => item.status === "error").length;
  const measured = results.filter((item) => Number(item.latencyMs) >= 0);
  const averageLatencyMs = measured.length
    ? Math.round(
        measured.reduce((sum, item) => sum + Number(item.latencyMs || 0), 0) /
          measured.length,
      )
    : 0;
  const totalTokens = results.reduce(
    (sum, item) => sum + Number(item.usage?.totalTokens || 0),
    0,
  );
  return {
    total,
    passed,
    failed,
    errors,
    passRate: total ? Math.round((passed / total) * 100) : 0,
    averageLatencyMs,
    totalTokens,
  };
}

export function buildModelCheckHistoryMetadata({ endpoint, model, results = [] }) {
  const summary = summarizeResults(results);
  return {
    title: `${model || DEFAULT_MODEL} · ${endpoint || "未配置接口"}`,
    summary: summary.total
      ? `${summary.passed}/${summary.total} 通过 · 平均 ${summary.averageLatencyMs} ms`
      : "尚未运行检测",
  };
}
