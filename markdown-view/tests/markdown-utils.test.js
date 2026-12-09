import test from "node:test";
import assert from "node:assert/strict";
import {
  buildHeadingTree,
  buildMarkdownHistoryMetadata,
  extractFrontMatter,
  extractMarkdownHeadings,
  markdownStats,
  slugifyHeading,
} from "../src/markdown-utils.js";

test("extracts rendered headings, including Setext headings", () => {
  const markdown = `# Title

## Section

\`\`\`md
# Not a heading
\`\`\`

### Details ###

Setext heading
---`;
  assert.deepEqual(extractMarkdownHeadings(markdown), [
    { level: 1, text: "Title", line: 1, id: "title" },
    { level: 2, text: "Section", line: 3, id: "section" },
    { level: 3, text: "Details", line: 9, id: "details" },
    { level: 2, text: "Setext heading", line: 11, id: "setext-heading" },
  ]);
});

test("uses rendered heading text and assigns unique anchors", () => {
  const markdown = `## **Bold** [link](https://example.com)

## Overview

## Overview

## Overview`;
  assert.deepEqual(extractMarkdownHeadings(markdown), [
    { level: 2, text: "Bold link", line: 1, id: "bold-link" },
    { level: 2, text: "Overview", line: 3, id: "overview" },
    { level: 2, text: "Overview", line: 5, id: "overview-1" },
    { level: 2, text: "Overview", line: 7, id: "overview-2" },
  ]);
});

test("builds a nested heading tree with stable parent references", () => {
  const headings = [
    { level: 1, text: "Root", line: 1, id: "root" },
    { level: 3, text: "Deep", line: 3, id: "deep" },
    { level: 2, text: "Branch", line: 5, id: "branch" },
    { level: 1, text: "Next", line: 7, id: "next" },
    { level: 2, text: "Leaf", line: 9, id: "leaf" },
  ];
  const tree = buildHeadingTree(headings);

  assert.equal(tree.length, 2);
  assert.equal(tree[0].id, "root");
  assert.equal(tree[0].children[0].id, "deep");
  assert.equal(tree[0].children[0].depth, 1);
  assert.equal(tree[0].children[1].id, "branch");
  assert.equal(tree[0].children[1].parentId, "root");
  assert.equal(tree[1].id, "next");
  assert.equal(tree[1].children[0].id, "leaf");
  assert.equal(tree[1].children[0].depth, 1);
});

test("counts CJK and Latin words and estimates reading time", () => {
  const stats = markdownStats("# 标题\n\nHello world from Markdown.");
  assert.equal(stats.lines, 3);
  assert.equal(stats.words, 6);
  assert.equal(stats.readMinutes, 1);
  assert.ok(stats.characters > 0);
});

test("creates stable Unicode heading slugs", () => {
  assert.equal(slugifyHeading("Hello, JSON View!"), "hello-json-view");
  assert.equal(slugifyHeading("项目 概览"), "项目-概览");
  assert.equal(slugifyHeading("***"), "section");
});

test("extracts YAML front matter and removes it from rendered Markdown", () => {
  const markdown = `---
title: Release notes
date: 2026-11-27
draft: false
tags:
  - markdown
  - release
author:
  name: AITools
---

# Body heading

Content.`;
  const result = extractFrontMatter(markdown);
  assert.equal(result.present, true);
  assert.equal(result.valid, true);
  assert.equal(result.data.title, "Release notes");
  assert.equal(result.data.draft, false);
  assert.deepEqual(result.data.tags, ["markdown", "release"]);
  assert.equal(result.data.author.name, "AITools");
  assert.equal(result.fieldCount, 5);
  assert.equal(result.content, "# Body heading\n\nContent.");
});

test("supports BOM and CRLF front matter", () => {
  const markdown = "\uFEFF---\r\ntitle: Windows document\r\nstatus: published\r\n---\r\n# Start\r\n";
  const result = extractFrontMatter(markdown);
  assert.equal(result.valid, true);
  assert.equal(result.data.title, "Windows document");
  assert.equal(result.content, "# Start\r\n");
});

test("preserves Markdown body and reports invalid YAML metadata", () => {
  const markdown = `---
title: "unterminated
tags: [a, b
---
# Still visible`;
  const result = extractFrontMatter(markdown);
  assert.equal(result.present, true);
  assert.equal(result.valid, false);
  assert.equal(result.content, "# Still visible");
  assert.equal(typeof result.error.line, "number");
  assert.equal(typeof result.error.column, "number");
});

test("leaves Markdown unchanged when front matter is absent", () => {
  const markdown = "# Normal Markdown\n\n---\n\nBody";
  const result = extractFrontMatter(markdown);
  assert.equal(result.present, false);
  assert.equal(result.content, markdown);
});

test("builds history metadata from front matter and document content", () => {
  const metadata = buildMarkdownHistoryMetadata(
    {
      source: "---\ntitle: Release notes\ndraft: false\n---\n\n# Internal title\n\nBody.",
      fileName: "notes.md",
      viewMode: "preview",
    },
    extractFrontMatter("---\ntitle: Release notes\ndraft: false\n---\n\n# Internal title\n\nBody."),
  );
  assert.deepEqual(metadata, {
    title: "Release notes",
    summary: "3 行 · 3 词 · 预览 · 2 个元数据字段",
  });

  const headingMetadata = buildMarkdownHistoryMetadata({
    source: "# Heading title\n\nHello world.",
    fileName: "draft.md",
    viewMode: "split",
  });
  assert.equal(headingMetadata.title, "Heading title");
});
