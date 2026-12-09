import { toString as mdastToString } from "mdast-util-to-string";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { parse as parseYaml } from "yaml";

const markdownParser = unified().use(remarkParse).use(remarkGfm);

export function markdownStats(markdown) {
  const source = String(markdown ?? "");
  const cjk = source.match(/[\p{Script=Han}]/gu)?.length || 0;
  const latinWords = source.match(/[A-Za-z0-9]+(?:['_-][A-Za-z0-9]+)*/g)?.length || 0;
  const words = cjk + latinWords;
  return {
    characters: source.length,
    lines: source ? source.split(/\r?\n/).length : 0,
    words,
    readMinutes: words ? Math.max(1, Math.ceil(words / 300)) : 0,
  };
}

function collectMarkdownHeadings(node, headings, idCounts) {
  if (node?.type === "heading") {
    const text = mdastToString(node).trim();
    if (text) {
      const baseId = slugifyHeading(text);
      const count = idCounts.get(baseId) || 0;
      idCounts.set(baseId, count + 1);
      headings.push({
        level: node.depth,
        text,
        line: node.position?.start?.line || 0,
        id: count ? `${baseId}-${count}` : baseId,
      });
    }
  }
  node?.children?.forEach((child) => collectMarkdownHeadings(child, headings, idCounts));
}

export function extractMarkdownHeadings(markdown) {
  const source = String(markdown ?? "");
  const tree = markdownParser.parse(source);
  const headings = [];
  collectMarkdownHeadings(tree, headings, new Map());
  return headings;
}

export function buildHeadingTree(headings) {
  const roots = [];
  const stack = [];

  headings.forEach((heading) => {
    const node = { ...heading, depth: 0, parentId: null, children: [] };
    while (stack.length && stack[stack.length - 1].level >= node.level) {
      stack.pop();
    }
    const parent = stack[stack.length - 1];
    if (parent) {
      node.depth = parent.depth + 1;
      node.parentId = parent.id;
      parent.children.push(node);
    } else {
      roots.push(node);
    }
    stack.push(node);
  });

  return roots;
}

export function slugifyHeading(text) {
  const slug = String(text ?? "")
    .trim()
    .toLowerCase()
    .replace(/[`*_~[\](){}]/g, "")
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return slug || "section";
}

function frontMatterFieldCount(data) {
  if (Array.isArray(data)) return data.length;
  if (data && typeof data === "object") return Object.keys(data).length;
  return data == null ? 0 : 1;
}

export function extractFrontMatter(markdown) {
  const source = String(markdown ?? "").replace(/^\uFEFF/, "");
  const match = source.match(/^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/);
  if (!match) {
    return {
      present: false,
      valid: false,
      data: null,
      raw: "",
      content: source,
      fieldCount: 0,
      error: null,
    };
  }

  const raw = match[1];
  const content = source.slice(match[0].length).replace(/^\r?\n/, "");
  try {
    const data = parseYaml(raw);
    return {
      present: true,
      valid: true,
      data,
      raw,
      content,
      fieldCount: frontMatterFieldCount(data),
      error: null,
    };
  } catch (error) {
    const line = error?.linePos?.[0]?.line ?? null;
    const column = error?.linePos?.[0]?.col ?? null;
    return {
      present: true,
      valid: false,
      data: null,
      raw,
      content,
      fieldCount: 0,
      error: {
        message: String(error?.message || error).split("\n")[0],
        line,
        column,
      },
    };
  }
}

export function buildMarkdownHistoryMetadata(
  { source, fileName, viewMode = "split" },
  frontMatter = extractFrontMatter(source),
) {
  const dataTitle =
    frontMatter.valid &&
    frontMatter.data &&
    typeof frontMatter.data === "object" &&
    !Array.isArray(frontMatter.data)
      ? frontMatter.data.title
      : null;
  const heading = extractMarkdownHeadings(frontMatter.content)[0]?.text;
  const firstLine = frontMatter.content
    .split(/\r?\n/)
    .map((line) => line.replace(/^#{1,6}\s+/, "").trim())
    .find(Boolean);
  const title =
    (typeof dataTitle === "string" && dataTitle.trim()) ||
    heading ||
    fileName ||
    firstLine?.slice(0, 56) ||
    "未命名 Markdown";
  const stats = markdownStats(frontMatter.content);
  const modeLabel = { split: "分屏", editor: "编辑", preview: "预览" }[viewMode] || "分屏";
  const frontMatterLabel = frontMatter.present
    ? frontMatter.valid
      ? ` · ${frontMatter.fieldCount} 个元数据字段`
      : " · YAML 有误"
    : "";

  return {
    title,
    summary: `${stats.lines} 行 · ${stats.words} 词 · ${modeLabel}${frontMatterLabel}`,
  };
}

export const SAMPLE_MARKDOWN = `---
title: Markdown Preview
description: A local-first Markdown editor with live GFM rendering.
date: 2026-11-27
author:
  name: AITools
  url: https://aitool.zhaoweiguo.com/
tags:
  - markdown
  - preview
  - gfm
draft: false
---

# Markdown Preview

在左侧写 Markdown，右侧会实时渲染。

## 支持的能力

- 标题、段落与 **强调**
- [链接](https://www.markdownguide.org/)
- \`行内代码\` 与代码块
- 表格、任务列表和删除线

> Markdown 内容仅在当前浏览器处理。

## 任务清单

- [x] 实时预览
- [x] 文件上传
- [ ] 继续添加更多内容

## 代码示例

\`\`\`js
const tools = ["atif-view", "json-view", "markdown-view"];
console.log(tools.join(" / "));
\`\`\`

## 表格

| 工具 | 状态 |
| --- | --- |
| ATIF轨迹 | Ready |
| JSON View | Ready |
| Markdown View | Ready |
`;
