import path from "node:path";
import { SECTION_NAMES, STEP_SECTION_NAMES, CONDITION_STEP_SECTION_NAMES, DOC_OVERLAY_SECTION_NAMES, DOC_OVERRIDE_SECTION_NAMES, STEP_SECTION_ALIASES } from "./sections.mjs";
import { TestFileError } from "./errors.mjs";
import { parseCodeBlock, parseUrl, parseAssertions, parseOps, collectStatements, parseStatement, compileExpression } from "./blocks.mjs";
import { parseParamTable } from "./doc.mjs";
import { stripComments, collectHeadings, buildTree, contentLines, normalizeHeading, stripBackticks, findTopLevel } from "./text.mjs";

export function parseTestFile(text, filePath, options = {}) {
  const file = filePath ? path.resolve(filePath) : null;
  const rawLines = String(text).replace(/\r\n?/g, "\n").split("\n");
  const lines = stripComments(rawLines);
  const headings = collectHeadings(lines);

  if (headings.length === 0) {
    throw new TestFileError(
      "文件没有任何标题；至少需要一级标题和「公共参数声明」「前置条件」「测试流程」三个二级标题",
      { file },
    );
  }
  if (headings[0].level !== 1) {
    throw new TestFileError("文件必须以一级标题（# 流程名称）开头", { file, line: headings[0].line });
  }
  const h1s = headings.filter((heading) => heading.level === 1);
  if (h1s.length > 1) {
    throw new TestFileError(`一级标题只能有一个，实际有 ${h1s.length} 个`, { file, line: h1s[1].line });
  }
  const h1 = h1s[0];
  const stem = file ? path.basename(file, path.extname(file)) : null;
  if (options.requireTitleMatch !== false && stem && h1.text !== stem) {
    throw new TestFileError(`一级标题「${h1.text}」必须与文件名「${stem}」同名`, { file, line: h1.line });
  }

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

  const names = h2s.map((node) => node.text);
  if (h2s.length !== SECTION_NAMES.length) {
    const missing = SECTION_NAMES.filter((name) => !names.includes(name));
    const extra = names.filter((name) => !SECTION_NAMES.includes(name));
    const detail = [];
    if (missing.length > 0) detail.push(`缺少「${missing.join("」「")}」`);
    if (extra.length > 0) detail.push(`多余「${extra.join("」「")}」`);
    throw new TestFileError(
      `二级标题必须依次为「${SECTION_NAMES.join("」「")}」，实际${detail.join("，") || `有 ${h2s.length} 个`}`,
      { file, line: h2s[0] ? h2s[0].line : h1.line },
    );
  }
  for (let i = 0; i < SECTION_NAMES.length; i += 1) {
    if (h2s[i].text !== SECTION_NAMES[i]) {
      throw new TestFileError(
        `二级标题顺序错误：第 ${i + 1} 个应为「${SECTION_NAMES[i]}」，实际是「${h2s[i].text}」`,
        { file, line: h2s[i].line },
      );
    }
  }

  const paramsNode = h2s[0];
  if (paramsNode.children.length > 0) {
    throw new TestFileError("「公共参数声明」下不应出现子标题", { file, line: paramsNode.children[0].line });
  }
  const paramsRefs = [];
  for (let i = paramsNode.line + 1; i <= paramsNode.endLine; i += 1) {
    const match = /^\s*>\s*(.+?)\s*$/.exec(lines[i]);
    if (match) paramsRefs.push({ value: stripBackticks(match[1].trim()), line: i });
  }
  if (paramsRefs.length === 0) {
    throw new TestFileError("「公共参数声明」缺少 JSON 文件引用，写法：> ./params.json", {
      file,
      line: paramsNode.line,
    });
  }
  if (paramsRefs.length > 1) {
    throw new TestFileError(`「公共参数声明」只可引用一个 JSON 文件，实际有 ${paramsRefs.length} 个`, {
      file,
      line: paramsRefs[1].line,
    });
  }
  const paramsRef = paramsRefs[0].value;
  if (!/\.json$/i.test(paramsRef)) {
    throw new TestFileError(`公共参数必须引用 .json 文件，实际是「${paramsRef}」`, {
      file,
      line: paramsRefs[0].line,
    });
  }

  const preNode = h2s[1];
  const preSteps = [];
  for (const child of preNode.children) {
    if (child.level !== 3) {
      throw new TestFileError(
        `「前置条件」下只能出现三级标题（接口步骤或条件步骤），实际出现 ${child.level} 级标题「${child.text}」`,
        { file, line: child.line },
      );
    }
    preSteps.push(parseStep(child, preSteps.length + 1, lines, file, "前置条件"));
  }
  validateBranches(preSteps, "前置条件", file);
  const preFileRefs = [];
  const covered = new Set();
  for (const step of preSteps) {
    for (let i = step.line; i <= step.endLine; i += 1) covered.add(i);
  }
  for (let i = preNode.line + 1; i <= preNode.endLine; i += 1) {
    if (covered.has(i)) continue;
    const match = /^\s*>\s*(.+?)\s*$/.exec(lines[i]);
    if (!match) continue;
    const value = stripBackticks(match[1].trim());
    if (!/\.md$/i.test(value)) {
      throw new TestFileError(`「前置条件」引用必须是 .md 文件，实际是「${value}」`, { file, line: i });
    }
    preFileRefs.push({ value, line: i });
  }

  const flowNode = h2s[2];
  const steps = [];
  for (const child of flowNode.children) {
    if (child.level !== 3) {
      throw new TestFileError(
        `「测试流程」下只能出现三级标题（接口步骤或条件步骤），实际出现 ${child.level} 级标题「${child.text}」`,
        { file, line: child.line },
      );
    }
    steps.push(parseStep(child, steps.length + 1, lines, file, "测试流程"));
  }
  validateBranches(steps, "测试流程", file);
  if (steps.length === 0) {
    throw new TestFileError("「测试流程」下至少需要一个三级标题（接口步骤或条件步骤）", {
      file,
      line: flowNode.line,
    });
  }

  return {
    file,
    title: h1.text,
    titleLine: h1.line,
    paramsRef,
    preconditions: { fileRefs: preFileRefs, steps: preSteps },
    steps,
    sections: {
      params: { line: paramsNode.line, endLine: paramsNode.endLine },
      pre: { line: preNode.line, endLine: preNode.endLine },
      flow: { line: flowNode.line, endLine: flowNode.endLine },
    },
  };
}

/**
 * 解析单个接口文档（一个文件一个接口）。
 * 与 parseTestFile 的区别：H1 只作接口描述、不与文件名绑定；二级标题固定 11 段且顺序固定。
 */

function sectionRangesOf(sectionNodes) {
  const out = {};
  for (const { canonical, node } of sectionNodes) {
    out[canonical] = { line: node.line, endLine: node.endLine };
  }
  return out;
}

/** 读取「响应体示例」里的第一个围栏代码块；写「无」表示没有示例。 */

function parseStep(node, expectedNumber, lines, file, sectionLabel) {
  const match = /^(\d+)\.\s+(.+)$/.exec(node.text);
  if (!match) {
    throw new TestFileError(
      `「${sectionLabel}」下的三级标题必须带序号，例如「1. 登录」，实际是「${node.text}」`,
      { file, line: node.line },
    );
  }
  const number = Number(match[1]);
  if (number !== expectedNumber) {
    throw new TestFileError(
      `「${sectionLabel}」三级标题序号必须从 1 连续递增：第 ${expectedNumber} 个应为「${expectedNumber}. ...」，实际是「${node.text}」`,
      { file, line: node.line },
    );
  }
  const name = match[2].trim();

  // 步骤引用接口文档：三级标题与第一个四级标题之间的 `> xxx.md` 行。
  const headerEnd = node.children.length > 0 ? node.children[0].line : node.endLine + 1;
  const docRefs = [];
  for (let index = node.line + 1; index < headerEnd; index += 1) {
    const refMatch = /^\s*>\s*(.+?)\s*$/.exec(lines[index]);
    if (!refMatch) continue;
    const value = refMatch[1].replace(/^`|`$/g, "").trim();
    if (!/\.md$/i.test(value)) {
      throw new TestFileError(
        `步骤引用必须是 .md 文件，实际是「${value}」；写法：> 添加用户-api-student-add-post.md（相对 apiPath）或 > ./local.md（相对本文件）`,
        { file, line: index },
      );
    }
    docRefs.push({ value, line: index, file });
  }
  if (docRefs.length > 1) {
    throw new TestFileError(`一个步骤只能引用一个接口文档，实际有 ${docRefs.length} 个`, {
      file,
      line: docRefs[1].line,
    });
  }
  const docRef = docRefs[0] || null;

  const sections = new Map();
  const sectionNodes = [];
  for (const child of node.children) {
    if (child.level !== 4) {
      throw new TestFileError(
        `步骤「${node.text}」下只能出现四级标题，实际出现 ${child.level} 级标题「${child.text}」`,
        { file, line: child.line },
      );
    }
    const canonical = STEP_SECTION_ALIASES.get(normalizeHeading(child.text));
    if (!canonical) {
      throw new TestFileError(
        `未知的四级标题「${child.text}」，可用：${STEP_SECTION_NAMES.join("、")}、条件`,
        { file, line: child.line },
      );
    }
    if (sections.has(canonical)) {
      throw new TestFileError(`四级标题「${canonical}」重复出现`, { file, line: child.line });
    }
    sections.set(canonical, child);
    sectionNodes.push({ canonical, node: child });
  }

  if (sections.has("条件") && sections.has("url")) {
    throw new TestFileError("接口步骤不能写「条件」；条件步骤请只写「所属条件分支」「条件」", {
      file,
      line: sections.get("条件").line,
    });
  }

  const kind = sections.has("条件") ? "condition" : "interface";
  if (kind === "condition") {
    if (docRef) {
      throw new TestFileError("条件步骤不能引用接口文档：条件步骤只做判断，不发请求", {
        file,
        line: docRef.line,
      });
    }
    for (const { canonical, node: child } of sectionNodes) {
      if (!CONDITION_STEP_SECTION_NAMES.includes(canonical)) {
        throw new TestFileError(
          `条件步骤只能写「所属条件分支」「条件」，不能写「${canonical}」`,
          { file, line: child.line },
        );
      }
    }
    let lastIndex = -1;
    for (const { canonical, node: child } of sectionNodes) {
      const index = CONDITION_STEP_SECTION_NAMES.indexOf(canonical);
      if (index < lastIndex) {
        throw new TestFileError(
          `四级标题顺序错误：「${canonical}」应出现在「${CONDITION_STEP_SECTION_NAMES[lastIndex]}」之后`,
          { file, line: child.line },
        );
      }
      lastIndex = index;
    }
  } else {
    for (const { canonical, node: child } of sectionNodes) {
      if (
        docRef &&
        canonical !== "所属条件分支" &&
        !DOC_OVERLAY_SECTION_NAMES.includes(canonical) &&
        !DOC_OVERRIDE_SECTION_NAMES.includes(canonical)
      ) {
        throw new TestFileError(
          "引用接口文档的步骤不能再声明「url」：url 只能来自文档；其余参数段可按参数名覆盖，断言/前置操作/后置操作可叠加",
          { file, line: child.line },
        );
      }
    }
    let lastIndex = -1;
    for (const { canonical, node: child } of sectionNodes) {
      const index = STEP_SECTION_NAMES.indexOf(canonical);
      if (index < lastIndex) {
        throw new TestFileError(
          `四级标题顺序错误：「${canonical}」应出现在「${STEP_SECTION_NAMES[lastIndex]}」之后`,
          { file, line: child.line },
        );
      }
      lastIndex = index;
    }
    if (!docRef) {
      if (!sections.has("url")) {
        throw new TestFileError(`接口步骤「${node.text}」缺少「#### url」`, { file, line: node.line });
      }
      if (!sections.has("断言")) {
        throw new TestFileError(`接口步骤「${node.text}」缺少「#### 断言」`, { file, line: node.line });
      }
    }
  }

  const branch = sections.has("所属条件分支")
    ? parseBranch(sections.get("所属条件分支"), lines, file)
    : [];

  if (kind === "condition") {
    return {
      kind,
      number,
      name,
      line: node.line,
      endLine: node.endLine,
      sectionRanges: sectionRangesOf(sectionNodes),
      docRef: null,
      branch,
      conditions: parseConditions(sections.get("条件"), lines, file),
      url: null,
      headers: [],
      pathParams: [],
      query: [],
      form: [],
      body: [],
      overrides: null,
      assertions: [],
      preOps: [],
      postOps: [],
    };
  }

  // 引用文档的步骤：参数段按参数名覆盖文档里的同名行，行内 file 指向流程文件。
  const overrides = docRef
    ? {
        headers: parseParamTable(sections.get("请求头参数"), lines, file, "请求头参数"),
        pathParams: parseParamTable(sections.get("path 参数"), lines, file, "path 参数"),
        query: parseParamTable(sections.get("query 参数"), lines, file, "query 参数"),
        form: parseParamTable(sections.get("param 参数"), lines, file, "param 参数"),
        body: parseParamTable(sections.get("请求体参数"), lines, file, "请求体参数"),
      }
    : null;
  if (overrides && overrides.form.length > 0 && overrides.body.length > 0) {
    throw new TestFileError(
      "覆盖段「param 参数」与「请求体参数」不能同时使用：param 参数按表单发送，请求体参数按 JSON 发送",
      { file, line: sections.get("请求体参数").line },
    );
  }

  return {
    kind,
    number,
    name,
    line: node.line,
    endLine: node.endLine,
    sectionRanges: sectionRangesOf(sectionNodes),
    docRef,
    branch,
    conditions: [],
    url: docRef ? null : parseUrl(sections.get("url"), lines, file),
    headers: docRef ? [] : parseParamTable(sections.get("请求头参数"), lines, file, "请求头参数"),
    pathParams: docRef ? [] : parseParamTable(sections.get("path 参数"), lines, file, "path 参数"),
    query: docRef ? [] : parseParamTable(sections.get("query 参数"), lines, file, "query 参数"),
    form: docRef ? [] : parseParamTable(sections.get("param 参数"), lines, file, "param 参数"),
    body: docRef ? [] : parseParamTable(sections.get("请求体参数"), lines, file, "请求体参数"),
    overrides,
    assertions: sections.has("断言") ? parseAssertions(sections.get("断言"), lines, file) : [],
    preOps: sections.has("前置操作") ? parseOps(sections.get("前置操作"), lines, file, "前置操作") : [],
    postOps: sections.has("后置操作") ? parseOps(sections.get("后置操作"), lines, file, "后置操作") : [],
  };
}

/**
 * 解析「所属条件分支」：每行「条件步骤序号:true/false」，多行表示同时满足（AND）。
 * 写「无」或「-」表示不限制。
 */

function parseBranch(node, lines, file) {
  const refs = [];
  const seen = new Set();
  for (const { text, line } of contentLines(node, lines)) {
    const trimmed = text.trim();
    if (!trimmed || trimmed === "无" || trimmed === "-") continue;
    const match = /^(?:[-*]\s*)?(\d+)\s*[:：]\s*(true|false|是|否|真|假)$/i.exec(trimmed);
    if (!match) {
      throw new TestFileError(
        `「所属条件分支」每行必须是「条件步骤序号:true」或「条件步骤序号:false」，实际是「${trimmed}」`,
        { file, line },
      );
    }
    const number = Number(match[1]);
    if (seen.has(number)) {
      throw new TestFileError(`「所属条件分支」重复引用条件步骤 ${number}`, { file, line });
    }
    seen.add(number);
    const value = match[2].toLowerCase();
    refs.push({ number, expected: value === "true" || value === "是" || value === "真", line });
  }
  return refs;
}

/**
 * 解析「条件」段：有序列表，每行是布尔表达式，或 assert 表达式, 消息。
 * 全部为真 → 条件成立；任一为假 → 条件不成立；求值报错 → 步骤失败。
 */

function parseConditions(node, lines, file) {
  const items = [];
  let current = null;
  for (const { text, line } of contentLines(node, lines)) {
    const trimmed = text.trim();
    if (!trimmed) continue;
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
      `「条件」必须是有序列表，每行形如「1. 表达式」或「1. assert 表达式, 消息」，实际是「${trimmed}」`,
      { file, line },
    );
  }
  if (current) items.push(current);
  if (items.length === 0) {
    throw new TestFileError("「条件」至少需要一条条件", { file, line: node.line });
  }
  items.forEach((item, index) => {
    if (item.number !== index + 1) {
      throw new TestFileError(
        `条件序号必须从 1 连续递增：第 ${index + 1} 条应为「${index + 1}. ...」`,
        { file, line: item.line },
      );
    }
    item.statement = parseConditionStatement(item.text, { file, line: item.line });
  });
  return items;
}

function parseConditionStatement(text, { file, line }) {
  const trimmed = String(text).trim();
  if (/^assert\b/.test(trimmed)) {
    const statement = parseStatement(trimmed, { file, line });
    return { kind: "assert", expr: statement.expr, message: statement.message, source: trimmed };
  }
  const arrow = findTopLevel(trimmed, (source, index) => source.startsWith("=>", index));
  if (arrow >= 0) {
    throw new TestFileError("「条件」只做判断，不能使用 => 赋值", { file, line });
  }
  compileExpression(trimmed, { file, line });
  return { kind: "expr", expr: trimmed, message: "", source: trimmed };
}

/** 校验「所属条件分支」只引用本章节内序号更小的条件步骤。 */

function validateBranches(steps, sectionLabel, file) {
  const byNumber = new Map(steps.map((step) => [step.number, step]));
  for (const step of steps) {
    for (const ref of step.branch || []) {
      if (ref.number >= step.number) {
        throw new TestFileError(
          `「${sectionLabel}」第 ${step.number} 步的「所属条件分支」只能引用前面的条件步骤，不能引用第 ${ref.number} 步`,
          { file, line: ref.line },
        );
      }
      const target = byNumber.get(ref.number);
      if (!target) {
        throw new TestFileError(
          `「${sectionLabel}」第 ${step.number} 步的「所属条件分支」引用了不存在的第 ${ref.number} 步`,
          { file, line: ref.line },
        );
      }
      if (target.kind !== "condition") {
        throw new TestFileError(
          `「${sectionLabel}」第 ${step.number} 步的「所属条件分支」只能引用条件步骤，第 ${ref.number} 步是接口步骤`,
          { file, line: ref.line },
        );
      }
    }
  }
}

/**
 * 解析一条 DSL 语句：assert 表达式, 消息 或 表达式 => param.xxx。
 */

export { parseCodeBlock, parseUrl, parseAssertions, parseOps, collectStatements, parseStatement, compileExpression };
