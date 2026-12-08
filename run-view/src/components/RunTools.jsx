import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  Copy,
  Filter,
  Search,
  Terminal,
  Timer,
  Wrench,
  XCircle,
} from "lucide-react";
import { useMemo, useState } from "react";
import {
  argumentValue,
  formatDuration,
  formatNumber,
} from "../lib/run-jsonl.js";

function toolIcon(name) {
  const key = String(name || "").toLowerCase();
  if (key.includes("bash") || key.includes("shell")) return Terminal;
  return Wrench;
}

function summary(tool) {
  return (
    argumentValue(tool.args, ["command", "filePath", "file_path", "path", "query", "description"]) ||
    JSON.stringify(tool.args)
  );
}

function CallDetail({ call, onOpenStep }) {
  return (
    <div className="call-detail">
      <div className="call-detail-section">
        <div className="detail-section-label">
          <span>输入</span>
          <button
            type="button"
            title="复制输入"
            onClick={() => navigator.clipboard?.writeText(JSON.stringify(call.args, null, 2))}
          >
            <Copy size={13} />
          </button>
        </div>
        <pre>{JSON.stringify(call.args, null, 2)}</pre>
      </div>
      <div className="call-detail-section">
        <div className="detail-section-label">
          <span className={call.isError ? "danger-text" : ""}>
            {call.isError ? "错误输出" : "工具输出"}
          </span>
          {call.output && (
            <button
              type="button"
              title="复制输出"
              onClick={() => navigator.clipboard?.writeText(call.output)}
            >
              <Copy size={13} />
            </button>
          )}
        </div>
        {call.output ? (
          <pre className={call.isError ? "error-output" : ""}>{call.output}</pre>
        ) : (
          <div className="empty-output">没有工具输出</div>
        )}
      </div>
      <div className="call-detail-actions">
        <button type="button" onClick={() => onOpenStep(call.stepId)}>
          在时间线中查看步骤 {call.stepId}
          <ArrowUpRight size={14} />
        </button>
      </div>
    </div>
  );
}

export default function RunTools({ run, query, onOpenStep }) {
  const [filter, setFilter] = useState("all");
  const [expandedId, setExpandedId] = useState(null);
  const all = useMemo(
    () =>
      run.steps.flatMap((step) =>
        step.tools.map((tool) => ({ ...tool, stepId: step.id, step })),
      ),
    [run.steps],
  );
  const normalized = query.trim().toLowerCase();
  const calls = useMemo(
    () =>
      all.filter((call) => {
        if (filter === "success" && call.isError) return false;
        if (filter === "error" && !call.isError) return false;
        if (!normalized) return true;
        return [
          call.name,
          call.id,
          JSON.stringify(call.args),
          call.output,
          call.step.text,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
          .includes(normalized);
      }),
    [all, filter, normalized],
  );
  const successCount = all.filter((call) => !call.isError).length;
  const errorCount = all.filter((call) => call.isError).length;
  const toolGroups = Object.entries(
    all.reduce((groups, call) => {
      groups[call.name] = (groups[call.name] || 0) + 1;
      return groups;
    }, {}),
  ).sort((a, b) => b[1] - a[1]);
  const totalDuration = all.reduce((sum, call) => sum + call.durationMs, 0);

  return (
    <div className="single-view">
      <section className="summary-grid tools-summary">
        <div className="summary-card">
          <span className="summary-icon mint"><Wrench size={18} /></span>
          <div><small>工具调用</small><strong>{all.length}</strong></div>
          <span className="summary-foot">{toolGroups.length} 种工具</span>
        </div>
        <div className="summary-card">
          <span className="summary-icon success"><CheckCircle2 size={18} /></span>
          <div><small>完成</small><strong>{successCount}</strong></div>
          <span className="summary-foot">
            {all.length ? `${Math.round((successCount / all.length) * 100)}% 成功率` : "—"}
          </span>
        </div>
        <div className="summary-card">
          <span className="summary-icon danger"><XCircle size={18} /></span>
          <div><small>错误</small><strong>{errorCount}</strong></div>
          <span className="summary-foot">工具状态为 error</span>
        </div>
        <div className="summary-card">
          <span className="summary-icon amber"><Timer size={18} /></span>
          <div><small>工具耗时</small><strong>{formatDuration(totalDuration)}</strong></div>
          <span className="summary-foot">按工具事件时间合计</span>
        </div>
      </section>

      <div className="view-columns">
        <section className="content-panel tools-panel">
          <div className="panel-title-row">
            <div>
              <span className="eyebrow">INVOCATIONS</span>
              <h2>调用记录</h2>
            </div>
            <div className="segmented-control compact">
              {[
                ["all", "全部", all.length],
                ["success", "完成", successCount],
                ["error", "错误", errorCount],
              ].map(([value, label, count]) => (
                <button
                  type="button"
                  key={value}
                  className={filter === value ? "active" : ""}
                  onClick={() => setFilter(value)}
                >
                  {label}
                  <span>{count}</span>
                </button>
              ))}
            </div>
          </div>

          {calls.length ? (
            <div className="calls-table">
              <div className="calls-table-head">
                <span>调用 / 参数</span>
                <span>步骤</span>
                <span>耗时</span>
                <span>状态</span>
                <span />
              </div>
              {calls.map((call) => {
                const Icon = toolIcon(call.name);
                const open = expandedId === call.id;
                return (
                  <div className={`call-row-group ${open ? "open" : ""}`} key={`${call.id}-${call.stepId}`}>
                    <button
                      type="button"
                      className="call-row"
                      onClick={() => setExpandedId(open ? null : call.id)}
                      aria-expanded={open}
                    >
                      <span className="call-main">
                        <span className={`call-icon ${call.isError ? "error" : ""}`}>
                          <Icon size={16} />
                        </span>
                        <span>
                          <strong>{call.name}</strong>
                          <code>{summary(call)}</code>
                        </span>
                      </span>
                      <span className="call-step">STEP {String(call.stepId).padStart(2, "0")}</span>
                      <span className="call-duration">
                        {call.durationMs ? formatDuration(call.durationMs) : "—"}
                      </span>
                      <span>
                        {call.isError ? (
                          <span className="status-chip danger"><XCircle size={12} />失败</span>
                        ) : (
                          <span className="status-chip success"><CheckCircle2 size={12} />完成</span>
                        )}
                      </span>
                      <ChevronDown size={16} className={open ? "rotated" : ""} />
                    </button>
                    {open && <CallDetail call={call} onOpenStep={onOpenStep} />}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="empty-state">
              <Search size={24} />
              <h3>没有匹配的工具调用</h3>
              <p>调整搜索或状态筛选。</p>
            </div>
          )}
        </section>

        <aside className="side-panel">
          <div className="side-panel-heading">
            <div>
              <span className="eyebrow">TOOL MIX</span>
              <h2>工具分布</h2>
            </div>
            <Filter size={16} />
          </div>
          <div className="tool-mix">
            {toolGroups.map(([name, count]) => {
              const Icon = toolIcon(name);
              const width = all.length ? Math.max(4, (count / all.length) * 100) : 0;
              return (
                <div className="tool-mix-row" key={name}>
                  <div>
                    <span className="tool-mix-icon"><Icon size={14} /></span>
                    <strong>{name}</strong>
                    <span>{count}</span>
                  </div>
                  <div className="tool-mix-track">
                    <span style={{ width: `${width}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
          {errorCount > 0 && (
            <div className="attention-card">
              <AlertTriangle size={16} />
              <div>
                <strong>{errorCount} 个工具调用失败</strong>
                <p>切换“错误”筛选查看完整错误输出。</p>
              </div>
            </div>
          )}
          <div className="run-tool-footnote">
            <Terminal size={15} />
            <span>
              从 <strong>{formatNumber(run.eventCounts.tool_use || 0)}</strong> 个 tool_use 事件归一化
            </span>
          </div>
        </aside>
      </div>
    </div>
  );
}
