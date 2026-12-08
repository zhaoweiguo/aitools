import {
  Activity,
  ChartNoAxesCombined,
  CircleDot,
  ClipboardPaste,
  FileJson2,
  History,
  RadioTower,
  Upload,
  Wrench,
  X,
} from "lucide-react";
import HistorySidebar from "../../../shared/history/HistorySidebar.jsx";
import {
  EVENT_META,
  formatDateTime,
  formatNumber,
  getRunBundleStats,
} from "../lib/run-jsonl.js";

const NAV_ITEMS = [
  { id: "timeline", label: "时间线", icon: History },
  { id: "events", label: "事件流", icon: RadioTower },
  { id: "tools", label: "工具调用", icon: Wrench },
  { id: "metrics", label: "运行指标", icon: ChartNoAxesCombined },
];

export default function RunSidebar({
  run,
  view,
  onViewChange,
  onImport,
  onPaste,
  onDemo,
  history,
  isDemo,
  mobileOpen,
  collapsed,
  onCloseMobile,
}) {
  const stats = getRunBundleStats(run);
  const eventTypes = Object.entries(run.eventCounts)
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);
  return (
    <>
      {mobileOpen && (
        <button
          type="button"
          className="sidebar-backdrop"
          onClick={onCloseMobile}
          aria-label="关闭导航"
        />
      )}
      <aside className={`sidebar run-sidebar ${mobileOpen ? "mobile-open" : ""}`}>
        <div className="brand">
          <div className="brand-mark run-brand-mark" aria-hidden="true">
            <span />
            <span />
            <span />
            <i />
          </div>
          <div className="brand-copy">
            <strong>Open Code流式输出轨迹</strong>
            <span>OpenCode event viewer</span>
          </div>
          <button
            type="button"
            className="icon-button sidebar-close-mobile"
            onClick={onCloseMobile}
            title="关闭导航"
          >
            <X size={18} />
          </button>
        </div>

        <div className="sidebar-scroll">
          <section className="active-run run-active">
            <div className="active-run-label">
              <span>
                <CircleDot size={13} />
                {isDemo ? "预览事件流" : "当前事件流"}
              </span>
              <span className="schema-pill">JSONL</span>
            </div>
            <h2 title={run.title}>{run.title}</h2>
            <div className="run-meta run-session-meta">
              <span>opencode run</span>
              <span className="meta-separator">/</span>
              <span>{run.sessionID || "无 sessionID"}</span>
            </div>
            <div className="run-stats">
              <div>
                <strong>{formatNumber(stats.steps)}</strong>
                <span>步骤</span>
              </div>
              <div>
                <strong>{formatNumber(stats.events)}</strong>
                <span>事件</span>
              </div>
              <div>
                <strong>{formatNumber(stats.tools)}</strong>
                <span>工具</span>
              </div>
            </div>
            {(stats.errors > 0 || run.error) && (
              <div className="run-error-note">
                <Activity size={13} />
                {stats.errors > 0 ? `${stats.errors} 个步骤包含错误` : run.error}
              </div>
            )}
          </section>

          <nav className="primary-nav" aria-label="运行日志视图">
            <div className="nav-label">工作区</div>
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = item.id === view;
              const count =
                item.id === "timeline"
                  ? stats.steps
                  : item.id === "events"
                    ? stats.events
                    : item.id === "tools"
                      ? stats.tools
                      : stats.steps;
              return (
                <button
                  type="button"
                  key={item.id}
                  className={`nav-item ${active ? "active" : ""}`}
                  onClick={() => onViewChange(item.id)}
                >
                  <Icon size={17} />
                  <span>{item.label}</span>
                  <small>{count}</small>
                </button>
              );
            })}
          </nav>

          <HistorySidebar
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

          <section className="sidebar-section run-event-mix-section">
            <div className="nav-label">
              事件类型
              <span>{Object.keys(run.eventCounts).length}</span>
            </div>
            <div className="run-event-mix">
              {eventTypes.map(([type, count]) => {
                const meta = EVENT_META[type] || EVENT_META.unknown;
                return (
                  <div key={type}>
                    <span className={`run-event-dot ${meta.tone}`} />
                    <span>{meta.label}</span>
                    <strong>{count}</strong>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="sidebar-section">
            <div className="nav-label">文件</div>
            <button
              type="button"
              className={`file-item ${isDemo ? "selected" : ""}`}
              onClick={onDemo}
            >
              <span className="file-icon run-file-icon">
                <FileJson2 size={17} />
              </span>
              <span>
                <strong>{run.fileName}</strong>
                <small>{formatDateTime(run.importedAt)}</small>
              </span>
            </button>
          </section>
        </div>

        <div className="sidebar-footer">
          <div className="privacy-note">
            <Activity size={14} />
            <span>日志仅在本机浏览器解析</span>
          </div>
          <div className="sidebar-import-actions">
            <button type="button" className="sidebar-upload" onClick={onPaste}>
              <ClipboardPaste size={16} />
              粘贴日志内容
            </button>
            <button type="button" className="sidebar-upload" onClick={onImport}>
              <Upload size={16} />
              打开 JSONL 文件
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}
