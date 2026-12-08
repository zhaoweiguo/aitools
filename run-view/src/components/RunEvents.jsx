import {
  ChevronDown,
  CircleAlert,
  Clock3,
  Code2,
  Copy,
  Filter,
  RadioTower,
  Search,
  Sparkles,
  Terminal,
  Wrench,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  EVENT_META,
  formatClock,
  formatNumber,
} from "../lib/run-jsonl.js";

const FILTERS = [
  ["all", "全部"],
  ["content", "内容"],
  ["step", "步骤"],
  ["tool", "工具"],
  ["control", "控制"],
];

function metaFor(event) {
  return EVENT_META[event.type] || EVENT_META.unknown;
}

function preview(event) {
  if (event.type === "text" || event.type === "reasoning") {
    return event.part?.text || "";
  }
  if (event.type === "tool_use") {
    const tool = event.part?.tool || "tool";
    const status = event.part?.state?.status || "unknown";
    return `${tool} · ${status}`;
  }
  if (event.type === "step_start") {
    return event.part?.snapshot ? `snapshot ${event.part.snapshot}` : "assistant message 开始";
  }
  if (event.type === "step_finish") {
    const tokens = event.part?.tokens;
    return [
      event.part?.reason,
      tokens ? `${formatNumber(tokens.input)} in / ${formatNumber(tokens.output)} out` : "",
    ]
      .filter(Boolean)
      .join(" · ");
  }
  if (event.type === "retry") {
    return `第 ${event.raw?.attempt || "?"} 次 · ${event.error?.message || "请求失败"}`;
  }
  if (event.type === "background_wait") {
    return event.jobs.length ? `等待 ${event.jobs.length} 个后台任务` : "后台任务已结束";
  }
  if (event.type === "error") {
    return event.error?.message || "运行错误";
  }
  return "未识别事件";
}

function EventDetail({ event }) {
  return (
    <div className="run-event-detail">
      <div className="run-event-grid">
        <div><span>行号</span><strong>{event.line}</strong></div>
        <div><span>类型</span><strong>{event.type}</strong></div>
        <div><span>Session</span><strong>{event.sessionID || "—"}</strong></div>
        <div><span>Message</span><strong>{event.messageID || "—"}</strong></div>
      </div>
      <div className="run-raw-heading">
        <Code2 size={13} />
        原始 JSON
        <button
          type="button"
          title="复制事件"
          onClick={() => navigator.clipboard?.writeText(JSON.stringify(event.raw, null, 2))}
        >
          <Copy size={13} />
        </button>
      </div>
      <pre>{JSON.stringify(event.raw, null, 2)}</pre>
    </div>
  );
}

export default function RunEvents({ run, query }) {
  const [filter, setFilter] = useState("all");
  const [expanded, setExpanded] = useState(null);
  const [limit, setLimit] = useState(300);
  const normalized = query.trim().toLowerCase();

  useEffect(() => {
    setLimit(300);
    setExpanded(null);
  }, [filter, normalized]);

  const filtered = useMemo(
    () =>
      run.events.filter((event) => {
        const meta = metaFor(event);
        if (filter !== "all" && meta.group !== filter) return false;
        if (!normalized) return true;
        return [
          event.line,
          event.type,
          event.sessionID,
          event.messageID,
          event.part?.text,
          event.part?.tool,
          event.error?.message,
          JSON.stringify(event.raw),
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
          .includes(normalized);
      }),
    [filter, normalized, run.events],
  );
  const counts = useMemo(() => {
    const next = { all: run.events.length, content: 0, step: 0, tool: 0, control: 0 };
    run.events.forEach((event) => {
      next[metaFor(event).group] += 1;
    });
    return next;
  }, [run.events]);
  const visible = filtered.slice(0, limit);
  const contentCount = (run.eventCounts.text || 0) + (run.eventCounts.reasoning || 0);
  const controlCount =
    (run.eventCounts.retry || 0) +
    (run.eventCounts.background_wait || 0) +
    (run.eventCounts.error || 0);

  return (
    <div className="single-view run-events-view">
      <section className="summary-grid">
        <div className="summary-card">
          <span className="summary-icon mint"><RadioTower size={18} /></span>
          <div><small>事件总数</small><strong>{formatNumber(run.events.length)}</strong></div>
          <span className="summary-foot">{Object.keys(run.eventCounts).length} 种类型</span>
        </div>
        <div className="summary-card">
          <span className="summary-icon blue"><Sparkles size={18} /></span>
          <div><small>内容增量</small><strong>{formatNumber(contentCount)}</strong></div>
          <span className="summary-foot">text 与 reasoning</span>
        </div>
        <div className="summary-card">
          <span className="summary-icon amber"><Terminal size={18} /></span>
          <div><small>工具调用</small><strong>{formatNumber(run.eventCounts.tool_use || 0)}</strong></div>
          <span className="summary-foot">完成后的 tool_use 事件</span>
        </div>
        <div className="summary-card">
          <span className="summary-icon danger"><CircleAlert size={18} /></span>
          <div><small>控制事件</small><strong>{formatNumber(controlCount)}</strong></div>
          <span className="summary-foot">重试、等待与错误</span>
        </div>
      </section>

      <section className="content-panel run-events-panel">
        <div className="panel-title-row">
          <div>
            <span className="eyebrow">CHRONOLOGICAL LOG</span>
            <h2>原始事件流</h2>
          </div>
          <div className="segmented-control compact">
            {FILTERS.map(([value, label]) => (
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
        </div>

        {visible.length ? (
          <>
            <div className="run-events-list">
              {visible.map((event) => {
                const meta = metaFor(event);
                const open = expanded === event.line;
                return (
                  <article className={`run-event-row ${open ? "open" : ""}`} key={event.line}>
                    <button
                      type="button"
                      className="run-event-summary"
                      onClick={() => setExpanded(open ? null : event.line)}
                      aria-expanded={open}
                    >
                      <span className="run-event-line">{String(event.line).padStart(3, "0")}</span>
                      <span className={`run-event-type ${meta.tone}`}>
                        {meta.label}
                      </span>
                      <span className="run-event-preview">{preview(event)}</span>
                      <span className="run-event-message">
                        {event.messageID || event.sessionID ? (
                          <code>{event.messageID || event.sessionID}</code>
                        ) : (
                          "session"
                        )}
                      </span>
                      <span className="run-event-time">
                        <Clock3 size={12} />
                        {formatClock(event.timestamp)}
                      </span>
                      <ChevronDown size={15} className={`chevron ${open ? "rotated" : ""}`} />
                    </button>
                    {open && <EventDetail event={event} />}
                  </article>
                );
              })}
            </div>
            {filtered.length > visible.length && (
              <button
                type="button"
                className="run-load-more"
                onClick={() => setLimit((value) => value + 300)}
              >
                再显示 300 个事件
                <span>{filtered.length - visible.length} 个剩余</span>
              </button>
            )}
          </>
        ) : (
          <div className="empty-state">
            <Search size={24} />
            <h3>没有匹配的事件</h3>
            <p>调整搜索词或事件类型筛选。</p>
          </div>
        )}

        <div className="run-events-footnote">
          <Filter size={13} />
          <span>
            当前显示 {visible.length} / {filtered.length} 个匹配事件
          </span>
          <Wrench size={13} />
          <span>原始顺序保持不变</span>
        </div>
      </section>
    </div>
  );
}
