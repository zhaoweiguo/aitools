export function makeHistoryId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `history-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function sortHistoryRecords(records) {
  const timestamp = (record) => Number(record.createdAt ?? record.updatedAt ?? 0);
  return [...records].sort((a, b) => {
    const createdDifference = timestamp(b) - timestamp(a);
    if (createdDifference) return createdDifference;
    return Number(b.updatedAt ?? 0) - Number(a.updatedAt ?? 0);
  });
}

export function historyOverflow(records, limit = 30) {
  const sorted = sortHistoryRecords(records);
  return sorted.slice(Math.max(0, limit));
}

export function filterHistoryRecords(records, query) {
  const normalized = String(query || "").trim().toLowerCase();
  if (!normalized) return records;
  return records.filter((record) =>
    `${record.title || ""} ${record.summary || ""}`.toLowerCase().includes(normalized),
  );
}

export function formatHistoryTime(timestamp, now = Date.now()) {
  const value = Number(timestamp);
  if (!Number.isFinite(value)) return "—";
  const elapsed = Math.max(0, now - value);
  if (elapsed < 60_000) return "刚刚";
  if (elapsed < 3_600_000) return `${Math.floor(elapsed / 60_000)} 分钟前`;
  if (elapsed < 86_400_000) return `${Math.floor(elapsed / 3_600_000)} 小时前`;
  const date = new Date(value);
  return date.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}
