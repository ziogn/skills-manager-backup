import path from "node:path";
import { API_DOC_SECTION_NAMES, PARAM_TABLE_HEADER, TYPE_ALIASES } from "./sections.mjs";
import { TestFileError } from "./errors.mjs";
import { parseCodeBlock, parseUrl, parseAssertions, parseOps } from "./flow.mjs";
import { stripComments, collectHeadings, buildTree, contentLines, splitTableRow, normalizeHeading } from "./text.mjs";

export function parseApiDoc(text, filePath) {
  const file = filePath ? path.resolve(filePath) : null;
  const rawLines = String(text).replace(/\r\n?/g, "\n").split("\n");
  const lines = stripComments(rawLines);
  const headings = collectHeadings(lines);

  if (headings.length === 0) {
    throw new TestFileError(
      `接口文档没有任何标题；至少需要一级标题（接口描述）与 ${API_DOC_SECTION_NAMES.length} 个二级标题`,
      { file },
    );
  }
  if (headings[0].level !== 1) {
    throw new TestFileError("接口文档必须以一级标题（# 接口描述）开头", { file, line: headings[0].line });
  }
  const h1s = headings.filter((heading) => heading.level === 1);
  if (h1s.length > 1) {
    throw new TestFileError(`一级标题只能有一个，实际有 ${h1s.length} 个`, { file, line: h1s[1].line });
  }
  const h1 = h1s[0];

  const tree = buildTree(headings, lines.length);
  const h1Node = tree.children[0];
  const h2s = h1Node.children;
  for (const child of h2s) {
    if (child.level !== 2) {
      throw new TestFileError(`二级标题之前出现了 ${child.level} 级标题「${child.text}」`, {
        file,
        line: child.line,
      });
    }
  }

  const canonicalNames = h2s.map((node) => {
    const hit = API_DOC_SECTION_NAMES.find((name) => normalizeHeading(name) === normalizeHeading(node.text));
    return hit || null;
  });
  const unknown = h2s.filter((node, index) => canonicalNames[index] === null);
  if (unknown.length > 0) {
    throw new TestFileError(
      `接口文档出现未知的二级标题「${unknown[0].text}」，可用：${API_DOC_SECTION_NAMES.join("、")}`,
      { file, line: unknown[0].line },
    );
  }
  if (h2s.length !== API_DOC_SECTION_NAMES.length) {
    const missing = API_DOC_SECTION_NAMES.filter((name) => !canonicalNames.includes(name));
    const detail = missing.length > 0 ? `缺少「${missing.join("」「")}」` : `实际有 ${h2s.length} 个`;
    throw new TestFileError(
      `接口文档的二级标题必须依次为「${API_DOC_SECTION_NAMES.join("」「")}」，${detail}`,
      { file, line: h2s[0] ? h2s[0].line : h1.line },
    );
  }
  for (let index = 0; index < API_DOC_SECTION_NAMES.length; index += 1) {
    if (canonicalNames[index] !== API_DOC_SECTION_NAMES[index]) {
      throw new TestFileError(
        `接口文档的二级标题顺序错误：第 ${index + 1} 个应为「${API_DOC_SECTION_NAMES[index]}」，实际是「${h2s[index].text}」`,
        { file, line: h2s[index].line },
      );
    }
  }

  const byName = new Map(canonicalNames.map((name, index) => [name, h2s[index]]));
  const form = parseParamTable(byName.get("param 参数"), lines, file, "param 参数");
  const body = parseParamTable(byName.get("请求体参数"), lines, file, "请求体参数");
  if (form.length > 0 && body.length > 0) {
    throw new TestFileError(
      "「param 参数」与「请求体参数」不能同时使用：param 参数按 application/x-www-form-urlencoded 发送，请求体参数按 JSON 发送",
      { file, line: byName.get("请求体参数").line },
    );
  }

  return {
    file,
    title: h1.text,
    titleLine: h1.line,
    url: parseUrl(byName.get("url"), lines, file),
    headers: parseParamTable(byName.get("请求头参数"), lines, file, "请求头参数"),
    pathParams: parseParamTable(byName.get("path 参数"), lines, file, "path 参数"),
    query: parseParamTable(byName.get("query 参数"), lines, file, "query 参数"),
    form,
    body,
    responseSchema: parseParamTable(byName.get("响应体结构"), lines, file, "响应体结构"),
    responseExample: parseCodeBlock(byName.get("响应体示例"), lines, file, "响应体示例"),
    assertions: parseAssertions(byName.get("断言"), lines, file, { allowEmpty: true }),
    preOps: parseOps(byName.get("前置操作"), lines, file, "前置操作", { level: 3 }),
    postOps: parseOps(byName.get("后置操作"), lines, file, "后置操作", { level: 3 }),
    sections: Object.fromEntries(h2s.map((node) => [node.text, { line: node.line, endLine: node.endLine }])),
    sectionRanges: Object.fromEntries(
      h2s.map((node, index) => [canonicalNames[index], { line: node.line, endLine: node.endLine }]),
    ),
  };
}

/** 四级标题的规范名 → 行区间，供增量更新定位章节。 */

export function parseParamTable(node, lines, file, sectionName) {
  if (!node) return [];
  const content = contentLines(node, lines);
  let index = 0;
  while (index < content.length && content[index].text.trim() === "") index += 1;
  if (index >= content.length) return [];
  const first = content[index].text.trim();
  if (first === "无" || first === "-") return [];
  if (!first.startsWith("|")) {
    throw new TestFileError(
      `「${sectionName}」必须用表格描述，表头为：${PARAM_TABLE_HEADER.join(" | ")}`,
      { file, line: content[index].line },
    );
  }
  const header = splitTableRow(first);
  if (
    header.length !== PARAM_TABLE_HEADER.length ||
    header.some((cell, cellIndex) => cell !== PARAM_TABLE_HEADER[cellIndex])
  ) {
    throw new TestFileError(
      `「${sectionName}」表头必须是「${PARAM_TABLE_HEADER.join(" | ")}」，实际是「${header.join(" | ")}」`,
      { file, line: content[index].line },
    );
  }
  const separator = content[index + 1];
  if (!separator || !/^\|[\s:|-]+\|$/.test(separator.text.trim())) {
    throw new TestFileError(
      `「${sectionName}」表格缺少分隔行（| - | - | - | - | - |）`,
      { file, line: content[index].line },
    );
  }
  const rows = [];
  for (let i = index + 2; i < content.length; i += 1) {
    const text = content[i].text.trim();
    if (!text) continue;
    if (!text.startsWith("|")) {
      throw new TestFileError(`「${sectionName}」表格行必须以 | 开头`, { file, line: content[i].line });
    }
    const cells = splitTableRow(text);
    if (cells.length !== PARAM_TABLE_HEADER.length) {
      throw new TestFileError(
        `「${sectionName}」表格行必须有 ${PARAM_TABLE_HEADER.length} 列，实际 ${cells.length} 列`,
        { file, line: content[i].line },
      );
    }
    if (cells.every((cell) => cell === "-" || cell === "")) continue;
    rows.push({
      name: cells[0],
      type: parseParamType(cells[1], file, content[i].line),
      required: parseRequired(cells[2], file, content[i].line),
      description: cells[3],
      example: cells[4],
      line: content[i].line,
      file,
    });
  }
  return rows;
}

function normalizeParamType(value) {
  return TYPE_ALIASES.get(String(value).trim().toLowerCase()) || null;
}

/** 把「是否必填」归一成布尔值；无法识别时返回 null。 */

function normalizeRequired(value) {
  const key = String(value).trim().toLowerCase();
  if (["是", "true", "yes", "y", "required", "必填"].includes(key)) return true;
  if (["否", "false", "no", "n", "optional", "选填", "非必填"].includes(key)) return false;
  return null;
}

export function parseParamType(value, file, line) {
  const type = normalizeParamType(value);
  if (!type) {
    throw new TestFileError(
      `未知的参数类型「${value}」，可用：string、number、integer、boolean、object、array、null、file、enum`,
      { file, line },
    );
  }
  return type;
}

export function parseRequired(value, file, line) {
  const required = normalizeRequired(value);
  if (required === null) {
    throw new TestFileError(`「是否必填」只能是 是/否，实际是「${value}」`, { file, line });
  }
  return required;
}
