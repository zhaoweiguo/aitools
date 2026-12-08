import { ClipboardPaste, FileJson2, LoaderCircle, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import "./paste-dialog.css";

export default function PasteDialog({
  open,
  onClose,
  onLoad,
  defaultFileName = "pasted-content.json",
  title = "粘贴文件内容",
  contentLabel = "文件内容",
  placeholder = "",
  hint = "按 Ctrl/⌘ + Enter 也可加载。",
  emptyMessage = "请先粘贴文件内容。",
  parseErrorMessage = "无法解析粘贴的内容。",
}) {
  const [source, setSource] = useState("");
  const [fileName, setFileName] = useState(defaultFileName);
  const [error, setError] = useState("");
  const [readingClipboard, setReadingClipboard] = useState(false);
  const [loading, setLoading] = useState(false);
  const textareaRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return undefined;
    setSource("");
    setFileName(defaultFileName);
    setError("");
    setReadingClipboard(false);
    setLoading(false);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const timer = window.setTimeout(() => textareaRef.current?.focus(), 0);
    const handleKeyDown = (event) => {
      if (event.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.clearTimeout(timer);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [defaultFileName, open]);

  async function loadContent() {
    if (!source.trim() || loading) {
      if (!source.trim()) setError(emptyMessage);
      return;
    }
    setLoading(true);
    setError("");
    try {
      await onLoad(source, fileName.trim() || defaultFileName);
      onClose();
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : parseErrorMessage);
      setLoading(false);
    }
  }

  async function readClipboard() {
    if (!navigator.clipboard?.readText) {
      setError("当前浏览器不支持直接读取剪贴板，请手动粘贴到文本框中。");
      return;
    }
    setReadingClipboard(true);
    setError("");
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) throw new Error("剪贴板中没有可读取的文本。");
      setSource(text);
      textareaRef.current?.focus();
    } catch (clipboardError) {
      setError(
        clipboardError instanceof Error
          ? `无法读取剪贴板：${clipboardError.message}`
          : "无法读取剪贴板，请手动粘贴到文本框中。",
      );
    } finally {
      setReadingClipboard(false);
    }
  }

  if (!open) return null;

  return (
    <div
      className="paste-dialog-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="paste-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="paste-dialog-title"
      >
        <header className="paste-dialog-header">
          <div className="paste-dialog-icon">
            <ClipboardPaste size={20} />
          </div>
          <div>
            <span className="eyebrow">IMPORT TEXT</span>
            <h2 id="paste-dialog-title">{title}</h2>
          </div>
          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            title="关闭"
            aria-label="关闭粘贴窗口"
          >
            <X size={18} />
          </button>
        </header>

        <div className="paste-dialog-body">
          <label className="paste-file-name">
            <span>文件名</span>
            <span className="paste-file-input">
              <FileJson2 size={14} />
              <input
                value={fileName}
                onChange={(event) => setFileName(event.target.value)}
                placeholder={defaultFileName}
                spellCheck={false}
              />
            </span>
          </label>

          <div className="paste-editor-heading">
            <label htmlFor="paste-log-source">{contentLabel}</label>
            <button
              type="button"
              className="paste-clipboard-button"
              onClick={readClipboard}
              disabled={readingClipboard}
            >
              {readingClipboard ? (
                <LoaderCircle size={14} className="spin" />
              ) : (
                <ClipboardPaste size={14} />
              )}
              {readingClipboard ? "读取中" : "从剪贴板读取"}
            </button>
          </div>
          <textarea
            ref={textareaRef}
            id="paste-log-source"
            className="paste-editor"
            value={source}
            onChange={(event) => {
              setSource(event.target.value);
              if (error) setError("");
            }}
            onKeyDown={(event) => {
              if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
                event.preventDefault();
                loadContent();
              }
            }}
            placeholder={placeholder}
            spellCheck={false}
            aria-describedby="paste-dialog-hint"
          />

          {error ? (
            <div className="paste-dialog-error" role="alert">{error}</div>
          ) : (
            <div className="paste-dialog-hint" id="paste-dialog-hint">{hint}</div>
          )}
        </div>

        <footer className="paste-dialog-footer">
          <button type="button" className="secondary-button" onClick={onClose} disabled={loading}>
            取消
          </button>
          <button type="button" className="primary-button" onClick={loadContent} disabled={loading}>
            {loading ? <LoaderCircle size={15} className="spin" /> : <ClipboardPaste size={15} />}
            {loading ? "保存中" : "加载内容"}
          </button>
        </footer>
      </section>
    </div>
  );
}
