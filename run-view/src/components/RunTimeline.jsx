import {
  AlertTriangle,
  Braces,
  CheckCircle2,
  ChevronDown,
  CircleEllipsis,
  Clock3,
  Code2,
  Copy,
  FileCode2,
  FileText,
  Search,
  Sparkles,
  Terminal,
  Wrench,
  XCircle,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  argumentValue,
  formatClock,
  formatCost,
  formatDateTime,
  formatDuration,
  formatNumber,
} from "../lib/run-jsonl.js";

const STEP_FILTERS = [
  ["all", "全部"],
  ["text", "文本"],
  ["tool", "工具"],
  ["error", "错误"],
];

function toolIcon(name) {
  const key = String(name || "").toLowerCase();
  if (key.includes("bash") || key.includes("shell")) return Terminal;
  if (key.includes("read") || key.includes("file")) return FileText;
  if (key.includes("edit") || key.includes("write") || key.includes("patch")) return FileCode2;
  if (key.includes("search") || key.includes("grep")) return Search;
  return Wrench;
}

function inlineCode(text, limit = 86) {
  const value = String(text || "").replace(/\s+/g, " ").trim();
  if (!value) return "无参数";
  return value.length > limit ? `${value.slice(0, limit - 1)}…` : value;
}

function toolSummary(tool) {
  return (
    argumentValue(tool.args, ["command", "cmd"]) ||
    argumentValue(tool.args, ["filePath", "file_path", "path"]) ||
    argumentValue(tool.args, ["query", "pattern"]) ||
    inlineCode(JSON.stringify(tool.args), 90)
  );
}

function StatusChip({ status, isError }) {
  const failed = isError || ["error", "failed", "failure"].includes(String(status).toLowerCase());
  const pending = ["pending", "running"].includes(String(status).toLowerCase());
  if (failed) {
    return (
      <span className="status-chip danger">
        <XCircle size={12} />
        失败
      </span>
    );
  }
  if (pending) {
    return (
      <span className="status-chip warning">
        <Clock3 size={12} />
        运行中
      </span>
    );
  }
  return (
    <span className="status-chip success">
      <CheckCircle2 size={12} />
      {status === "incomplete" ? "未结束" : "完成"}
    </span>
  );
}

function ToolCard({ tool }) {
  const [expanded, setExpanded] = useState(false);
  const Icon = toolIcon(tool.name);
  return (
    <article className={`tool-card ${tool.isError ? "has-error" : ""}`}>
      <button
        type="button"
        className="tool-card-summary"
        onClick={() => setExpanded((value) => !value)}
        aria-expanded={expanded}
      >
        <span className="tool-card-icon">
          <Icon size={16} />
        </span>
        <span className="tool-card-main">
          <span className="tool-card-title">
            <strong>{tool.name}</strong>
            <StatusChip status={tool.status} isError={tool.isError} />
          </span>
          <code>{toolSummary(tool)}</code>
        </span>
        <span className="run-tool-duration">{formatDuration(tool.durationMs)}</span>
        <ChevronDown size={16} className={`chevron ${expanded ? "rotated" : ""}`} />
      </button>
      {expanded && (
        <div className="tool-card-body">
          <div className="io-block">
            <div className="io-label">
              <Braces size={13} />
              输入
            </div>
            <pre className="json-view">{JSON.stringify(tool.args, null, 2)}</pre>
          </div>
          <div className="io-block">
            <div className="io-label run-output-label">
              <Code2 size={13} />
              {tool.isError ? "错误输出" : "输出"}
              {tool.output && (
                <button
                  type="button"
                  className="inline-icon-button"
                  title="复制输出"
                  onClick={() => navigator.clipboard?.writeText(tool.output)}
                >
                  <Copy size={13} />
                </button>
              )}
            </div>
            {tool.output ? (
              <pre className={`observation-content ${tool.isError ? "error-output" : ""}`}>
                {tool.output}
              </pre>
            ) : (
              <div className="observation-empty">没有输出</div>
            )}
          </div>
        </div>
      )}
    </article>
  );
}

function Reasoning({ text }) {
  const [open, setOpen] = useState(false);
  if (!text) return null;
  return (
    <div className={`reasoning-block ${open ? "open" : ""}`}>
      <button type="button" onClick={() => setOpen((value) => !value)}>
        <Sparkles size={14} />
        <span>思考增量</span>
        <small>{open ? "收起" : `${text.length} 字符`}</small>
        <ChevronDown size={14} className={open ? "rotated" : ""} />
      </button>
      {open && <div>{text}</div>}
    </div>
  );
}

function StepCard({ step, selected, onSelect }) {
  const failed = Boolean(step.error) || step.status === "failed";
  return (
    <article
      id={`run-step-${step.id}`}
      className={`timeline-card run-step-card ${selected ? "selected" : ""}`}
      onClick={() => onSelect(step.id)}
    >
      <div className="timeline-node">
        <span className={`node-circle ${failed ? "run-node-error" : ""}`}>
          {failed ? <AlertTriangle size={15} /> : <CircleEllipsis size={15} />}
        </span>
      </div>
      <div className="card-shell">
        <div className="card-topline">
          <div className="card-identity">
            <span className="step-number">STEP {String(step.id).padStart(2, "0")}</span>
            <span className="source-badge mint">Assistant</span>
            <span className="model-chip">{step.messageID || "未标记 messageID"}</span>
          </div>
          <div className="card-time">
            <span>{formatClock(step.timestamp)}</span>
            {step.metrics?.cost != null && <span>{formatCost(step.metrics.cost)}</span>}
          </div>
        </div>

        {step.text ? (
          <div className="message-body">{step.text}</div>
        ) : (
          <div className="message-body muted-body">
            {step.tools.length ? "该步骤直接发起了工具调用" : "该步骤没有文本输出"}
          </div>
        )}

        {step.tools.length > 0 && (
          <div className="tool-stack" onClick={(event) => event.stopPropagation()}>
            {step.tools.map((tool) => (
              <ToolCard key={tool.id} tool={tool} />
            ))}
          </div>
        )}

        <Reasoning text={step.reasoning} />

        {step.error && (
          <div className="run-inline-error">
            <AlertTriangle size={13} />
            {step.error}
          </div>
        )}

        <div className="card-footer">
          <div className="footer-metrics">
            {step.metrics && (
              <>
                <span><small>IN</small> {formatNumber(step.metrics.input)}</span>
                <span><small>OUT</small> {formatNumber(step.metrics.output)}</span>
                <span><small>CACHE</small> {formatNumber(step.metrics.cacheRead)}</span>
              </>
            )}
            <span><small>TIME</small> {formatDuration(step.durationMs)}</span>
          </div>
          {selected && <span className="selected-label">正在查看</span>}
        </div>
      </div>
    </article>
  );
}

function StepRail({ steps, selectedStepId, onSelect }) {
  const railRef = useRef(null);
  const activeRef = useRef(null);

  useEffect(() => {
    if (!activeRef.current || !railRef.current) return;
    const rail = railRef.current.getBoundingClientRect();
    const active = activeRef.current.getBoundingClientRect();
    if (active.top < rail.top || active.bottom > rail.bottom) {
      activeRef.current.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [selectedStepId]);

  return (
    <div className="steps-rail-header run-step-rail">
      <div>
        <span className="eyebrow">STEPS</span>
        <span>{steps.length}</span>
      </div>
      <div className="rail-divider" />
      <div className="steps-rail" ref={railRef} aria-label="消息步骤导航">
        {steps.map((step) => (
          <button
            ref={step.id === selectedStepId ? activeRef : null}
            type="button"
            key={step.id}
            className={`step-rail-item ${step.id === selectedStepId ? "active" : ""}`}
            onClick={() => onSelect(step.id)}
            title={`步骤 ${step.id}`}
          >
            <span className={`rail-dot ${step.error ? "run-rail-error" : ""}`}>{step.id}</span>
            <span className="rail-copy">
              <strong>{step.tools.map((tool) => tool.name).join(", ") || "Assistant"}</strong>
              <small>{formatClock(step.timestamp) || `Step ${step.id}`}</small>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

function Inspector({ step }) {
  if (!step) {
    return (
      <aside className="inspector">
        <div className="inspector-empty">选择一个消息步骤查看详情</div>
      </aside>
    );
  }
  return (
    <aside className="inspector">
      <div className="inspector-header">
        <div>
          <span className="eyebrow">MESSAGE DETAIL</span>
          <h2>步骤 {String(step.id).padStart(2, "0")}</h2>
        </div>
        <StatusChip status={step.status} isError={Boolean(step.error)} />
      </div>
      <div className="inspector-scroll">
        <dl className="detail-list">
          <div><dt>开始</dt><dd>{formatDateTime(step.timestamp)}</dd></div>
          <div><dt>耗时</dt><dd>{formatDuration(step.durationMs)}</dd></div>
          <div><dt>结束原因</dt><dd>{step.finish || "—"}</dd></div>
          <div><dt>工具调用</dt><dd>{step.tools.length}</dd></div>
          <div><dt>事件数量</dt><dd>{step.events.length}</dd></div>
          <div><dt>Message</dt><dd>{step.messageID || "—"}</dd></div>
        </dl>

        {step.metrics && (
          <>
            <div className="inspector-section-title">Token 与成本</div>
            <div className="mini-metrics-grid">
              <div><span>Input</span><strong>{formatNumber(step.metrics.input)}</strong></div>
              <div><span>Output</span><strong>{formatNumber(step.metrics.output)}</strong></div>
              <div><span>缓存读取</span><strong>{formatNumber(step.metrics.cacheRead)}</strong></div>
              <div><span>成本</span><strong>{formatCost(step.metrics.cost)}</strong></div>
            </div>
          </>
        )}

        {step.tools.length > 0 && (
          <>
            <div className="inspector-section-title">工具状态</div>
            <div className="inspector-tools">
              {step.tools.map((tool) => (
                <div className="inspector-tool-row" key={tool.id}>
                  <span className={`tool-dot ${tool.isError ? "danger" : "success"}`} />
                  <div>
                    <strong>{tool.name}</strong>
                    <code>{inlineCode(toolSummary(tool), 42)}</code>
                  </div>
                  <span>{tool.isError ? "失败" : "完成"}</span>
                </div>
              ))}
            </div>
          </>
        )}

        {step.retries.length > 0 && (
          <>
            <div className="inspector-section-title">
              <AlertTriangle size={13} />
              重试记录
            </div>
            <div className="run-retry-list">
              {step.retries.map((retry, index) => (
                <div key={`${retry.attempt}-${index}`}>
                  第 {retry.attempt || index + 1} 次
                  <span>{retry.error?.message || "请求失败"}</span>
                </div>
              ))}
            </div>
          </>
        )}

        <div className="inspector-section-title">原始事件</div>
        <pre className="inspector-json">{JSON.stringify(step.events.map((event) => event.raw), null, 2)}</pre>
      </div>
    </aside>
  );
}

export default function RunTimeline({ run, query, selectedStepId, onSelectStep }) {
  const [filter, setFilter] = useState("all");
  const normalized = query.trim().toLowerCase();
  const steps = useMemo(
    () =>
      run.steps.filter((step) => {
        if (filter === "text" && !step.text && !step.reasoning) return false;
        if (filter === "tool" && !step.tools.length) return false;
        if (filter === "error" && !step.error && step.status !== "failed") return false;
        if (!normalized) return true;
        return [
          step.id,
          step.messageID,
          step.text,
          step.reasoning,
          step.status,
          ...step.tools.flatMap((tool) => [tool.name, JSON.stringify(tool.args), tool.output]),
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
          .includes(normalized);
      }),
    [filter, normalized, run.steps],
  );
  const selectedStep =
    run.steps.find((step) => step.id === selectedStepId) || run.steps[0] || null;
  const counts = {
    all: run.steps.length,
    text: run.steps.filter((step) => step.text || step.reasoning).length,
    tool: run.steps.filter((step) => step.tools.length).length,
    error: run.steps.filter((step) => step.error || step.status === "failed").length,
  };

  function selectStepFromRail(stepId) {
    onSelectStep(stepId);
    window.requestAnimationFrame(() => {
      document.getElementById(`run-step-${stepId}`)?.scrollIntoView({
        block: "center",
        behavior: "smooth",
      });
    });
  }

  return (
    <div className="timeline-layout">
      <section className="content-panel">
        <div className="context-strip">
          <div className="context-main">
            <span className="eyebrow">OPENCODE EVENT STREAM</span>
            <h2>{run.title}</h2>
            <div className="context-meta">
              <span>{run.sessionID || "无 sessionID"}</span>
              <i />
              <span>{run.steps.length} 个 assistant message</span>
              <i />
              <span>
                {formatDateTime(run.firstTimestamp)} — {formatClock(run.lastTimestamp)}
              </span>
            </div>
          </div>
          <div className="context-duration">
            <small>事件跨度</small>
            <strong>{formatDuration(run.durationMs)}</strong>
          </div>
        </div>

        <div className="timeline-toolbar">
          <div className="segmented-control" role="tablist" aria-label="步骤筛选">
            {STEP_FILTERS.map(([value, label]) => (
              <button
                type="button"
                key={value}
                className={filter === value ? "active" : ""}
                onClick={() => setFilter(value)}
              >
                {label}
                <span>{counts[value]}</span>
              </button>
            ))}
          </div>
          <div className="timeline-summary">
            <Clock3 size={14} />
            {query ? `${steps.length} 个匹配步骤` : `${run.metrics.totalEvents} 个原始事件`}
          </div>
        </div>

        {steps.length ? (
          <div className="timeline-list">
            {steps.map((step) => (
              <StepCard
                key={step.id}
                step={step}
                selected={step.id === selectedStepId}
                onSelect={onSelectStep}
              />
            ))}
          </div>
        ) : run.error ? (
          <div className="empty-state run-fatal-state">
            <AlertTriangle size={24} />
            <h3>运行在产生消息前失败</h3>
            <p>{run.error}</p>
          </div>
        ) : (
          <div className="empty-state">
            <Search size={24} />
            <h3>没有匹配的消息步骤</h3>
            <p>调整搜索词或切换筛选。</p>
          </div>
        )}
      </section>

      <aside className="right-rail">
        <StepRail
          steps={run.steps}
          selectedStepId={selectedStepId}
          onSelect={selectStepFromRail}
        />
        <Inspector step={selectedStep} />
      </aside>
    </div>
  );
}
