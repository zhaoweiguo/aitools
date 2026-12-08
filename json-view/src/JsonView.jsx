import {
  AlertTriangle,
  ArrowLeft,
  Braces,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileJson2,
  LockKeyhole,
  Minimize2,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useToolHistory } from "../../shared/history/use-tool-history.js";
import HistoryDrawer, { HistoryButton } from "../../shared/history/HistoryDrawer.jsx";
import {
  buildJsonHistoryMetadata,
  countLines,
  detectJsonInputMode,
  findJsonFoldRanges,
  formatJson,
  formatJsonl,
  jsonTypeLabel,
} from "./json-utils.js";

const MODE_OPTIONS = [
  { value: "auto", label: "自动" },
  { value: "json", label: "JSON" },
  { value: "jsonl", label: "JSONL" },
];

const INDENT_OPTIONS = [
  { value: "2", label: "2 空格" },
  { value: "4", label: "4 空格" },
  { value: "minify", label: "压缩" },
];

function HighlightedLine({ line }) {
  const pattern = /("(?:\\u[\da-fA-F]{4}|\\[^u]|[^\\"])*")(?=\s*:)|("(?:\\u[\da-fA-F]{4}|\\[^u]|[^\\"])*")|\b(true|false|null)\b|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g;
  const nodes = [];
  let cursor = 0;
  let match;
  while ((match = pattern.exec(line)) !== null) {
    if (match.index > cursor) nodes.push(line.slice(cursor, match.index));
    const className = match[1]
      ? "json-key"
      : match[2]
        ? "json-string"
        : match[3]
          ? "json-literal"
          : "json-number";
    nodes.push(
      <span className={className} key={`${match.index}-${match[0]}`}>
        {match[0]}
      </span>,
    );
    cursor = pattern.lastIndex;
  }
  if (cursor < line.length) nodes.push(line.slice(cursor));
  return nodes;
}

function JsonOutput({
  result,
  isPending,
  onApplyRepair,
  foldRanges,
  collapsedLines,
  onToggleFold,
}) {
  const lines = useMemo(
    () => (result.formatted ? result.formatted.split("\n") : []),
    [result.formatted],
  );
  const visibleRows = useMemo(() => {
    if (!result.formatted || lines.length > 5000) return [];
    const rows = [];
    let hiddenUntil = -1;

    lines.forEach((line, index) => {
      if (index <= hiddenUntil) return;
      const fold = foldRanges.get(index);
      const collapsed = Boolean(fold && collapsedLines.has(index));
      let displayLine = line;

      if (collapsed) {
        hiddenUntil = fold.endLine;
        const openIndex = line.lastIndexOf(fold.openChar);
        const prefix = openIndex >= 0 ? line.slice(0, openIndex) : line;
        displayLine = `${prefix}${fold.openChar}…${fold.closeChar}${fold.suffix}`;
      }

      rows.push({ line: displayLine, index, fold, collapsed });
    });

    return rows;
  }, [collapsedLines, foldRanges, lines, result.formatted]);

  if (!result.formatted) {
    return (
      <div className="json-error-state" role="alert">
        <span className="json-error-icon"><AlertTriangle size={20} /></span>
        <div>
          <strong>JSON 语法错误</strong>
          <p>{result.error?.message || "无法解析这份 JSON。"}</p>
          {result.error?.line && (
            <code>第 {result.error.line} 行，第 {result.error.column} 列</code>
          )}
          {result.error?.repairMessage && (
            <p>自动修复也未成功：{result.error.repairMessage}</p>
          )}
        </div>
      </div>
    );
  }

  if (result.empty) {
    return (
      <div className="json-empty-state">
        <span className="empty-json-icon"><Braces size={26} /></span>
        <strong>格式化结果会显示在这里</strong>
        <p>从文件开始，或直接在左侧输入 JSON。</p>
      </div>
    );
  }

  return (
    <>
      {result.error && (
        <div className="repair-warning" role="alert">
          <span className="repair-warning-icon"><AlertTriangle size={17} /></span>
          <div>
            <strong>
              {result.previewOnly
                ? "JSON 语法不完整，当前为结构预览"
                : "原 JSON 有语法问题，已生成修复预览"}
            </strong>
            <p>{result.error.message}</p>
            {result.error.line && (
              <code>原内容第 {result.error.line} 行，第 {result.error.column} 列</code>
            )}
            <span>
              {result.previewOnly
                ? "自动修复无法完成，下方仅按括号结构排版，内容未经校验。"
                : "下方结果经过自动修复，可能与原始内容不同。"}
            </span>
          </div>
          {result.repaired && (
            <button type="button" onClick={onApplyRepair}>采用修复结果</button>
          )}
        </div>
      )}
      <div className={`formatted-code ${isPending ? "pending" : ""}`}>
        {lines.length <= 5000 ? (
          visibleRows.map(({ line, index, fold, collapsed }) => (
            <div className={`formatted-line ${fold ? "is-foldable" : ""}`} key={index}>
              <span className="formatted-line-number">{index + 1}</span>
              <span className="fold-gutter">
                {fold && (
                  <button
                    type="button"
                    className="fold-toggle"
                    onClick={() => onToggleFold(index)}
                    aria-expanded={!collapsed}
                    title={collapsed ? `展开第 ${index + 1} 行内容` : `折叠第 ${index + 1} 行内容`}
                  >
                    {collapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                  </button>
                )}
              </span>
              <code>
                <HighlightedLine line={line} />
              </code>
            </div>
          ))
        ) : (
          <pre>{result.formatted}</pre>
        )}
      </div>
    </>
  );
}

function JsonlOutput({ result, isPending }) {
  const records = result.mode === "jsonl" && Array.isArray(result.records)
    ? result.records
    : [];
  if (!records.length) {
    return (
      <div className="json-empty-state">
        <span className="empty-json-icon"><Braces size={26} /></span>
        <strong>{isPending ? "正在逐行解析…" : "JSONL 逐行结果会显示在这里"}</strong>
        <p>每行一个 JSON 文档，空行会被忽略。</p>
      </div>
    );
  }

  const visibleRecords = records.slice(0, 3000);
  return (
    <div className={`jsonl-output ${isPending ? "pending" : ""}`}>
      {result.errorCount > 0 && (
        <div className="jsonl-summary-warning" role="alert">
          <AlertTriangle size={15} />
          <span>{result.errorCount} 行无法解析，错误行会保留在输出中。</span>
        </div>
      )}
      {visibleRecords.map((record) => (
        <article
          className={`jsonl-record ${record.error ? "has-error" : ""} ${record.repaired ? "is-repaired" : ""}`}
          key={record.lineNumber}
        >
          <div className="jsonl-record-meta">
            <span>LINE {record.lineNumber}</span>
            {record.error ? (
              <span className="jsonl-record-status error">解析失败</span>
            ) : record.repaired ? (
              <span className="jsonl-record-status repaired">已修复</span>
            ) : (
              <span className="jsonl-record-status valid">有效</span>
            )}
          </div>
          <code className="jsonl-record-code">
            <HighlightedLine line={record.formatted} />
          </code>
          {record.error && (
            <div className="jsonl-record-error">
              <strong>{record.error.message}</strong>
              {record.error.line && (
                <span>行内第 {record.error.line} 行，第 {record.error.column} 列</span>
              )}
              {record.error.repairMessage && <small>{record.error.repairMessage}</small>}
            </div>
          )}
        </article>
      ))}
      {result.records.length > visibleRecords.length && (
        <div className="jsonl-limit-note">
          已显示前 {visibleRecords.length} 条，仍有 {result.records.length - visibleRecords.length} 条未渲染。
        </div>
      )}
    </div>
  );
}

function DropOverlay() {
  return (
    <div className="json-drop-overlay">
      <div>
        <FileJson2 size={30} />
        <strong>放开以读取 JSON 或 JSONL</strong>
        <span>文件仅在当前浏览器处理</span>
      </div>
    </div>
  );
}

export default function JsonView() {
  const [source, setSource] = useState("");
  const [fileName, setFileName] = useState("");
  const [mode, setMode] = useState("auto");
  const [indentMode, setIndentMode] = useState("2");
  const [result, setResult] = useState(() => formatJson(""));
  const [isFormatting, setIsFormatting] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [copied, setCopied] = useState(false);
  const [collapsedLines, setCollapsedLines] = useState(() => new Set());
  const [notice, setNotice] = useState("");
  const inputRef = useRef(null);
  const dragDepth = useRef(0);
  const foldRanges = useMemo(
    () =>
      result.formatted.split("\n").length <= 5000
        ? findJsonFoldRanges(result.formatted)
        : new Map(),
    [result.formatted],
  );
  const effectiveMode = useMemo(
    () => (mode === "auto" ? detectJsonInputMode(source, fileName) : mode),
    [fileName, mode, source],
  );
  const historySnapshot = useMemo(
    () => ({ source, fileName, mode, indentMode }),
    [source, fileName, mode, indentMode],
  );
  const history = useToolHistory({
    toolId: "json-view",
    snapshot: historySnapshot,
    hasContent: Boolean(source.trim()),
    saveSignal: result,
    buildMetadata: () => buildJsonHistoryMetadata(historySnapshot, result),
    onRestore: (payload = {}) => {
      setSource(payload.source || "");
      setFileName(payload.fileName || "");
      setMode(payload.mode || "auto");
      setIndentMode(payload.indentMode || "2");
      setCollapsedLines(new Set());
      setNotice("");
    },
    onNew: () => {
      setSource("");
      setFileName("");
      setMode("auto");
      setIndentMode("2");
      setCollapsedLines(new Set());
      setNotice("");
    },
  });

  useEffect(() => {
    if (!source.trim()) {
      setResult(effectiveMode === "jsonl" ? formatJsonl("") : formatJson(""));
      setIsFormatting(false);
      return undefined;
    }
    setIsFormatting(true);
    const timer = window.setTimeout(() => {
      setResult(
        effectiveMode === "jsonl"
          ? formatJsonl(source)
          : formatJson(source, {
              indent: indentMode === "minify" ? 2 : Number(indentMode),
              minify: indentMode === "minify",
            }),
      );
      setIsFormatting(false);
    }, 140);
    return () => window.clearTimeout(timer);
  }, [effectiveMode, source, indentMode]);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(""), 4500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!copied) return undefined;
    const timer = window.setTimeout(() => setCopied(false), 1400);
    return () => window.clearTimeout(timer);
  }, [copied]);

  useEffect(() => {
    setCollapsedLines(new Set());
  }, [result.formatted]);

  useEffect(() => {
    const enter = (event) => {
      if (!event.dataTransfer?.types?.includes("Files")) return;
      event.preventDefault();
      dragDepth.current += 1;
      setDragActive(true);
    };
    const over = (event) => {
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    };
    const leave = (event) => {
      event.preventDefault();
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0) setDragActive(false);
    };
    const drop = (event) => {
      event.preventDefault();
      dragDepth.current = 0;
      setDragActive(false);
      const file = event.dataTransfer?.files?.[0];
      if (file) loadFile(file);
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
  }, []);

  async function loadFile(file) {
    if (file.size > 50 * 1024 * 1024) {
      setNotice("文件超过 50 MB，请使用更小的 JSON 或 JSONL 文件。");
      return;
    }
    try {
      const text = await file.text();
      setSource(text);
      setFileName(file.name);
      setNotice(`已读取 ${file.name}`);
    } catch {
      setNotice("无法读取这个文件。");
    } finally {
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  function chooseFile() {
    inputRef.current?.click();
  }

  async function copyFormatted() {
    if (!result.formatted) return;
    try {
      if (!navigator.clipboard) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(result.formatted);
      setCopied(true);
    } catch {
      setNotice("浏览器未允许访问剪贴板。");
    }
  }

  function downloadFormatted() {
    if (!result.formatted) return;
    const isJsonl = result.mode === "jsonl";
    const base = fileName
      ? fileName.replace(/\.(json|jsonl|ndjson)$/i, "")
      : "formatted";
    const blob = new Blob([result.formatted], {
      type: isJsonl ? "application/x-ndjson;charset=utf-8" : "application/json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = result.previewOnly
      ? `${base}.preview.txt`
      : isJsonl
        ? `${base}.formatted.jsonl`
        : `${base}.formatted.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  function clearAll() {
    history.startNew();
  }

  function applyRepairResult() {
    if (!result.formatted) return;
    setSource(result.formatted);
    setFileName("");
    setNotice("已采用修复后的 JSON");
  }

  function toggleFold(lineIndex) {
    setCollapsedLines((current) => {
      const next = new Set(current);
      if (next.has(lineIndex)) next.delete(lineIndex);
      else next.add(lineIndex);
      return next;
    });
  }

  function toggleAllFolds() {
    setCollapsedLines((current) =>
      current.size ? new Set() : new Set(foldRanges.keys()),
    );
  }

  const inputLines = countLines(source);
  const inputBytes = new TextEncoder().encode(source).length;
  const status = result.mode === "jsonl"
    ? isFormatting
      ? { label: "逐行检查中", tone: "pending" }
      : result.empty
        ? { label: "等待输入", tone: "idle" }
        : result.errorCount
          ? { label: `${result.errorCount} 行错误`, tone: "error" }
          : result.repairedCount
            ? { label: `${result.repairedCount} 行已修复`, tone: "warning" }
            : { label: "JSONL 有效", tone: "valid" }
    : result.error
      ? result.formatted
        ? result.repaired
          ? { label: "已修复预览", tone: "warning" }
          : { label: "结构预览", tone: "warning" }
        : { label: "需要修正", tone: "error" }
      : isFormatting
        ? { label: "格式化中", tone: "pending" }
        : result.empty
          ? { label: "等待输入", tone: "idle" }
          : { label: "JSON 有效", tone: "valid" };

  return (
    <div className="json-shell">
      <input
        ref={inputRef}
        className="visually-hidden"
        type="file"
        accept=".json,.jsonl,.ndjson,application/json,application/x-ndjson,text/json,text/plain"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) loadFile(file);
        }}
      />

      <header className="json-header">
        <div className="json-header-left">
          <a className="json-brand" href="/" aria-label="返回工具首页">
            <span className="json-brand-mark"><Braces size={17} /></span>
            <span>
              <strong>JSON View</strong>
              <small>Formatter & inspector</small>
            </span>
          </a>
          <span className="header-separator" />
          <a className="back-link" href="/">
            <ArrowLeft size={14} />
            所有工具
          </a>
        </div>
        <div className="json-header-actions">
          <span className="local-badge"><LockKeyhole size={13} />本地处理</span>
          <HistoryButton
            count={history.records.length}
            saveState={history.saveState}
            onClick={() => history.setOpen(true)}
          />
          <button type="button" className="json-primary-button" onClick={chooseFile}>
            <Upload size={15} />
            打开文件
          </button>
        </div>
      </header>

      <main className="json-main">
        <div className="json-title-row">
          <div>
            <span className="json-eyebrow">JSON / JSONL · UTILITY 03</span>
            <h1>{effectiveMode === "jsonl" ? "格式化 JSONL" : "格式化 JSON"}</h1>
            <p>
              {effectiveMode === "jsonl"
                ? "每行独立校验，空行会被忽略，错误不会影响其他记录。"
                : "输入后自动校验和排版，文件不会离开浏览器。"}
            </p>
          </div>
          <div className="json-title-controls">
            <div className="format-switch mode-switch" role="group" aria-label="输入格式">
              {MODE_OPTIONS.map((option) => (
                <button
                  type="button"
                  key={option.value}
                  className={mode === option.value ? "active" : ""}
                  onClick={() => setMode(option.value)}
                >
                  {option.label}
                </button>
              ))}
            </div>
            {effectiveMode === "jsonl" ? (
              <span className="jsonl-mode-note">每行一个 JSON</span>
            ) : (
              <div className="format-switch" role="group" aria-label="格式化方式">
                {INDENT_OPTIONS.map((option) => (
                  <button
                    type="button"
                    key={option.value}
                    className={indentMode === option.value ? "active" : ""}
                    onClick={() => setIndentMode(option.value)}
                  >
                    {option.value === "minify" && <Minimize2 size={12} />}
                    {option.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="json-toolbar">
          <div className="source-file">
            <FileJson2 size={15} />
            <span>{fileName || "未选择文件"}</span>
            {source && <small>{inputBytes.toLocaleString("zh-CN")} bytes</small>}
          </div>
          <div className="json-toolbar-actions">
            <button type="button" onClick={chooseFile} title="打开 JSON 或 JSONL 文件">
              <Upload size={14} />
              打开
            </button>
            <button
              type="button"
              onClick={copyFormatted}
              disabled={!result.formatted}
              title="复制格式化结果"
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
              {copied ? "已复制" : "复制"}
            </button>
            <button
              type="button"
              onClick={downloadFormatted}
              disabled={!result.formatted}
              title="下载格式化结果"
            >
              <Download size={14} />
              下载
            </button>
            <button
              type="button"
              onClick={clearAll}
              disabled={!source}
              title="清空内容"
            >
              <Trash2 size={14} />
              清空
            </button>
          </div>
        </div>

        <div className="json-workspace">
          <section className="json-pane source-pane">
            <div className="pane-heading">
              <div>
                <span className="pane-label">INPUT</span>
                <strong>{effectiveMode === "jsonl" ? "源 JSONL" : "源 JSON"}</strong>
              </div>
              <span className="pane-counter">{inputLines ? `${inputLines} 行` : "空"}</span>
            </div>
            <textarea
              value={source}
              onChange={(event) => {
                setSource(event.target.value);
                if (fileName) setFileName("");
              }}
              spellCheck="false"
              aria-label={effectiveMode === "jsonl" ? "JSONL 输入" : "JSON 输入"}
              placeholder={effectiveMode === "jsonl"
                ? '{"type":"event","message":"first record"}\n{"type":"event","message":"second record"}'
                : '{\n  "project": "aitool",\n  "tools": ["atif-view", "json-view"],\n  "local": true\n}'}
            />
            <div className="pane-footer">
              <span>{inputBytes ? `${inputBytes.toLocaleString("zh-CN")} bytes` : "支持拖入 .json、.jsonl 和 .ndjson 文件"}</span>
              <span>{effectiveMode === "jsonl" ? "逐行格式化" : "自动格式化"}</span>
            </div>
          </section>

          <section className="json-pane output-pane" id="json-output-pane">
            <div className="pane-heading">
              <div>
                <span className="pane-label">OUTPUT</span>
                <strong>{effectiveMode === "jsonl" ? "逐行结果" : "格式化结果"}</strong>
              </div>
              <div className="output-heading-actions">
                <span className={`validation-badge ${status.tone}`}>
                  <i />
                  {status.label}
                </span>
                {effectiveMode === "json" && foldRanges.size > 0 && (
                  <button
                    type="button"
                    className="fold-all-button"
                    onClick={toggleAllFolds}
                    title={collapsedLines.size ? "展开全部层级" : "折叠全部层级"}
                  >
                    {collapsedLines.size ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                    {collapsedLines.size ? "全部展开" : "全部折叠"}
                  </button>
                )}
              </div>
            </div>
            <div className="json-output-scroll">
              {effectiveMode === "jsonl" ? (
                <JsonlOutput result={result} isPending={isFormatting} />
              ) : (
                <JsonOutput
                  result={result}
                  isPending={isFormatting}
                  onApplyRepair={applyRepairResult}
                  foldRanges={foldRanges}
                  collapsedLines={collapsedLines}
                  onToggleFold={toggleFold}
                />
              )}
            </div>
            <div className="pane-footer result-stats">
              <span>
                {result.empty
                  ? result.mode === "jsonl"
                    ? "0 条"
                    : "0 行"
                  : result.mode === "jsonl"
                    ? `${result.totalRecords} 条`
                    : `${countLines(result.formatted)} 行`}
              </span>
              <span>{result.empty ? "0 bytes" : `${result.bytes.toLocaleString("zh-CN")} bytes`}</span>
              {result.mode === "jsonl" ? (
                <>
                  <span>{result.validCount} valid</span>
                  {result.errorCount > 0 && <span>{result.errorCount} errors</span>}
                </>
              ) : !result.empty && !result.error ? (
                <>
                  <span>{jsonTypeLabel(result.parsed)}</span>
                  <span>{result.stats.keys} keys</span>
                </>
              ) : null}
            </div>
          </section>
        </div>

        <div className="json-bottom-row">
          <div className="json-stat">
            <span>OBJECTS</span>
            <strong>{result.stats.objects}</strong>
          </div>
          <div className="json-stat">
            <span>ARRAYS</span>
            <strong>{result.stats.arrays}</strong>
          </div>
          <div className="json-stat">
            <span>MAX DEPTH</span>
            <strong>{result.stats.maxDepth}</strong>
          </div>
          <div className="json-tip">
            <Sparkles size={15} />
            <span>
              {effectiveMode === "jsonl"
                ? "支持空行忽略、单行修复与逐行错误定位"
                : "支持直接粘贴、拖放文件与实时校验"}
            </span>
          </div>
        </div>
      </main>

      {dragActive && <DropOverlay />}

      <HistoryDrawer
        open={history.open}
        onClose={() => history.setOpen(false)}
        toolName="JSON View"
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

      {notice && (
        <div className="json-toast" role="status">
          <Check size={15} />
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice("")} title="关闭">
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
