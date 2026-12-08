import {
  AlertTriangle,
  Check,
  Database,
  History,
  LockKeyhole,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { filterHistoryRecords, formatHistoryTime } from "./history-utils.js";
import "./history.css";

export function HistoryButton({ count = 0, saveState = "idle", onClick, className = "" }) {
  return (
    <button
      type="button"
      className={`history-trigger ${className}`}
      onClick={onClick}
      title="历史记录"
      aria-label={`历史记录，${count} 条`}
    >
      <History size={15} />
      <span>历史</span>
      {count > 0 && <b>{count}</b>}
      <i className={`history-save-dot ${saveState}`} />
    </button>
  );
}

export default function HistoryDrawer({
  open,
  onClose,
  toolName,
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
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return undefined;
    const previousOverflow = document.body.style.overflow;
    const handleKeyDown = (event) => {
      if (event.key === "Escape") onCloseRef.current();
    };
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  function clearAll() {
    if (!records.length) return;
    if (window.confirm("清空此工具的全部历史记录？当前工作区也会重置。")) {
      onClear();
    }
  }

  return (
    <>
      {open && (
        <>
          <button
            type="button"
            className="history-backdrop"
            aria-label="关闭历史记录"
            onClick={onClose}
          />
          <aside className="history-drawer" role="dialog" aria-modal="true" aria-label={`${toolName} 历史记录`}>
            <header className="history-drawer-header">
              <div>
                <span className="history-drawer-eyebrow">LOCAL HISTORY</span>
                <h2>历史记录</h2>
                <p>{toolName}</p>
              </div>
              <button type="button" className="history-icon-button" onClick={onClose} title="关闭">
                <X size={18} />
              </button>
            </header>

            <div className="history-drawer-tools">
              <button type="button" className="history-new-button" onClick={onNew}>
                <Plus size={15} />
                新建记录
              </button>
              <span className={`history-save-status ${saveState}`}>
                <i />
                {saveState === "saving"
                  ? "保存中"
                  : saveState === "pending"
                    ? "待保存"
                    : saveState === "error"
                      ? "保存失败"
                      : "自动保存"}
              </span>
            </div>

            {error && (
              <div className="history-error" role="alert">
                <AlertTriangle size={15} />
                <span>{error}</span>
                <button type="button" onClick={() => setError("")} title="关闭错误提示">
                  <X size={13} />
                </button>
              </div>
            )}

            <label className="history-search">
              <Search size={14} />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="搜索标题或摘要"
                aria-label="搜索历史记录"
              />
              {query && (
                <button type="button" onClick={() => setQuery("")} title="清除搜索">
                  <X size={13} />
                </button>
              )}
            </label>

            <div className="history-list">
              {filtered.length ? (
                filtered.map((record) => (
                  <div className={`history-item ${record.id === currentId ? "current" : ""}`} key={record.id}>
                    <button
                      type="button"
                      className="history-item-main"
                      onClick={() => onRestore(record)}
                    >
                      <span className="history-item-topline">
                        <strong>{record.title}</strong>
                        {record.id === currentId && <span className="history-current">当前</span>}
                      </span>
                      {record.summary && <span className="history-summary">{record.summary}</span>}
                      <span className="history-time">
                        {formatHistoryTime(record.createdAt ?? record.updatedAt)}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="history-delete"
                      onClick={() => onDelete(record)}
                      title={`删除 ${record.title}`}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))
              ) : (
                <div className="history-empty">
                  <History size={25} />
                  <strong>{records.length ? "没有匹配记录" : "还没有历史记录"}</strong>
                  <p>{records.length ? "换一个关键词试试。" : "输入内容后会自动保存到这里。"}</p>
                </div>
              )}
            </div>

            <footer className="history-drawer-footer">
              <div>
                <LockKeyhole size={13} />
                <span>仅保存在此浏览器</span>
              </div>
              <button type="button" onClick={clearAll} disabled={!records.length}>
                <Trash2 size={13} />
                清空历史
              </button>
            </footer>
          </aside>
        </>
      )}

      {notice && (
        <div className="history-toast" role="status">
          <Check size={14} />
          <span>{notice}</span>
        </div>
      )}
    </>
  );
}
