import path from "node:path";

/**
 * Markdown 测试文件解析器。
 * 只解析 zapi 约定的章节结构，不做通用 Markdown 解析。
 */

export class TestFileError extends Error {
  constructor(message, { file = null, line = null } = {}) {
    super(message);
    this.name = "TestFileError";
    this.file = file;
    this.line = line;
  }

  format() {
    const parts = [];
    if (this.file) parts.push(this.file);
    if (this.line != null) parts.push(`第 ${this.line + 1} 行`);
    return parts.length > 0 ? `${parts.join(" ")}：${this.message}` : this.message;
  }
}

export const SECTION_NAMES = ["公共参数声明", "前置条件", "测试流程"];

export const STEP_SECTION_NAMES = [
  "所属条件分支",
  "url",
  "请求头参数",
  "path 参数",
  "query 参数",
  "param 参数",
  "请求体参数",
  "断言",
  "前置操作",
  "后置操作",
];

/** 条件步骤只允许这两个四级标题；「条件」段写判断用的 DSL。 */
export const CONDITION_STEP_SECTION_NAMES = ["所属条件分支", "条件"];

export const API_DOC_SECTION_NAMES = [
  "url",
  "请求头参数",
  "path 参数",
  "query 参数",
  "param 参数",
  "请求体参数",
  "响应体结构",
  "响应体示例",
  "断言",
  "前置操作",
  "后置操作",
];

/** 引用接口文档的步骤里，允许叠加的段（其余接口段以文档为准）。 */
export const DOC_OVERLAY_SECTION_NAMES = ["断言", "前置操作", "后置操作"];

/** 引用接口文档的步骤里，允许按参数名覆盖文档的段；`url` 不在其中，只能来自文档。 */
export const DOC_OVERRIDE_SECTION_NAMES = [
  "请求头参数",
  "path 参数",
  "query 参数",
  "param 参数",
  "请求体参数",
];

export const PARAM_TABLE_HEADER = ["参数名", "参数类型", "是否必填", "参数描述", "参数示例"];

const STEP_SECTION_ALIASES = new Map([
  ["所属条件分支", "所属条件分支"],
  ["条件", "条件"],
  ["url", "url"],
  ["请求头参数", "请求头参数"],
  ["path参数", "path 参数"],
  ["query参数", "query 参数"],
  ["param参数", "param 参数"],
  ["请求体参数", "请求体参数"],
  ["断言", "断言"],
  ["前置操作", "前置操作"],
  ["后置操作", "后置操作"],
]);

const TYPE_ALIASES = new Map([
  ["string", "string"],
  ["字符串", "string"],
  ["str", "string"],
  ["text", "string"],
  ["number", "number"],
  ["数字", "number"],
  ["float", "number"],
  ["double", "number"],
  ["integer", "integer"],
  ["int", "integer"],
  ["整数", "integer"],
  ["boolean", "boolean"],
  ["bool", "boolean"],
  ["布尔", "boolean"],
  ["object", "object"],
  ["对象", "object"],
  ["json", "object"],
  ["array", "array"],
  ["数组", "array"],
  ["list", "array"],
  ["null", "null"],
  ["空", "null"],
  ["file", "file"],
  ["文件", "file"],
  ["upload", "file"],
  ["binary", "file"],
  ["enum", "enum"],
  ["枚举", "enum"],
]);

/**
 * 解析 Markdown 测试文件。
 * @param {string} text 文件内容
 * @param {string} filePath 文件路径（用于标题同名校验与报错定位）
 * @param {{ requireTitleMatch?: boolean }} [options]
 */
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
function sectionRangesOf(sectionNodes) {
  const out = {};
  for (const { canonical, node } of sectionNodes) {
    out[canonical] = { line: node.line, endLine: node.endLine };
  }
  return out;
}

/** 读取「响应体示例」里的第一个围栏代码块；写「无」表示没有示例。 */
function parseCodeBlock(node, lines, file, sectionName) {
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

export function parseConditionStatement(text, { file, line }) {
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

function parseUrl(node, lines, file) {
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

function parseParamTable(node, lines, file, sectionName) {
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

function parseAssertions(node, lines, file, options = {}) {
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

function parseOps(node, lines, file, sectionName, options = {}) {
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

function collectStatements(node, lines, file) {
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

/**
 * 解析一条 DSL 语句：assert 表达式, 消息 或 表达式 => param.xxx。
 */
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

function compileExpression(expr, { file, line }) {
  try {
    // eslint-disable-next-line no-new-func
    new Function("response", "request", "param", "steps", `"use strict"; return (${expr});`);
  } catch (err) {
    throw new TestFileError(`表达式语法错误：${expr}（${err.message}）`, { file, line });
  }
}

function findTopLevel(text, predicate) {
  let depth = 0;
  let quote = null;
  let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quote) {
      if (escaped) {
        escaped = false;
        continue;
      }
      if (char === "\\") {
        escaped = true;
        continue;
      }
      if (char === quote) quote = null;
      continue;
    }
    if (char === "'" || char === '"' || char === "`") {
      quote = char;
      continue;
    }
    if (char === "(" || char === "[" || char === "{") {
      depth += 1;
      continue;
    }
    if (char === ")" || char === "]" || char === "}") {
      depth -= 1;
      continue;
    }
    if (depth === 0 && predicate(text, i)) return i;
  }
  return -1;
}

function stripComments(lines) {
  let inComment = false;
  return lines.map((line) => {
    let out = "";
    let i = 0;
    while (i < line.length) {
      if (inComment) {
        const end = line.indexOf("-->", i);
        if (end < 0) return out;
        inComment = false;
        i = end + 3;
      } else {
        const start = line.indexOf("<!--", i);
        if (start < 0) {
          out += line.slice(i);
          break;
        }
        out += line.slice(i, start);
        inComment = true;
        i = start + 4;
      }
    }
    return out;
  });
}

function collectHeadings(lines) {
  const headings = [];
  let fence = null;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const fenceMatch = /^\s*(```+|~~~+)/.exec(line);
    if (fenceMatch) {
      const marker = fenceMatch[1][0];
      if (!fence) fence = marker;
      else if (fence === marker) fence = null;
      continue;
    }
    if (fence) continue;
    const match = /^(#{1,6})\s+(.*?)\s*$/.exec(line);
    if (!match) continue;
    const text = match[2].replace(/\s+#+\s*$/, "").trim();
    headings.push({ level: match[1].length, text, line: i });
  }
  return headings;
}

function buildTree(headings, totalLines) {
  const root = { level: 0, text: "", line: -1, endLine: totalLines - 1, children: [] };
  const stack = [root];
  for (const heading of headings) {
    while (stack.length > 1 && stack[stack.length - 1].level >= heading.level) {
      const done = stack.pop();
      done.endLine = heading.line - 1;
    }
    const node = {
      level: heading.level,
      text: heading.text,
      line: heading.line,
      endLine: totalLines - 1,
      children: [],
    };
    stack[stack.length - 1].children.push(node);
    stack.push(node);
  }
  while (stack.length > 1) {
    const done = stack.pop();
    done.endLine = totalLines - 1;
  }
  return root;
}

function contentLines(node, lines) {
  const out = [];
  for (let i = node.line + 1; i <= node.endLine; i += 1) out.push({ text: lines[i], line: i });
  return out;
}

function splitTableRow(line) {
  let source = line.trim();
  if (source.startsWith("|")) source = source.slice(1);
  if (source.endsWith("|")) source = source.slice(0, -1);
  const cells = [];
  let current = "";
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (char === "\\" && source[i + 1] === "|") {
      current += "|";
      i += 1;
      continue;
    }
    if (char === "|") {
      cells.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }
  cells.push(current.trim());
  return cells;
}

/** 把参数类型别名归一成规范名；无法识别时返回 null。 */
export function normalizeParamType(value) {
  return TYPE_ALIASES.get(String(value).trim().toLowerCase()) || null;
}

/** 把「是否必填」归一成布尔值；无法识别时返回 null。 */
export function normalizeRequired(value) {
  const key = String(value).trim().toLowerCase();
  if (["是", "true", "yes", "y", "required", "必填"].includes(key)) return true;
  if (["否", "false", "no", "n", "optional", "选填", "非必填"].includes(key)) return false;
  return null;
}

function parseParamType(value, file, line) {
  const type = normalizeParamType(value);
  if (!type) {
    throw new TestFileError(
      `未知的参数类型「${value}」，可用：string、number、integer、boolean、object、array、null、file、enum`,
      { file, line },
    );
  }
  return type;
}

function parseRequired(value, file, line) {
  const required = normalizeRequired(value);
  if (required === null) {
    throw new TestFileError(`「是否必填」只能是 是/否，实际是「${value}」`, { file, line });
  }
  return required;
}

function normalizeHeading(text) {
  return text.replace(/\s+/g, "").toLowerCase();
}

function stripBackticks(text) {
  const trimmed = String(text).trim();
  if (trimmed.length >= 2 && trimmed.startsWith("`") && trimmed.endsWith("`")) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function unquote(text) {
  const trimmed = text.trim();
  if (trimmed.length >= 2) {
    const first = trimmed[0];
    const last = trimmed[trimmed.length - 1];
    if ((first === "'" || first === '"' || first === "`") && last === first) {
      return trimmed.slice(1, -1);
    }
  }
  return trimmed;
}
