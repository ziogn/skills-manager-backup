/**
 * 内容块解析：url / 断言 / 前置后置操作 / 围栏代码块 / DSL 语句。
 * 从 flow.mjs 抽出，避免 flow ↔ doc 互相 import（doc 的接口文档段也用这些块）。
 */
import { TestFileError } from "./errors.mjs";
import { contentLines, stripBackticks, findTopLevel, unquote } from "./text.mjs";
import { buildExpression } from "../dsl.mjs";

export function parseCodeBlock(node, lines, file, sectionName) {
  const content = contentLines(node, lines);
  let inFence = false;
  let marker = null;
  let startLine = null;
  const buffer = [];
  for (const { text, line } of content) {
    const trimmed = text.trim();
    const fence = /^(`{3,}|~{3,})(.*)$/.exec(trimmed);
    if (!inFence) {
      if (fence) {
        inFence = true;
        marker = fence[1][0];
        startLine = line;
        continue;
      }
      if (trimmed === "无" || trimmed === "-") return null;
      if (trimmed) {
        throw new TestFileError(`「${sectionName}」必须用围栏代码块（\`\`\`）给出，或写「无」`, {
          file,
          line,
        });
      }
      continue;
    }
    if (fence && fence[1][0] === marker) {
      return { text: buffer.join("\n"), line: startLine };
    }
    buffer.push(text);
  }
  if (inFence) {
    throw new TestFileError(`「${sectionName}」的代码块没有闭合`, { file, line: startLine });
  }
  return null;
}

export function parseUrl(node, lines, file) {
  const content = contentLines(node, lines).filter((line) => line.text.trim() !== "");
  if (content.length === 0) {
    throw new TestFileError("「url」段缺少 URL", { file, line: node.line });
  }
  if (content.length > 1) {
    throw new TestFileError("「url」段只能写一行（可带 HTTP 方法前缀）", { file, line: content[1].line });
  }
  const raw = content[0].text.trim();
  const match = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+(.+)$/i.exec(raw);
  if (match) {
    const url = match[2].trim();
    if (!url) throw new TestFileError("「url」段缺少 URL", { file, line: content[0].line });
    return { method: match[1].toUpperCase(), raw: url, line: content[0].line };
  }
  return { method: null, raw, line: content[0].line };
}

export function parseAssertions(node, lines, file, options = {}) {
  const content = contentLines(node, lines);
  const items = [];
  let current = null;
  for (const { text, line } of content) {
    const trimmed = text.trim();
    if (!trimmed) continue;
    if (options.allowEmpty && items.length === 0 && !current && (trimmed === "无" || trimmed === "-")) {
      return [];
    }
    const match = /^(\d+)\.\s+(.*)$/.exec(trimmed);
    if (match) {
      if (current) items.push(current);
      current = { number: Number(match[1]), text: stripBackticks(match[2].trim()), line };
      continue;
    }
    if (current && /^\s+/.test(text)) {
      current.text += ` ${stripBackticks(trimmed)}`;
      continue;
    }
    throw new TestFileError(
      `「断言」必须是有序列表，每行形如「1. assert ...」，实际是「${trimmed}」`,
      { file, line },
    );
  }
  if (current) items.push(current);
  if (items.length === 0) {
    if (options.allowEmpty) return [];
    throw new TestFileError("「断言」至少需要一条断言", { file, line: node.line });
  }
  items.forEach((item, index) => {
    if (item.number !== index + 1) {
      throw new TestFileError(
        `断言序号必须从 1 连续递增：第 ${index + 1} 条应为「${index + 1}. ...」`,
        { file, line: item.line },
      );
    }
    item.statement = parseStatement(item.text, { file, line: item.line });
    if (item.statement.kind !== "assert") {
      throw new TestFileError("「断言」只能使用 assert 语句，不能使用 => 赋值", { file, line: item.line });
    }
  });
  return items;
}

export function parseOps(node, lines, file, sectionName, options = {}) {
  const level = options.level ?? 5;
  const levelLabel = level === 5 ? "五" : level === 3 ? "三" : String(level);
  const ops = [];
  for (const child of node.children) {
    if (child.level !== level) {
      throw new TestFileError(
        `「${sectionName}」下只能出现${levelLabel}级标题（断言步骤），实际出现 ${child.level} 级标题「${child.text}」`,
        { file, line: child.line },
      );
    }
    const match = /^(\d+)\.\s+(.+)$/.exec(child.text);
    if (!match) {
      throw new TestFileError(
        `「${sectionName}」下的${levelLabel}级标题必须带序号，例如「1. 请求正常」，实际是「${child.text}」`,
        { file, line: child.line },
      );
    }
    const number = Number(match[1]);
    if (number !== ops.length + 1) {
      throw new TestFileError(`「${sectionName}」${levelLabel}级标题序号必须从 1 连续递增`, { file, line: child.line });
    }
    const statements = collectStatements(child, lines, file);
    if (statements.length === 0) {
      throw new TestFileError(`「${sectionName}」的「${child.text}」缺少 DSL 内容`, {
        file,
        line: child.line,
      });
    }
    ops.push({ number, title: match[2].trim(), statements, line: child.line, endLine: child.endLine });
  }
  if (ops.length === 0) {
    const first = contentLines(node, lines).find(({ text }) => text.trim() !== "");
    if (first && (first.text.trim() === "无" || first.text.trim() === "-")) return [];
    if (first) {
      throw new TestFileError(
        `「${sectionName}」下缺少${levelLabel}级标题（断言步骤），正文不能直接写 DSL；请写成「${"#".repeat(level)} 1. 步骤名」`,
        { file, line: first.line },
      );
    }
  }
  return ops;
}

export function collectStatements(node, lines, file) {
  const out = [];
  let inFence = false;
  for (let i = node.line + 1; i <= node.endLine; i += 1) {
    const raw = lines[i];
    const trimmed = raw.trim();
    if (/^(\`\`\`|~~~)/.test(trimmed)) {
      inFence = !inFence;
      continue;
    }
    if (!trimmed) continue;
    const text = inFence ? trimmed : stripBackticks(trimmed);
    if (!text) continue;
    out.push({ text, line: i, statement: parseStatement(text, { file, line: i }) });
  }
  return out;
}

export function parseStatement(text, { file = null, line = null } = {}) {
  const trimmed = String(text).trim();
  if (!trimmed) throw new TestFileError("DSL 语句为空", { file, line });
  if (/^assert\b/.test(trimmed)) {
    const comma = findTopLevel(trimmed, (source, index) => source[index] === ",");
    if (comma < 0) {
      throw new TestFileError("断言缺少错误消息提示语，格式：assert 表达式, 消息", { file, line });
    }
    const expr = trimmed.slice("assert".length, comma).trim();
    const message = unquote(trimmed.slice(comma + 1).trim());
    if (!expr) throw new TestFileError("assert 缺少布尔表达式", { file, line });
    if (!message) throw new TestFileError("assert 缺少错误消息提示语", { file, line });
    compileExpression(expr, { file, line });
    return { kind: "assert", expr, message, source: trimmed };
  }
  const arrow = findTopLevel(trimmed, (source, index) => source.startsWith("=>", index));
  if (arrow >= 0) {
    const expr = trimmed.slice(0, arrow).trim();
    const target = trimmed.slice(arrow + 2).trim();
    if (!expr) throw new TestFileError("赋值语句缺少左侧表达式", { file, line });
    if (!/^param(\.[\w$\u4e00-\u9fa5]+)+$/.test(target)) {
      throw new TestFileError(`赋值目标必须是 param.xxx，实际是「${target}」`, { file, line });
    }
    compileExpression(expr, { file, line });
    return { kind: "assign", expr, target, source: trimmed };
  }
  throw new TestFileError(
    `无法识别的 DSL 语句「${trimmed}」，只支持「assert 表达式, 消息」与「表达式 => param.xxx」`,
    { file, line },
  );
}

export function compileExpression(expr, { file, line }) {
  try {
    buildExpression(expr);
  } catch (err) {
    throw new TestFileError(`表达式语法错误：${expr}（${err.message}）`, { file, line });
  }
}
