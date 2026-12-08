import { jsonrepair } from "jsonrepair";

const EMPTY_STATS = Object.freeze({
  type: "—",
  nodes: 0,
  keys: 0,
  objects: 0,
  arrays: 0,
  maxDepth: 0,
});

export function stripBom(value) {
  return String(value ?? "").replace(/^\uFEFF/, "");
}

export function summarizeJson(value) {
  if (value === undefined) return { ...EMPTY_STATS };
  const stats = { ...EMPTY_STATS, type: Array.isArray(value) ? "array" : typeof value };
  const stack = [{ value, depth: 0 }];

  while (stack.length) {
    const entry = stack.pop();
    if (!entry) continue;
    const current = entry.value;
    stats.nodes += 1;
    stats.maxDepth = Math.max(stats.maxDepth, entry.depth);

    if (Array.isArray(current)) {
      stats.arrays += 1;
      for (const child of current) {
        stack.push({ value: child, depth: entry.depth + 1 });
      }
      continue;
    }

    if (current && typeof current === "object") {
      stats.objects += 1;
      const entries = Object.entries(current);
      stats.keys += entries.length;
      for (const [, child] of entries) {
        stack.push({ value: child, depth: entry.depth + 1 });
      }
    }
  }

  return stats;
}

export function explainJsonError(error, source) {
  const message = error instanceof Error ? error.message : String(error);
  const lineMatch = message.match(/\bline\s+(\d+)\s+column\s+(\d+)/i);
  const positionMatch = message.match(/\bposition\s+(\d+)/i);
  let line = lineMatch ? Number(lineMatch[1]) : null;
  let column = lineMatch ? Number(lineMatch[2]) : null;

  if ((!line || !column) && positionMatch) {
    const position = Math.min(Number(positionMatch[1]), source.length);
    const before = source.slice(0, position);
    const lines = before.split(/\r?\n/);
    line = lines.length;
    column = lines[lines.length - 1].length + 1;
  }

  if (!line || !column) {
    const tokenMatch = message.match(/Unexpected token ['"]([^'"]+)['"]/i);
    if (tokenMatch) {
      let position = source.indexOf(tokenMatch[1]);
      if (position < 0) position = source.lastIndexOf(tokenMatch[1]);
      if (position >= 0) {
        const before = source.slice(0, position);
        const lines = before.split(/\r?\n/);
        line = lines.length;
        column = lines[lines.length - 1].length + 1;
      }
    } else if (/unexpected end/i.test(message)) {
      const lines = source.split(/\r?\n/);
      line = lines.length;
      column = lines[lines.length - 1].length + 1;
    }
  }

  return {
    message: message.replace(/^JSON\.parse:\s*/i, "").replace(/^Unexpected token.*?in JSON at position/i, "Unexpected token at position"),
    line,
    column,
  };
}

export function formatInvalidJsonStructure(input, indentSize = 2) {
  const source = stripBom(input);
  const structural = new Set(["{", "}", "[", "]", ",", ":"]);
  const tokens = [];
  let index = 0;

  while (index < source.length) {
    const character = source[index];
    if (/\s/.test(character)) {
      index += 1;
      continue;
    }

    if (character === '"' || character === "'") {
      const quote = character;
      const start = index;
      index += 1;
      while (index < source.length) {
        if (source[index] === "\\") {
          index += 2;
          continue;
        }
        if (source[index] === quote) {
          index += 1;
          break;
        }
        index += 1;
      }
      tokens.push({ type: "value", value: source.slice(start, index) });
      continue;
    }

    if (structural.has(character)) {
      tokens.push({ type: "symbol", value: character });
      index += 1;
      continue;
    }

    const start = index;
    while (
      index < source.length &&
      !/\s/.test(source[index]) &&
      !structural.has(source[index]) &&
      source[index] !== '"' &&
      source[index] !== "'"
    ) {
      index += 1;
    }
    tokens.push({ type: "value", value: source.slice(start, index) });
  }

  const indent = " ".repeat(Math.max(1, Number(indentSize) || 2));
  const lines = [];
  let depth = 0;
  let current = "";

  const flush = () => {
    if (current.trim()) lines.push(current.trimEnd());
    current = "";
  };

  const appendValue = (value) => {
    if (!current.trim()) current = `${indent.repeat(depth)}${value}`;
    else current += `${current.endsWith(": ") ? "" : " "}${value}`;
  };

  tokens.forEach((token, tokenIndex) => {
    if (token.consumed) return;

    if (token.type === "value") {
      appendValue(token.value);
      return;
    }

    if (token.value === ":") {
      current = `${current.trimEnd()}: `;
      return;
    }

    if (token.value === ",") {
      current += ",";
      flush();
      return;
    }

    if (token.value === "{" || token.value === "[") {
      current += token.value;
      flush();
      depth += 1;
      return;
    }

    flush();
    depth = Math.max(0, depth - 1);
    current = `${indent.repeat(depth)}${token.value}`;
    const next = tokens[tokenIndex + 1];
    if (next?.value === ",") {
      current += ",";
      next.consumed = true;
    }
    flush();
  });
  flush();

  return lines.join("\n");
}

export function formatJson(input, options = {}) {
  const indent = Number(options.indent ?? 2);
  const minify = Boolean(options.minify);
  const source = stripBom(input);

  if (!source.trim()) {
    return {
      ok: true,
      valid: true,
      repaired: false,
      empty: true,
      formatted: "",
      parsed: undefined,
      stats: { ...EMPTY_STATS },
      bytes: 0,
      error: null,
    };
  }

  let parsed;
  try {
    parsed = JSON.parse(source);
  } catch (strictError) {
    const originalError = explainJsonError(strictError, source);
    try {
      const repairedSource = jsonrepair(source);
      const repairedParsed = JSON.parse(repairedSource);
      const formatted = minify
        ? JSON.stringify(repairedParsed)
        : JSON.stringify(repairedParsed, null, indent);
      return {
        ok: false,
        valid: false,
        repaired: true,
        empty: false,
        formatted,
        parsed: repairedParsed,
        repairedSource,
        stats: summarizeJson(repairedParsed),
        bytes: new TextEncoder().encode(formatted).length,
        error: {
          ...originalError,
          message: originalError.message,
        },
      };
    } catch (repairError) {
      const fallback = formatInvalidJsonStructure(source, indent);
      return {
        ok: false,
        valid: false,
        repaired: false,
        previewOnly: Boolean(fallback),
        empty: false,
        formatted: fallback,
        parsed: undefined,
        stats: { ...EMPTY_STATS },
        bytes: new TextEncoder().encode(fallback).length,
        error: {
          ...originalError,
          repairMessage:
            repairError instanceof Error ? repairError.message : String(repairError),
        },
      };
    }
  }

  const formatted = minify ? JSON.stringify(parsed) : JSON.stringify(parsed, null, indent);
  return {
    ok: true,
    valid: true,
    repaired: false,
    empty: false,
    formatted,
    parsed,
    stats: summarizeJson(parsed),
    bytes: new TextEncoder().encode(formatted).length,
    error: null,
  };
}

export function detectJsonInputMode(input, fileName = "") {
  const source = stripBom(input);
  if (!source.trim()) return "json";
  if (/\.(jsonl|ndjson)$/i.test(fileName)) return "jsonl";
  if (/\.json$/i.test(fileName)) return "json";

  try {
    JSON.parse(source);
    return "json";
  } catch {
    const lines = source
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    if (lines.length < 2) return "json";
    const structuredLines = lines.filter((line) => /^[{[]/.test(line)).length;
    const parseableLines = lines.filter((line) => {
      try {
        JSON.parse(line);
        return true;
      } catch {
        return false;
      }
    }).length;
    return structuredLines >= Math.ceil(lines.length / 2) && parseableLines > 0
      ? "jsonl"
      : "json";
  }
}

export function formatJsonl(input) {
  const source = stripBom(input);
  const lines = source.split(/\r?\n/);
  const records = [];
  const stats = {
    ...EMPTY_STATS,
    type: "jsonl",
  };
  let repairedCount = 0;
  let errorCount = 0;
  let firstError = null;

  lines.forEach((raw, index) => {
    const trimmed = raw.trim();
    if (!trimmed) return;

    let parsed;
    let repaired = false;
    let strictError = null;
    let repairError = null;
    try {
      parsed = JSON.parse(trimmed);
    } catch (error) {
      strictError = explainJsonError(error, trimmed);
      try {
        parsed = JSON.parse(jsonrepair(trimmed));
        repaired = true;
        repairedCount += 1;
      } catch (error) {
        repairError = error instanceof Error ? error.message : String(error);
      }
    }

    const recordStats = parsed === undefined ? { ...EMPTY_STATS } : summarizeJson(parsed);
    if (parsed !== undefined) {
      stats.nodes += recordStats.nodes;
      stats.keys += recordStats.keys;
      stats.objects += recordStats.objects;
      stats.arrays += recordStats.arrays;
      stats.maxDepth = Math.max(stats.maxDepth, recordStats.maxDepth);
    }

    const recordError = parsed === undefined
      ? {
          ...strictError,
          repairMessage: repairError,
        }
      : null;
    if (recordError) {
      errorCount += 1;
      if (!firstError) firstError = { ...recordError, line: index + 1 };
    }

    records.push({
      index: records.length + 1,
      lineNumber: index + 1,
      raw,
      parsed,
      formatted: parsed === undefined ? trimmed : JSON.stringify(parsed),
      valid: parsed !== undefined,
      repaired,
      stats: recordStats,
      error: recordError,
    });
  });

  const formatted = records.map((record) => record.formatted).join("\n");
  const validCount = records.length - errorCount;
  return {
    mode: "jsonl",
    ok: errorCount === 0,
    valid: errorCount === 0,
    repaired: repairedCount > 0,
    empty: records.length === 0,
    formatted,
    parsed: records.filter((record) => record.valid).map((record) => record.parsed),
    records,
    stats,
    bytes: new TextEncoder().encode(formatted).length,
    error: firstError,
    totalRecords: records.length,
    validCount,
    repairedCount,
    errorCount,
  };
}

export function jsonTypeLabel(value) {
  if (Array.isArray(value)) return "Array";
  if (value === null) return "Null";
  if (value === undefined) return "—";
  return value.constructor?.name || typeof value;
}

export function buildJsonHistoryMetadata({ source, fileName, indentMode, mode = "auto" }, result = null) {
  const compact = String(source || "").replace(/\s+/g, " ").trim();
  let title = fileName || compact.slice(0, 56) || "未命名 JSON";
  if (!fileName && result?.parsed && typeof result.parsed === "object" && !Array.isArray(result.parsed)) {
    const firstKey = Object.keys(result.parsed)[0];
    if (firstKey) title = `${firstKey} · JSON`;
  }
  if (result?.mode === "jsonl") {
    const status = result.errorCount
      ? `${result.errorCount} 行有错误`
      : result.repairedCount
        ? `${result.repairedCount} 行已修复`
        : "有效 JSONL";
    return {
      title: fileName || title || `JSONL · ${result.totalRecords} 条`,
      summary: `${result.totalRecords} 条 · ${status} · ${mode === "auto" ? "自动识别" : "JSONL 模式"}`,
    };
  }

  const formatLabel =
    indentMode === "minify" ? "压缩" : `${indentMode || 2} 空格缩进`;
  const status = result?.previewOnly
    ? "结构预览"
    : result?.repaired
      ? "已自动修复"
      : result?.valid
        ? "有效 JSON"
        : "有语法问题";
  return {
    title,
    summary: `${countLines(source)} 行 · ${formatLabel} · ${status}`,
  };
}

export function countLines(value) {
  if (!value) return 0;
  return String(value).split(/\r?\n/).length;
}

export function findJsonFoldRanges(text) {
  const source = String(text ?? "");
  const ranges = new Map();
  const stack = [];
  let line = 0;
  let inString = false;
  let escaped = false;

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];

    if (character === "\n") {
      line += 1;
      continue;
    }

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (character === "\\") {
        escaped = true;
      } else if (character === '"') {
        inString = false;
      }
      continue;
    }

    if (character === '"') {
      inString = true;
      continue;
    }

    if (character === "{" || character === "[") {
      stack.push({
        openChar: character,
        startLine: line,
      });
      continue;
    }

    if (character !== "}" && character !== "]") continue;
    const opened = stack.pop();
    if (!opened || opened.startLine === line) continue;

    const expected = opened.openChar === "{" ? "}" : "]";
    if (character !== expected) continue;

    const lineEnd = source.indexOf("\n", index);
    const suffix = source
      .slice(index + 1, lineEnd === -1 ? source.length : lineEnd)
      .trim();

    ranges.set(opened.startLine, {
      startLine: opened.startLine,
      endLine: line,
      openChar: opened.openChar,
      closeChar: character,
      suffix,
    });
  }

  return ranges;
}
