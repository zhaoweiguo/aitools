import test from "node:test";
import assert from "node:assert/strict";
import {
  buildEscapeHistoryMetadata,
  escapeJsonText,
  SAMPLE_ESCAPE_SOURCE,
  transformJsonEscaping,
  unescapeJsonText,
} from "../src/escape-utils.js";

test("escapes multiline text into a quoted JSON string literal", () => {
  assert.equal(
    escapeJsonText(SAMPLE_ESCAPE_SOURCE),
    '"{\\"ok\\":true\\n,\\"input_emitted\\":false}"',
  );
});

test("supports content-only escaping and round trips", () => {
  const escaped = escapeJsonText('line "one"\nline \\two', false);
  assert.equal(escaped, 'line \\"one\\"\\nline \\\\two');
  assert.equal(unescapeJsonText(escaped), 'line "one"\nline \\two');
  assert.equal(unescapeJsonText(escapeJsonText("  padded  ", false)), "  padded  ");
});

test("unescapes quoted strings and returns transform statistics", () => {
  const result = transformJsonEscaping(
    '"{\\"ok\\":true\\n,\\"input_emitted\\":false}"',
    { mode: "unescape" },
  );
  assert.equal(result.ok, true);
  assert.equal(result.output, SAMPLE_ESCAPE_SOURCE);
  assert.equal(result.inputLines, 1);
  assert.equal(result.outputLines, 2);
  assert.equal(result.outputCharacters, SAMPLE_ESCAPE_SOURCE.length);
});

test("reports invalid escape sequences without throwing", () => {
  const result = transformJsonEscaping("\\q", { mode: "unescape" });
  assert.equal(result.ok, false);
  assert.match(result.error, /无法反转义/);
  assert.equal(result.output, "");
});

test("builds readable history metadata", () => {
  const source = '{"ok":true}';
  const result = transformJsonEscaping(source);
  assert.deepEqual(
    buildEscapeHistoryMetadata(
      { source, mode: "escape", includeQuotes: true },
      result,
    ),
    {
      title: '转义 · {"ok":true}',
      summary: "JSON 转义 · 含外层引号 · 1 行 · 已转换",
    },
  );
});
