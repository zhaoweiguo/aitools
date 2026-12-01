export const SAMPLE_ESCAPE_SOURCE = '{"ok":true\n,"input_emitted":false}';

export function escapeJsonText(value, includeQuotes = true) {
  const literal = JSON.stringify(String(value ?? ""));
  return includeQuotes ? literal : literal.slice(1, -1);
}

export function unescapeJsonText(value) {
  const original = String(value ?? "");
  if (!original) return "";
  const trimmed = original.trim();
  const source =
    trimmed.startsWith('"') && trimmed.endsWith('"')
      ? trimmed
      : `"${original}"`;
  const parsed = JSON.parse(source);
  if (typeof parsed !== "string") {
    throw new Error("输入不是 JSON 字符串。");
  }
  return parsed;
}

export function transformJsonEscaping(
  value,
  { mode = "escape", includeQuotes = true } = {},
) {
  const source = String(value ?? "");
  if (!source) {
    return {
      ok: true,
      empty: true,
      output: "",
      error: null,
      inputCharacters: 0,
      outputCharacters: 0,
      inputLines: 0,
      outputLines: 0,
    };
  }

  try {
    const output =
      mode === "unescape"
        ? unescapeJsonText(source)
        : escapeJsonText(source, includeQuotes);
    return {
      ok: true,
      empty: false,
      output,
      error: null,
      inputCharacters: source.length,
      outputCharacters: output.length,
      inputLines: countLines(source),
      outputLines: countLines(output),
    };
  } catch (error) {
    return {
      ok: false,
      empty: false,
      output: "",
      error:
        error instanceof Error
          ? `无法反转义：${error.message}`
          : "无法反转义：输入不是有效的 JSON 转义字符串。",
      inputCharacters: source.length,
      outputCharacters: 0,
      inputLines: countLines(source),
      outputLines: 0,
    };
  }
}

export function buildEscapeHistoryMetadata(
  { source, mode = "escape", includeQuotes = true },
  result,
) {
  const compact = String(source || "").replace(/\s+/g, " ").trim();
  const action = mode === "unescape" ? "还原" : "转义";
  return {
    title: compact ? `${action} · ${compact.slice(0, 48)}` : "未命名字符串",
    summary: [
      mode === "unescape" ? "反转义" : "JSON 转义",
      mode === "escape" ? (includeQuotes ? "含外层引号" : "仅内容") : null,
      `${countLines(source)} 行`,
      result?.ok === false ? "输入有误" : "已转换",
    ]
      .filter(Boolean)
      .join(" · "),
  };
}

export function countLines(value) {
  return value ? String(value).split(/\r?\n/).length : 0;
}
