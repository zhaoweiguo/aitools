import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleDashed,
  Clock3,
  Coins,
  Cpu,
  Eye,
  EyeOff,
  Gauge,
  Globe2,
  KeyRound,
  LoaderCircle,
  Play,
  RotateCcw,
  ShieldCheck,
  Square,
  Trash2,
  XCircle,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { useToolHistory } from "../../shared/history/use-tool-history.js";
import HistoryDrawer, { HistoryButton } from "../../shared/history/HistoryDrawer.jsx";
import {
  buildModelCheckHistoryMetadata,
  DEFAULT_BASE_URL,
  DEFAULT_MODEL,
  DEFAULT_TIMEOUT_MS,
  MODEL_TESTS,
  normalizeEndpoint,
  runModelCheck,
  summarizeResults,
} from "./model-utils.js";

const STATUS_LABELS = {
  pending: "等待中",
  running: "检测中",
  pass: "通过",
  fail: "未通过",
  error: "请求失败",
};

function StatusIcon({ status, size = 16 }) {
  if (status === "pass") return <CheckCircle2 size={size} />;
  if (status === "fail") return <XCircle size={size} />;
  if (status === "error") return <AlertTriangle size={size} />;
  if (status === "running") {
    return <LoaderCircle className="mc-spin" size={size} />;
  }
  return <CircleDashed size={size} />;
}

function getVerdict(summary, running) {
  if (running) return { label: "检测中", tone: "running" };
  if (!summary.total) return { label: "未检测", tone: "idle" };
  if (summary.passed === summary.total) return { label: "模型可用", tone: "pass" };
  if (summary.passed >= Math.ceil(summary.total / 2)) {
    return { label: "部分能力可用", tone: "warn" };
  }
  if (summary.errors === summary.total) return { label: "无法连接", tone: "error" };
  return { label: "可用性较低", tone: "error" };
}

export default function ModelCheck() {
  const [endpoint, setEndpoint] = useState(DEFAULT_BASE_URL);
  const [model, setModel] = useState(DEFAULT_MODEL);
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [results, setResults] = useState([]);
  const [running, setRunning] = useState(false);
  const [runningTestId, setRunningTestId] = useState("");
  const [formError, setFormError] = useState("");
  const controllerRef = useRef(null);

  const resultsById = useMemo(
    () => new Map(results.map((result) => [result.testId, result])),
    [results],
  );
  const summary = useMemo(() => summarizeResults(results), [results]);
  const verdict = getVerdict(summary, running);
  const historySnapshot = useMemo(
    () => ({ endpoint, model, results }),
    [endpoint, model, results],
  );
  const history = useToolHistory({
    toolId: "model-check",
    snapshot: historySnapshot,
    hasContent: results.length > 0,
    buildMetadata: () => buildModelCheckHistoryMetadata(historySnapshot),
    onRestore: (payload = {}) => {
      setEndpoint(payload.endpoint || DEFAULT_BASE_URL);
      setModel(payload.model || DEFAULT_MODEL);
      setResults(Array.isArray(payload.results) ? payload.results : []);
      setFormError("");
    },
    onNew: () => {
      setResults([]);
      setFormError("");
      setRunning(false);
      setRunningTestId("");
      controllerRef.current?.abort();
      controllerRef.current = null;
    },
  });

  function validateConfig() {
    normalizeEndpoint(endpoint);
    if (!model.trim()) throw new Error("请填写模型名称。");
  }

  async function executeTests(tests) {
    try {
      validateConfig();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "配置有误。");
      return;
    }

    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setFormError("");
    setRunning(true);
    setResults((current) => {
      const testIds = new Set(tests.map((testCase) => testCase.id));
      return MODEL_TESTS.flatMap((testCase) => {
        if (testIds.has(testCase.id)) return [];
        const item = current.find((result) => result.testId === testCase.id);
        return item ? [item] : [];
      });
    });

    try {
      for (const testCase of tests) {
        if (controller.signal.aborted) break;
        setRunningTestId(testCase.id);
        setResults((current) => [
          ...current.filter((item) => item.testId !== testCase.id),
          {
            testId: testCase.id,
            status: "running",
            pass: false,
            detail: "正在请求模型…",
            error: "",
            content: "",
            reasoning: "",
            model: "",
            finishReason: "",
            usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
            httpStatus: 0,
            latencyMs: 0,
          },
        ]);

        let result;
        try {
          result = await runModelCheck({
            endpoint,
            apiKey,
            model,
            testCase,
            signal: controller.signal,
            timeoutMs: DEFAULT_TIMEOUT_MS,
          });
        } catch (error) {
          result = {
            testId: testCase.id,
            status: "error",
            pass: false,
            detail: "无法发起请求",
            error: error instanceof Error ? error.message : "未知错误",
            content: "",
            reasoning: "",
            model: "",
            finishReason: "",
            usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
            httpStatus: 0,
            latencyMs: 0,
          };
        }

        if (controller.signal.aborted) break;
        setResults((current) => {
          const next = current.filter((item) => item.testId !== testCase.id);
          return MODEL_TESTS.flatMap((entry) => {
            if (entry.id === testCase.id) return [result];
            const existing = next.find((item) => item.testId === entry.id);
            return existing ? [existing] : [];
          });
        });
      }
    } finally {
      if (controllerRef.current === controller) {
        controllerRef.current = null;
        setRunning(false);
        setRunningTestId("");
      }
    }
  }

  function runAll() {
    executeTests(MODEL_TESTS);
  }

  function retryTest(testCase) {
    executeTests([testCase]);
  }

  function stopRun() {
    controllerRef.current?.abort();
    controllerRef.current = null;
    setRunning(false);
    setRunningTestId("");
  }

  function clearResults() {
    stopRun();
    setResults([]);
    setFormError("");
  }

  const orderedResults = MODEL_TESTS.map((testCase) => ({
    testCase,
    result: resultsById.get(testCase.id),
  }));

  return (
    <div className="mc-shell">
      <header className="mc-header">
        <div className="mc-header-left">
          <a className="mc-brand" href="/" aria-label="返回工具首页">
            <span className="mc-brand-mark"><Gauge size={17} /></span>
            <span>
              <strong>Model Check</strong>
              <small>Capability probe</small>
            </span>
          </a>
          <span className="mc-header-separator" />
          <a className="mc-back-link" href="/">
            <ArrowLeft size={14} />
            所有工具
          </a>
        </div>
        <div className="mc-header-actions">
          <span className="mc-local-badge"><ShieldCheck size={13} />密钥不落盘</span>
          <HistoryButton
            count={history.records.length}
            saveState={history.saveState}
            onClick={() => history.setOpen(true)}
          />
          <button
            type="button"
            className="mc-primary-button"
            onClick={runAll}
            disabled={running}
          >
            {running ? <LoaderCircle className="mc-spin" size={15} /> : <Play size={15} />}
            {running ? "检测中" : "开始检测"}
          </button>
        </div>
      </header>

      <main className="mc-main">
        <div className="mc-title-row">
          <div>
            <span className="mc-eyebrow">MODEL CHECK / UTILITY 06</span>
            <h1>模型能力验证</h1>
            <p>通过六项标准化探测，检查模型的连接可用性、指令遵循与基础能力。</p>
          </div>
          <div className={`mc-verdict ${verdict.tone}`}>
            <span className="mc-verdict-icon"><StatusIcon status={running ? "running" : summary.errors === summary.total && summary.total ? "error" : summary.passed === summary.total && summary.total ? "pass" : "pending"} size={18} /></span>
            <span>
              <small>当前结论</small>
              <strong>{verdict.label}</strong>
            </span>
          </div>
        </div>

        <section className="mc-config-panel" aria-label="模型接口配置">
          <div className="mc-config-heading">
            <div>
              <span className="mc-section-kicker">CONNECTION</span>
              <h2>模型接口</h2>
            </div>
            <span className="mc-config-note">
              <ShieldCheck size={14} />
              API Key 仅保留在当前页面内存，不写入历史记录
            </span>
          </div>

          <div className="mc-config-grid">
            <label className="mc-field mc-field-wide">
              <span><Globe2 size={14} />接口地址</span>
              <input
                type="url"
                value={endpoint}
                onChange={(event) => setEndpoint(event.target.value)}
                placeholder="https://api.openai.com/v1"
                spellCheck="false"
                disabled={running}
              />
            </label>
            <label className="mc-field">
              <span><Cpu size={14} />模型名称</span>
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
              <span><KeyRound size={14} />API Key（可选）</span>
              <span className="mc-key-input">
                <input
                  type={showKey ? "text" : "password"}
                  value={apiKey}
                  onChange={(event) => setApiKey(event.target.value)}
                  placeholder="sk-..."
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

          <div className="mc-config-footer">
            <p>
              自动补全 <code>/chat/completions</code>，请求直接从浏览器发往所填地址。
              若接口未开启跨域访问，请改用允许 CORS 的同源代理地址。
            </p>
            <div className="mc-config-actions">
              {running ? (
                <button type="button" className="mc-stop-button" onClick={stopRun}>
                  <Square size={14} />
                  停止检测
                </button>
              ) : (
                <button type="button" className="mc-run-button" onClick={runAll}>
                  <Play size={15} />
                  运行全部 6 项
                </button>
              )}
              <button
                type="button"
                className="mc-secondary-button"
                onClick={clearResults}
                disabled={running || !results.length}
              >
                <Trash2 size={14} />
                清空结果
              </button>
            </div>
          </div>

          {formError && (
            <div className="mc-form-error" role="alert">
              <AlertTriangle size={15} />
              <span>{formError}</span>
            </div>
          )}
        </section>

        <section className="mc-summary" aria-label="检测结果摘要">
          <div className="mc-summary-score">
            <span className="mc-score-value">
              {summary.total ? `${summary.passRate}%` : "—"}
            </span>
            <span>
              <small>PASS RATE</small>
              <strong>{summary.total ? `${summary.passed}/${summary.total} 项通过` : "等待运行检测"}</strong>
            </span>
          </div>
          <div className="mc-summary-metrics">
            <div>
              <CheckCircle2 size={15} />
              <span><small>通过</small><strong>{summary.passed}</strong></span>
            </div>
            <div>
              <XCircle size={15} />
              <span><small>未通过</small><strong>{summary.failed}</strong></span>
            </div>
            <div>
              <AlertTriangle size={15} />
              <span><small>请求失败</small><strong>{summary.errors}</strong></span>
            </div>
            <div>
              <Clock3 size={15} />
              <span><small>平均延迟</small><strong>{summary.total ? `${summary.averageLatencyMs} ms` : "—"}</strong></span>
            </div>
            <div>
              <Coins size={15} />
              <span><small>总 Token</small><strong>{summary.total ? summary.totalTokens.toLocaleString("zh-CN") : "—"}</strong></span>
            </div>
          </div>
          <div className="mc-progress" aria-hidden="true">
            <i style={{ width: `${summary.total ? summary.passRate : 0}%` }} />
          </div>
        </section>

        <section className="mc-tests" aria-label="能力检测项">
          <div className="mc-tests-heading">
            <div>
              <span className="mc-section-kicker">CAPABILITY SUITE</span>
              <h2>检测项目</h2>
            </div>
            <span>共 {MODEL_TESTS.length} 项 · 单次超时 {DEFAULT_TIMEOUT_MS / 1000} 秒</span>
          </div>

          <div className="mc-test-list">
            {orderedResults.map(({ testCase, result }, index) => {
              const status = result?.status || "pending";
              const isRunning = runningTestId === testCase.id;
              return (
                <article className={`mc-test-card ${status}`} key={testCase.id}>
                  <div className="mc-test-index">{String(index + 1).padStart(2, "0")}</div>
                  <div className="mc-test-main">
                    <div className="mc-test-topline">
                      <div>
                        <span className="mc-test-category">{testCase.category}</span>
                        <h3>{testCase.title}</h3>
                      </div>
                      <span className={`mc-status-badge ${status}`}>
                        <StatusIcon status={status} size={14} />
                        {isRunning ? STATUS_LABELS.running : STATUS_LABELS[status]}
                      </span>
                    </div>
                    <p className="mc-test-description">{testCase.description}</p>
                    <div className="mc-test-prompt">
                      <span>PROMPT</span>
                      <code>{testCase.prompt}</code>
                    </div>

                    {result && status !== "running" && (
                      <div className="mc-test-result">
                        <div className="mc-result-detail">
                          <StatusIcon status={status} size={15} />
                          <span>{result.detail}</span>
                        </div>
                        <div className="mc-result-metrics">
                          <span><Clock3 size={12} />{result.latencyMs} ms</span>
                          <span><Coins size={12} />{result.usage?.totalTokens || 0} tokens</span>
                          {result.httpStatus > 0 && <span>HTTP {result.httpStatus}</span>}
                        </div>
                        {result.error && <p className="mc-result-error">{result.error}</p>}
                        {(result.content || result.reasoning) && (
                          <details className="mc-response-details">
                            <summary>
                              <ChevronDown size={14} />
                              查看模型响应
                            </summary>
                            {result.content && (
                              <div>
                                <span>OUTPUT</span>
                                <pre>{result.content}</pre>
                              </div>
                            )}
                            {result.reasoning && (
                              <div>
                                <span>REASONING</span>
                                <pre>{result.reasoning}</pre>
                              </div>
                            )}
                          </details>
                        )}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    className="mc-retry-button"
                    onClick={() => retryTest(testCase)}
                    disabled={running}
                    title={`重新检测${testCase.title}`}
                  >
                    <RotateCcw size={14} />
                    重测
                  </button>
                </article>
              );
            })}
          </div>
        </section>

        <div className="mc-info-strip">
          <div>
            <ShieldCheck size={15} />
            <span>所有探测都在浏览器内发起，历史记录仅保存接口地址、模型名称和检测结果。</span>
          </div>
          <div>
            <Check size={15} />
            <span>结果用于快速验证，不代表完整基准测试。</span>
          </div>
        </div>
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
