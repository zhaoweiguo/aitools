import { useCallback, useEffect, useRef, useState } from "react";
import { toolHistoryStore } from "./history-db.js";
import { makeHistoryId, sortHistoryRecords } from "./history-utils.js";

export function useToolHistory({
  toolId,
  snapshot,
  hasContent,
  buildMetadata,
  onRestore,
  onNew,
  store = toolHistoryStore,
  maxRecords = 30,
  debounceMs = 500,
  autoRestore = true,
  saveSignal = null,
}) {
  const [records, setRecords] = useState([]);
  const [currentId, setCurrentId] = useState(null);
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const [saveState, setSaveState] = useState("idle");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const latestRef = useRef({ snapshot, hasContent, buildMetadata });
  const onRestoreRef = useRef(onRestore);
  const onNewRef = useRef(onNew);
  const recordsRef = useRef([]);
  const currentIdRef = useRef(null);
  const mountedRef = useRef(true);
  const saveQueueRef = useRef(Promise.resolve());
  const debounceRef = useRef(null);

  latestRef.current = { snapshot, hasContent, buildMetadata };
  onRestoreRef.current = onRestore;
  onNewRef.current = onNew;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (debounceRef.current) window.clearTimeout(debounceRef.current);
    };
  }, []);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(""), 4200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const refreshRecords = useCallback(async () => {
    const next = await store.list(toolId);
    const sorted = sortHistoryRecords(next);
    if (mountedRef.current) {
      recordsRef.current = sorted;
      setRecords(sorted);
    }
    return sorted;
  }, [store, toolId]);

  const settlePendingSaves = useCallback(async () => {
    if (debounceRef.current) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    let pending = saveQueueRef.current;
    while (pending) {
      try {
        await pending;
      } catch {
        // Deletion and clearing remain available after a failed write.
      }
      const next = saveQueueRef.current;
      if (next === pending) break;
      pending = next;
    }
  }, []);

  const persistCurrent = useCallback(() => {
    const operation = saveQueueRef.current
      .catch(() => {})
      .then(async () => {
        const latest = latestRef.current;
        if (!latest.hasContent && !currentIdRef.current) return null;

        const previous = recordsRef.current.find(
          (record) => record.id === currentIdRef.current,
        );
        const now = Date.now();
        const metadata = latest.buildMetadata?.(latest.snapshot) || {};
        const record = {
          id: currentIdRef.current || makeHistoryId(),
          toolId,
          title: metadata.title || "未命名记录",
          summary: metadata.summary || "",
          payload: latest.snapshot,
          createdAt: previous?.createdAt || now,
          updatedAt: now,
        };
        if (mountedRef.current) {
          setSaveState("saving");
          setError("");
        }
        try {
          const saved = await store.save(record);
          currentIdRef.current = saved.id;
          if (mountedRef.current) {
            setCurrentId(saved.id);
            setSaveState("saved");
          }
          await refreshRecords();
          return saved;
        } catch (saveError) {
          if (mountedRef.current) {
            setSaveState("error");
            setError(
              saveError instanceof Error
                ? `历史记录保存失败：${saveError.message}`
                : "历史记录保存失败。",
            );
          }
          throw saveError;
        }
      });

    saveQueueRef.current = operation;
    return operation;
  }, [refreshRecords, store, toolId]);

  useEffect(() => {
    let cancelled = false;
    const initialState = latestRef.current;
    setReady(false);
    store
      .list(toolId)
      .then((items) => {
        if (cancelled) return;
        const sorted = sortHistoryRecords(items);
        const stillUntouched =
          latestRef.current.snapshot === initialState.snapshot &&
          latestRef.current.hasContent === initialState.hasContent;
        recordsRef.current = sorted;
        setRecords(sorted);
        if (autoRestore && sorted[0] && stillUntouched) {
          currentIdRef.current = sorted[0].id;
          setCurrentId(sorted[0].id);
          setSaveState("saved");
          onRestoreRef.current(sorted[0].payload);
          setNotice("已恢复上次记录");
        } else {
          setSaveState("idle");
        }
        setReady(true);
      })
      .catch((loadError) => {
        if (cancelled) return;
        setError(
          loadError instanceof Error
            ? `无法读取历史记录：${loadError.message}`
            : "无法读取历史记录。",
        );
        setSaveState("error");
        setReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, [autoRestore, store, toolId]);

  useEffect(() => {
    if (!ready) return undefined;
    const latest = latestRef.current;
    if (!latest.hasContent && !currentIdRef.current) {
      setSaveState("idle");
      return undefined;
    }
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    setSaveState("pending");
    debounceRef.current = window.setTimeout(() => {
      debounceRef.current = null;
      persistCurrent().catch(() => {});
    }, debounceMs);
    return () => {
      if (debounceRef.current) window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    };
  }, [snapshot, saveSignal, hasContent, ready, debounceMs, persistCurrent]);

  useEffect(() => {
    if (!ready) return undefined;
    const flush = () => {
      if (debounceRef.current) {
        window.clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
      persistCurrent().catch(() => {});
    };
    const handleVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [persistCurrent, ready]);

  const beginNewRecord = useCallback(async () => {
    await settlePendingSaves();
    try {
      await persistCurrent();
    } catch {
      // A new import can proceed even if the previous record failed to save.
    }
    currentIdRef.current = null;
    if (mountedRef.current) {
      setCurrentId(null);
      setSaveState("idle");
      setError("");
    }
  }, [persistCurrent, settlePendingSaves]);

  const saveNow = useCallback(async () => {
    await new Promise((resolve) => window.setTimeout(resolve, 0));
    if (debounceRef.current) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    return persistCurrent();
  }, [persistCurrent]);

  const startNew = useCallback(async (...args) => {
    await beginNewRecord();
    if (mountedRef.current) {
      setOpen(false);
      onNewRef.current(...args);
    }
  }, [beginNewRecord]);

  const restoreRecord = useCallback(
    async (record) => {
      if (record.id === currentIdRef.current) {
        setOpen(false);
        return;
      }
      await settlePendingSaves();
      try {
        await persistCurrent();
      } catch {
        // Restoring remains possible even if the previous save failed.
      }
      currentIdRef.current = record.id;
      if (mountedRef.current) {
        setCurrentId(record.id);
        setSaveState("saved");
        setError("");
        onRestoreRef.current(record.payload);
        setOpen(false);
        setNotice("已恢复历史记录");
      }
    },
    [persistCurrent, settlePendingSaves],
  );

  const removeRecord = useCallback(
    async (record) => {
      try {
        const deletingCurrent = record.id === currentIdRef.current;
        if (deletingCurrent) await settlePendingSaves();
        await store.remove(record.id);
        if (deletingCurrent) {
          currentIdRef.current = null;
          setCurrentId(null);
          setSaveState("idle");
          onNewRef.current();
        }
        await refreshRecords();
        setNotice("已从历史记录中删除");
      } catch (removeError) {
        setError(
          removeError instanceof Error
            ? `删除记录失败：${removeError.message}`
            : "删除记录失败。",
        );
      }
    },
    [refreshRecords, settlePendingSaves, store],
  );

  const clearHistory = useCallback(async () => {
    try {
      await settlePendingSaves();
      await store.clearTool(toolId);
      currentIdRef.current = null;
      recordsRef.current = [];
      setRecords([]);
      setCurrentId(null);
      setSaveState("idle");
      onNewRef.current();
      setNotice("已清空此工具的历史记录");
    } catch (clearError) {
      setError(
        clearError instanceof Error
          ? `清空历史记录失败：${clearError.message}`
          : "清空历史记录失败。",
      );
    }
  }, [settlePendingSaves, store, toolId]);

  return {
    records,
    currentId,
    open,
    setOpen,
    ready,
    saveState,
    error,
    setError,
    notice,
    setNotice,
    startNew,
    beginNewRecord,
    saveNow,
    restoreRecord,
    removeRecord,
    clearHistory,
    persistCurrent,
  };
}
