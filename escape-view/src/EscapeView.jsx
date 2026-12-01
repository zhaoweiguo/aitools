import {
  AlertTriangle,
  ArrowLeft,
  ArrowRightLeft,
  Check,
  ClipboardPaste,
  Copy,
  LockKeyhole,
  Quote,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useToolHistory } from "../../shared/history/use-tool-history.js";
import HistoryDrawer, { HistoryButton } from "../../shared/history/HistoryDrawer.jsx";
import {
  buildEscapeHistoryMetadata,
  countLines,
  SAMPLE_ESCAPE_SOURCE,
  transformJsonEscaping,
} from "./escape-utils.js";

const MODES = [
  { id: "escape", label: "转义" },
  { id: "unescape", label: "反转义" },
];

export default function EscapeView() {
  const [source, setSource] = useState("");
  const [mode, setMode] = useState("escape");
  const [includeQuotes, setIncludeQuotes] = useState(true);
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState("");

  const result = useMemo(
    () => transformJsonEscaping(source, { mode, includeQuotes }),
    [source, mode, includeQuotes],
  );
  const historySnapshot = useMemo(
    () => ({ source, mode, includeQuotes }),
    [source, mode, includeQuotes],
  );
  const history = useToolHistory({
    toolId: "escape-view",
    snapshot: historySnapshot,
    hasContent: Boolean(source.trim()),
    saveSignal: result,
    buildMetadata: () => buildEscapeHistoryMetadata(historySnapshot, result),
    onRestore: (payload = {}) => {
      setSource(payload.source || "");
      setMode(payload.mode === "unescape" ? "unescape" : "escape");
      setIncludeQuotes(payload.includeQuotes !== false);
      setNotice("");
    },
    onNew: () => {
      setSource("");
      setMode("escape");
      setIncludeQuotes(true);
      setNotice("");
    },
  });

  useEffect(() => {
    if (!copied) return undefined;
    const timer = window.setTimeout(() => setCopied(false), 1400);
    return () => window.clearTimeout(timer);
  }, [copied]);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(""), 4200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  async function copyOutput() {
    if (!result.output) return;
    try {
      if (!navigator.clipboard) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(result.output);
      setCopied(true);
    } catch {
      setNotice("浏览器未允许访问剪贴板。");
    }
  }

  async function pasteInput() {
    try {
      if (!navigator.clipboard) throw new Error("Clipboard unavailable");
      const text = await navigator.clipboard.readText();
      setSource(text);
      setNotice("已从剪贴板粘贴");
    } catch {
      setNotice("浏览器未允许读取剪贴板。");
    }
  }

  function loadSample() {
    setSource(SAMPLE_ESCAPE_SOURCE);
    setMode("escape");
    setIncludeQuotes(true);
    setNotice("已加载示例");
  }

  function useOutputAsInput() {
    if (!result.output) return;
    setSource(result.output);
    setMode((current) => (current === "escape" ? "unescape" : "escape"));
    setNotice("已将结果放回输入");
  }

  function clearAll() {
    history.startNew();
  }

  const status = result.empty
    ? { label: "等待输入", tone: "idle" }
    : result.ok
      ? {
          label: mode === "escape" ? "转义完成" : "还原完成",
          tone: "valid",
        }
      : { label: "输入有误", tone: "error" };
  const inputLines = countLines(source);
  const inputCharacters = source.length;
  const modeLabel = mode === "escape" ? "原始文本" : "转义字符串";
  const outputLabel = mode === "escape" ? "JSON 字符串" : "原始文本";

  return (
    <div className="escape-shell">
      <header className="escape-header">
        <div className="escape-header-left">
          <a className="escape-brand" href="/" aria-label="返回工具首页">
            <span className="escape-brand-mark"><Quote size={17} /></span>
            <span>
              <strong>Escape View</strong>
              <small>String encoder</small>
            </span>
          </a>
          <span className="escape-header-separator" />
          <a className="escape-back-link" href="/">
            <ArrowLeft size={14} />
            所有工具
          </a>
        </div>
        <div className="escape-header-actions">
          <span className="escape-local-badge"><LockKeyhole size={13} />本地处理</span>
          <HistoryButton
            count={history.records.length}
            saveState={history.saveState}
            onClick={() => history.setOpen(true)}
          />
          <button type="button" className="escape-primary-button" onClick={pasteInput}>
            <ClipboardPaste size={15} />
            粘贴文本
          </button>
        </div>
      </header>

      <main className="escape-main">
        <div className="escape-title-row">
          <div>
            <span className="escape-eyebrow">ESCAPE / UTILITY 05</span>
            <h1>JSON 字符串转义</h1>
            <p>在原始文本与 JSON 字符串字面量之间双向转换。</p>
          </div>
          <div className="escape-mode-controls">
            <div className="escape-mode-switch" role="group" aria-label="转换方向">
              {MODES.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  className={mode === item.id ? "active" : ""}
                  onClick={() => setMode(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
            {mode === "escape" && (
              <div className="escape-quote-switch" role="group" aria-label="外层引号">
                <button
                  type="button"
                  className={includeQuotes ? "active" : ""}
                  onClick={() => setIncludeQuotes(true)}
                >
                  含引号
                </button>
                <button
                  type="button"
                  className={!includeQuotes ? "active" : ""}
                  onClick={() => setIncludeQuotes(false)}
                >
                  仅内容
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="escape-toolbar">
          <div className="escape-flow-label">
            <span>{modeLabel}</span>
            <ArrowRightLeft size={14} />
            <strong>{outputLabel}</strong>
          </div>
          <div className="escape-toolbar-actions">
            <button type="button" onClick={loadSample} title="加载示例">
              <Sparkles size={14} />
              示例
            </button>
            <button type="button" onClick={pasteInput} title="从剪贴板粘贴">
              <ClipboardPaste size={14} />
              粘贴
            </button>
            <button
              type="button"
              onClick={useOutputAsInput}
              disabled={!result.output}
              title="将输出放回输入并切换方向"
            >
              <ArrowRightLeft size={14} />
              反向继续
            </button>
            <button
              type="button"
              onClick={copyOutput}
              disabled={!result.output}
              title="复制转换结果"
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
              {copied ? "已复制" : "复制"}
            </button>
            <button type="button" onClick={clearAll} disabled={!source} title="清空内容">
              <Trash2 size={14} />
              清空
            </button>
          </div>
        </div>

        <div className="escape-workspace">
          <section className="escape-pane escape-input-pane">
            <div className="escape-pane-heading">
              <div>
                <span className="escape-pane-label">INPUT</span>
                <strong>{modeLabel}</strong>
              </div>
              <span className="escape-pane-counter">{inputLines ? `${inputLines} 行` : "空"}</span>
            </div>
            <textarea
              value={source}
              onChange={(event) => setSource(event.target.value)}
              spellCheck="false"
              aria-label="待转换文本"
              placeholder={'{"ok":true\n,"input_emitted":false}'}
            />
            <div className="escape-pane-footer">
              <span>{inputCharacters.toLocaleString("zh-CN")} 字符</span>
              <span>支持多行文本与 JSON 转义序列</span>
            </div>
          </section>

          <section className="escape-pane escape-output-pane">
            <div className="escape-pane-heading">
              <div>
                <span className="escape-pane-label">OUTPUT</span>
                <strong>{outputLabel}</strong>
              </div>
              <span className={`escape-status ${status.tone}`}>
                <i />
                {status.label}
              </span>
            </div>
            <div className="escape-output-scroll">
              {result.error ? (
                <div className="escape-error" role="alert">
                  <AlertTriangle size={19} />
                  <div>
                    <strong>无法处理这段输入</strong>
                    <p>{result.error}</p>
                  </div>
                </div>
              ) : result.output ? (
                <pre className="escape-output"><code>{result.output}</code></pre>
              ) : (
                <div className="escape-empty">
                  <Quote size={25} />
                  <strong>转换结果会显示在这里</strong>
                  <p>输入文本或加载示例开始转换。</p>
                </div>
              )}
            </div>
            <div className="escape-pane-footer">
              <span>{result.outputCharacters.toLocaleString("zh-CN")} 字符</span>
              <span>{result.outputLines ? `${result.outputLines} 行` : "尚无结果"}</span>
            </div>
          </section>
        </div>

        <div className="escape-info-strip">
          <div>
            <Quote size={15} />
            <span>转义会处理引号、反斜杠、换行、制表符和控制字符。</span>
          </div>
          <div>
            <Sparkles size={15} />
            <span>反转义接受带外层引号或仅包含转义内容的字符串。</span>
          </div>
        </div>
      </main>

      {notice && (
        <div className="escape-toast" role="status">
          <Check size={15} />
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice("")} title="关闭">
            <X size={14} />
          </button>
        </div>
      )}

      <HistoryDrawer
        open={history.open}
        onClose={() => history.setOpen(false)}
        toolName="Escape View"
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
