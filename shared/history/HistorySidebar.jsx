import {
  AlertTriangle,
  Check,
  History,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";
import { filterHistoryRecords, formatHistoryTime } from "./history-utils.js";
import "./history.css";

export default function HistorySidebar({
  records,
  currentId,
  saveState,
  error,
  setError,
  notice,
  onNew,
  onRestore,
  onDelete,
  onClear,
}) {
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => filterHistoryRecords(records, query), [records, query]);
  const saveLabel =
    saveState === "saving"
      ? "保存中"
      : saveState === "pending"
        ? "待保存"
        : saveState === "error"
          ? "保存失败"
          : "自动保存";

  function clearAll() {
    if (!records.length) return;
    if (window.confirm("清空此工具的全部历史记录？当前工作区也会重置。")) {
      onClear();
    }
  }

  return (
    <section className="sidebar-history" aria-label="本地历史记录">
      <div className="sidebar-history-heading">
        <div>
          <History size={13} />
          <strong>历史记录</strong>
          <span>{records.length}</span>
        </div>
        <button type="button" onClick={onNew} title="新建记录">
          <Plus size={14} />
        </button>
      </div>

      {records.length > 3 && (
        <label className="sidebar-history-search">
          <Search size={12} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索历史"
            aria-label="搜索历史记录"
          />
          {query && (
            <button type="button" onClick={() => setQuery("")} title="清除搜索">
              <X size={11} />
            </button>
          )}
        </label>
      )}

      {error && (
        <div className="sidebar-history-message error" role="alert">
          <AlertTriangle size={12} />
          <span>{error}</span>
          <button type="button" onClick={() => setError("")} title="关闭">
            <X size={11} />
          </button>
        </div>
      )}

      <div className="sidebar-history-list">
        {filtered.length ? (
          filtered.map((record) => (
            <div
              className={`sidebar-history-item ${record.id === currentId ? "current" : ""}`}
              key={record.id}
            >
              <button
                type="button"
                className="sidebar-history-main"
                onClick={() => onRestore(record)}
                title={record.summary || record.title}
              >
                <span className="sidebar-history-title">
                  <strong>{record.title}</strong>
                  {record.id === currentId && <i>当前</i>}
                </span>
                <small>{record.summary}</small>
                <time>{formatHistoryTime(record.createdAt ?? record.updatedAt)}</time>
              </button>
              <button
                type="button"
                className="sidebar-history-delete"
                onClick={() => onDelete(record)}
                title={`删除 ${record.title}`}
              >
                <Trash2 size={12} />
              </button>
            </div>
          ))
        ) : (
          <div className="sidebar-history-empty">
            {records.length ? "没有匹配记录" : "导入或粘贴内容后会自动保存"}
          </div>
        )}
      </div>

      <div className="sidebar-history-footer">
        <span className={`sidebar-history-save ${saveState}`}>
          <i />
          {notice || saveLabel}
        </span>
        <button type="button" onClick={clearAll} disabled={!records.length}>
          <Trash2 size={11} />
          清空
        </button>
      </div>
    </section>
  );
}
