import { useEffect, useMemo, useRef, useState } from "react";
import {
  ChartNoAxesCombined,
  CircleAlert,
  ClipboardPaste,
  FileUp,
  History,
  House,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  RadioTower,
  Search,
  Wrench,
  X,
} from "lucide-react";
import { useToolHistory } from "../../shared/history/use-tool-history.js";
import HistoryDrawer, { HistoryButton } from "../../shared/history/HistoryDrawer.jsx";
import demoJsonl from "./lib/demo.js";
import {
  getRunHistoryMetadata,
  parseRunJsonl,
} from "./lib/run-jsonl.js";
import RunSidebar from "./components/RunSidebar.jsx";
import RunTimeline from "./components/RunTimeline.jsx";
import RunEvents from "./components/RunEvents.jsx";
import RunTools from "./components/RunTools.jsx";
import RunMetrics from "./components/RunMetrics.jsx";
import PasteDialog from "../../shared/import/PasteDialog.jsx";

const VIEW_DETAILS = {
  timeline: {
    title: "消息时间线",
    subtitle: "按 assistant message 聚合流式输出与工具调用",
    icon: History,
  },
  events: {
    title: "原始事件流",
    subtitle: "逐行检查 OpenCode JSONL 事件及原始字段",
    icon: RadioTower,
  },
  tools: {
    title: "工具调用",
    subtitle: "查看 tool_use 的输入、输出与耗时",
    icon: Wrench,
  },
  metrics: {
    title: "运行指标",
    subtitle: "Token、缓存、成本与事件组成",
    icon: ChartNoAxesCombined,
  },
};

function makeRunFromDemo() {
  return parseRunJsonl(demoJsonl, "opencode-run-demo.jsonl");
}

function firstSelectableStep(run) {
  return run.steps[0]?.id || 1;
}

export default function RunApp() {
  const [run, setRun] = useState(makeRunFromDemo);
  const [rawSource, setRawSource] = useState(demoJsonl);
  const [view, setView] = useState("timeline");
  const [query, setQuery] = useState("");
  const [selectedStepId, setSelectedStepId] = useState(1);
  const [dragActive, setDragActive] = useState(false);
  const [parseError, setParseError] = useState("");
  const [mobileSidebar, setMobileSidebar] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [isDemo, setIsDemo] = useState(true);
  const [importing, setImporting] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const fileInputRef = useRef(null);
  const dragDepth = useRef(0);
  const historySnapshot = useMemo(
    () => ({
      source: rawSource,
      fileName: run.fileName,
      importedAt: run.importedAt,
      view,
      selectedStepId,
    }),
    [rawSource, run.fileName, run.importedAt, view, selectedStepId],
  );
  const history = useToolHistory({
    toolId: "run-view",
    snapshot: historySnapshot,
    hasContent: !isDemo && Boolean(rawSource),
    buildMetadata: () => getRunHistoryMetadata(historySnapshot, run),
    onRestore: (payload = {}) => {
      try {
        const nextRun = parseRunJsonl(payload.source, payload.fileName || "opencode-run.jsonl");
        const restoredStepId = Number(payload.selectedStepId);
        setRun(nextRun);
        setRawSource(payload.source);
        setSelectedStepId(
          nextRun.steps.some((step) => step.id === restoredStepId)
            ? restoredStepId
            : firstSelectableStep(nextRun),
        );
        setView(Object.hasOwn(VIEW_DETAILS, payload.view) ? payload.view : "timeline");
        setQuery("");
        setIsDemo(false);
        setMobileSidebar(false);
        setParseError("");
      } catch (error) {
        setParseError(error instanceof Error ? error.message : "无法恢复这个历史记录。");
      }
    },
    onNew: (mode) => {
      if (mode === "new") openFilePicker();
      else showDemo();
    },
  });

  useEffect(() => {
    const handleDragEnter = (event) => {
      event.preventDefault();
      if (!event.dataTransfer?.types?.includes("Files")) return;
      dragDepth.current += 1;
      setDragActive(true);
    };
    const handleDragOver = (event) => {
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    };
    const handleDragLeave = (event) => {
      event.preventDefault();
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0) setDragActive(false);
    };
    const handleDrop = (event) => {
      event.preventDefault();
      dragDepth.current = 0;
      setDragActive(false);
      const file = event.dataTransfer?.files?.[0];
      if (file) importFile(file);
    };
    window.addEventListener("dragenter", handleDragEnter);
    window.addEventListener("dragover", handleDragOver);
    window.addEventListener("dragleave", handleDragLeave);
    window.addEventListener("drop", handleDrop);
    return () => {
      window.removeEventListener("dragenter", handleDragEnter);
      window.removeEventListener("dragover", handleDragOver);
      window.removeEventListener("dragleave", handleDragLeave);
      window.removeEventListener("drop", handleDrop);
    };
  }, []);

  useEffect(() => {
    if (!parseError) return undefined;
    const timeout = window.setTimeout(() => setParseError(""), 9000);
    return () => window.clearTimeout(timeout);
  }, [parseError]);

  function applyRunSource(text, fileName) {
    const nextRun = parseRunJsonl(text, fileName);
    setRun(nextRun);
    setRawSource(text);
    setSelectedStepId(firstSelectableStep(nextRun));
    setView("timeline");
    setQuery("");
    setIsDemo(false);
    setMobileSidebar(false);
    setParseError("");
    return nextRun;
  }

  async function importFile(file) {
    setImporting(true);
    try {
      if (file.size > 100 * 1024 * 1024) {
        throw new Error("文件超过 100 MB，浏览器工作区可能无法稳定处理。");
      }
      const text = await file.text();
      applyRunSource(text, file.name);
    } catch (error) {
      setParseError(error instanceof Error ? error.message : "无法读取这个文件。");
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  function importPastedContent(source, fileName) {
    return applyRunSource(source, fileName || "pasted-opencode-run.jsonl");
  }

  function showDemo() {
    const next = makeRunFromDemo();
    setRun(next);
    setRawSource(demoJsonl);
    setSelectedStepId(firstSelectableStep(next));
    setView("timeline");
    setQuery("");
    setIsDemo(true);
    setMobileSidebar(false);
    setParseError("");
  }

  function loadDemo() {
    history.startNew("demo");
  }

  function selectView(nextView) {
    setView(nextView);
    setQuery("");
    setMobileSidebar(false);
  }

  function openStep(stepId) {
    setSelectedStepId(stepId);
    setView("timeline");
  }

  function openFilePicker() {
    fileInputRef.current?.click();
  }

  function openPasteDialog() {
    setMobileSidebar(false);
    setPasteOpen(true);
  }

  const ViewIcon = VIEW_DETAILS[view].icon;

  return (
    <div className={`app-shell run-view ${sidebarCollapsed ? "sidebar-collapsed" : ""}`}>
      <input
        ref={fileInputRef}
        type="file"
        className="visually-hidden"
        accept=".jsonl,.json,.ndjson,.log,.txt,application/json,application/x-ndjson,text/plain"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) importFile(file);
        }}
      />

      <RunSidebar
        run={run}
        view={view}
        onViewChange={selectView}
        onImport={openFilePicker}
        onPaste={openPasteDialog}
        onDemo={loadDemo}
        isDemo={isDemo}
        mobileOpen={mobileSidebar}
        collapsed={sidebarCollapsed}
        onCloseMobile={() => setMobileSidebar(false)}
      />

      <main className="workspace">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="icon-button mobile-menu"
              onClick={() => setMobileSidebar(true)}
              title="打开导航"
            >
              <Menu size={19} />
            </button>
            <button
              type="button"
              className="icon-button desktop-collapse"
              onClick={() => setSidebarCollapsed((value) => !value)}
              title={sidebarCollapsed ? "展开侧栏" : "收起侧栏"}
            >
              {sidebarCollapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
            </button>
            <a className="home-link" href="/" title="返回首页" aria-label="返回首页">
              <House size={15} />
              <span>首页</span>
            </a>
            <div className="page-heading">
              <div className="page-heading-icon">
                <ViewIcon size={17} />
              </div>
              <div>
                <h1>{VIEW_DETAILS[view].title}</h1>
                <p>{VIEW_DETAILS[view].subtitle}</p>
              </div>
            </div>
          </div>
          <div className="topbar-actions">
            <label className="search-field topbar-search">
              <Search size={16} />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={view === "events" ? "搜索事件或原始字段" : "搜索步骤、工具、内容"}
                aria-label="搜索运行日志"
              />
              {query ? (
                <button
                  type="button"
                  className="clear-search"
                  onClick={() => setQuery("")}
                  title="清除搜索"
                >
                  <X size={14} />
                </button>
              ) : (
                <kbd>/</kbd>
              )}
            </label>
            <HistoryButton
              count={history.records.length}
              saveState={history.saveState}
              onClick={() => history.setOpen(true)}
            />
            <button
              type="button"
              className="secondary-button paste-button"
              onClick={openPasteDialog}
              aria-label="粘贴日志内容"
            >
              <ClipboardPaste size={16} />
              <span>粘贴内容</span>
            </button>
            <button
              type="button"
              className="primary-button upload-button"
              onClick={openFilePicker}
              disabled={importing}
              aria-label={importing ? "正在读取日志" : "打开日志"}
            >
              <FileUp size={16} />
              <span>{importing ? "读取中" : "打开日志"}</span>
            </button>
          </div>
        </header>

        <div className="workspace-scroll">
          {view === "timeline" && (
            <RunTimeline
              run={run}
              query={query}
              selectedStepId={selectedStepId}
              onSelectStep={setSelectedStepId}
            />
          )}
          {view === "events" && <RunEvents run={run} query={query} />}
          {view === "tools" && (
            <RunTools run={run} query={query} onOpenStep={openStep} />
          )}
          {view === "metrics" && (
            <RunMetrics run={run} query={query} onOpenStep={openStep} />
          )}
        </div>
      </main>

      {dragActive && (
        <div className="drop-overlay">
          <div className="drop-card">
            <div className="drop-icon"><FileUp size={24} /></div>
            <span className="eyebrow">OPENCODE JSONL</span>
            <h2>松开以打开事件流</h2>
            <p>拖入 `opencode run --format json` 生成的 JSONL 日志</p>
            <button type="button" onClick={openFilePicker}>选择文件</button>
          </div>
        </div>
      )}

      {parseError && (
        <div className="toast error-toast" role="alert">
          <div className="toast-icon"><CircleAlert size={18} /></div>
          <div>
            <strong>无法打开事件流</strong>
            <p>{parseError}</p>
          </div>
          <button
            type="button"
            className="icon-button"
            onClick={() => setParseError("")}
            title="关闭"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {isDemo && (
        <div className="demo-notice run-demo-notice">
          <span className="demo-dot" />
          示例事件流
          <button type="button" onClick={openFilePicker}>打开我的日志</button>
        </div>
      )}

      <PasteDialog
        open={pasteOpen}
        onClose={() => setPasteOpen(false)}
        onLoad={importPastedContent}
        defaultFileName="pasted-opencode-run.jsonl"
        title="粘贴日志内容"
        contentLabel="JSONL 内容"
        placeholder={'{"type":"step_start","timestamp":...,"sessionID":"ses_...","part":{...}}\n{"type":"text",...}\n{"type":"tool_use",...}'}
        hint="一行一个 JSON 事件，按 Ctrl/⌘ + Enter 也可加载。"
        emptyMessage="请先粘贴 OpenCode JSONL 内容。"
        parseErrorMessage="无法解析粘贴的日志。"
      />

      <HistoryDrawer
        open={history.open}
        onClose={() => history.setOpen(false)}
        toolName="Open Code流式输出轨迹"
        records={history.records}
        currentId={history.currentId}
        saveState={history.saveState}
        error={history.error}
        setError={history.setError}
        notice={history.notice}
        onNew={() => history.startNew("new")}
        onRestore={history.restoreRecord}
        onDelete={history.removeRecord}
        onClear={history.clearHistory}
      />
    </div>
  );
}
