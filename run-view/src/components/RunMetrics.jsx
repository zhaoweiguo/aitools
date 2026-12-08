import {
  ArrowUpRight,
  BarChart3,
  Clock3,
  Coins,
  Database,
  Layers3,
  RadioTower,
  Search,
  Wrench,
} from "lucide-react";
import { useMemo } from "react";
import {
  EVENT_META,
  formatCost,
  formatDuration,
  formatNumber,
} from "../lib/run-jsonl.js";

const EVENT_COLORS = {
  text: "#69ddb8",
  reasoning: "#b59af7",
  tool_use: "#f1bb67",
  step_start: "#6ca8ff",
  step_finish: "#78c6d9",
  retry: "#f07f86",
  background_wait: "#d89d63",
  error: "#ef6c76",
  unknown: "#71808c",
};

function EventBreakdown({ counts }) {
  const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
  const entries = Object.entries(counts)
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1]);
  return (
    <div className="run-event-breakdown">
      <div className="run-stacked-track">
        {entries.map(([type, count]) => (
          <span
            key={type}
            style={{
              width: `${(count / Math.max(total, 1)) * 100}%`,
              background: EVENT_COLORS[type] || EVENT_COLORS.unknown,
            }}
            title={`${EVENT_META[type]?.label || type} ${count}`}
          />
        ))}
      </div>
      <div className="run-event-legend">
        {entries.map(([type, count]) => (
          <div key={type}>
            <i style={{ background: EVENT_COLORS[type] || EVENT_COLORS.unknown }} />
            <span>{EVENT_META[type]?.label || type}</span>
            <strong>{formatNumber(count)}</strong>
          </div>
        ))}
      </div>
    </div>
  );
}

function TokenBreakdown({ metrics }) {
  const total = metrics.inputTokens + metrics.outputTokens;
  const inputWidth = total ? (metrics.inputTokens / total) * 100 : 0;
  const outputWidth = total ? (metrics.outputTokens / total) * 100 : 0;
  const cacheWidth = metrics.inputTokens
    ? Math.min(100, (metrics.cachedTokens / metrics.inputTokens) * 100)
    : 0;
  return (
    <div className="run-token-breakdown">
      <div className="run-token-bar">
        <span className="run-token-input" style={{ width: `${inputWidth}%` }} />
        <span className="run-token-output" style={{ width: `${outputWidth}%` }} />
      </div>
      <div className="run-token-legend">
        <div><i className="input" /><span>Input</span><strong>{formatNumber(metrics.inputTokens)}</strong></div>
        <div><i className="output" /><span>Output</span><strong>{formatNumber(metrics.outputTokens)}</strong></div>
        <div><i className="reasoning" /><span>Reasoning</span><strong>{formatNumber(metrics.reasoningTokens)}</strong></div>
      </div>
      <div className="run-cache-row">
        <div>
          <span>缓存读取</span>
          <strong>{formatNumber(metrics.cachedTokens)}</strong>
        </div>
        <div className="run-cache-track">
          <span style={{ width: `${cacheWidth}%` }} />
        </div>
        <strong>{Math.round(cacheWidth)}%</strong>
      </div>
      <div className="run-cache-row">
        <div>
          <span>缓存写入</span>
          <strong>{formatNumber(metrics.cacheWriteTokens)}</strong>
        </div>
        <div className="run-cache-track write">
          <span
            style={{
              width: `${metrics.inputTokens ? Math.min(100, (metrics.cacheWriteTokens / metrics.inputTokens) * 100) : 0}%`,
            }}
          />
        </div>
        <strong>{formatCost(metrics.costUsd)}</strong>
      </div>
    </div>
  );
}

export default function RunMetrics({ run, query, onOpenStep }) {
  const normalized = query.trim().toLowerCase();
  const steps = useMemo(
    () =>
      run.steps.filter((step) => {
        if (!normalized) return true;
        return `${step.id} ${step.messageID} ${step.text} ${step.status}`
          .toLowerCase()
          .includes(normalized);
      }),
    [normalized, run.steps],
  );
  const totalTokens = run.metrics.inputTokens + run.metrics.outputTokens;
  const completedSteps = run.steps.filter((step) => step.metrics).length;
  const peakStep = [...run.steps]
    .filter((step) => step.metrics)
    .sort(
      (a, b) =>
        b.metrics.input +
        b.metrics.output -
        a.metrics.input -
        a.metrics.output,
    )[0];
  const toolStepCount = run.steps.filter((step) => step.tools.length).length;

  return (
    <div className="single-view metrics-view run-metrics-view">
      <section className="metrics-hero run-metrics-hero">
        <div className="metrics-hero-main">
          <div>
            <span className="eyebrow">RUN SUMMARY</span>
            <h2>{run.title}</h2>
            <p>
              {run.metrics.totalEvents} 个事件 · {run.steps.length} 个 assistant message ·{" "}
              {formatDuration(run.durationMs)} 事件跨度
            </p>
          </div>
          <div className="hero-total">
            <small>总 Token</small>
            <strong>{formatNumber(totalTokens)}</strong>
            <span>{formatNumber(run.metrics.inputTokens)} 输入 · {formatNumber(run.metrics.outputTokens)} 输出</span>
          </div>
        </div>
        <div className="metrics-kpi-row run-kpi-row">
          <div><span className="kpi-icon mint"><Database size={16} /></span><div><small>Prompt</small><strong>{formatNumber(run.metrics.inputTokens)}</strong></div></div>
          <div><span className="kpi-icon blue"><Layers3 size={16} /></span><div><small>Completion</small><strong>{formatNumber(run.metrics.outputTokens)}</strong></div></div>
          <div><span className="kpi-icon amber"><Coins size={16} /></span><div><small>成本</small><strong>{formatCost(run.metrics.costUsd)}</strong></div></div>
          <div><span className="kpi-icon violet"><RadioTower size={16} /></span><div><small>事件</small><strong>{formatNumber(run.metrics.totalEvents)}</strong></div></div>
          <div><span className="kpi-icon red"><Wrench size={16} /></span><div><small>工具调用</small><strong>{formatNumber(run.metrics.toolCalls)}</strong></div></div>
        </div>
      </section>

      <div className="metric-grid">
        <section className="chart-panel chart-panel-wide">
          <div className="chart-header">
            <div>
              <span className="eyebrow">TOKEN COMPOSITION</span>
              <h3>Token 与缓存</h3>
            </div>
            <BarChart3 size={17} />
          </div>
          <TokenBreakdown metrics={run.metrics} />
        </section>

        <section className="chart-panel">
          <div className="chart-header">
            <div>
              <span className="eyebrow">EVENT MIX</span>
              <h3>事件组成</h3>
            </div>
            <RadioTower size={17} />
          </div>
          <EventBreakdown counts={run.eventCounts} />
          <div className="micro-stat-list">
            <div><span>包含工具的步骤</span><strong>{toolStepCount} / {run.steps.length}</strong></div>
            <div><span>有用量数据的步骤</span><strong>{completedSteps} / {run.steps.length}</strong></div>
            <div><span>重试 / 等待</span><strong>{run.metrics.retries} / {run.metrics.backgroundWaits}</strong></div>
          </div>
        </section>

        <section className="chart-panel">
          <div className="chart-header">
            <div>
              <span className="eyebrow">STEP USAGE</span>
              <h3>步骤用量</h3>
            </div>
            <Clock3 size={17} />
          </div>
          <div className="run-step-bars">
            {run.steps.map((step) => {
              const peak = Math.max(
                ...run.steps.map((item) => (item.metrics?.input || 0) + (item.metrics?.output || 0)),
                1,
              );
              const value = step.metrics ? step.metrics.input + step.metrics.output : 0;
              return (
                <button type="button" key={step.id} onClick={() => onOpenStep(step.id)}>
                  <span>STEP {String(step.id).padStart(2, "0")}</span>
                  <div><i style={{ width: `${Math.max(2, (value / peak) * 100)}%` }} /></div>
                  <strong>{formatNumber(value)}</strong>
                </button>
              );
            })}
          </div>
        </section>

        <section className="chart-panel chart-panel-wide step-metrics-panel">
          <div className="chart-header">
            <div>
              <span className="eyebrow">STEP METRICS</span>
              <h3>步骤用量明细</h3>
            </div>
            {peakStep && (
              <button type="button" className="text-button" onClick={() => onOpenStep(peakStep.id)}>
                峰值步骤 {peakStep.id}
                <ArrowUpRight size={14} />
              </button>
            )}
          </div>
          {steps.length ? (
            <div className="step-metrics-table">
              <div className="step-metrics-head">
                <span>步骤</span><span>状态</span><span>输入</span><span>输出</span><span>缓存</span><span>成本</span><span>耗时</span>
              </div>
              {steps.map((step) => (
                <button
                  type="button"
                  className="step-metrics-row"
                  key={step.id}
                  onClick={() => onOpenStep(step.id)}
                >
                  <span><strong>STEP {String(step.id).padStart(2, "0")}</strong><small>{step.messageID}</small></span>
                  <span className={`source-text ${step.error ? "system" : "agent"}`}>{step.status}</span>
                  <span>{formatNumber(step.metrics?.input)}</span>
                  <span>{formatNumber(step.metrics?.output)}</span>
                  <span>{formatNumber(step.metrics?.cacheRead)}</span>
                  <span>{formatCost(step.metrics?.cost)}</span>
                  <span>{formatDuration(step.durationMs)}</span>
                </button>
              ))}
            </div>
          ) : (
            <div className="empty-state small">
              <Search size={21} />
              <h3>没有匹配的步骤</h3>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
