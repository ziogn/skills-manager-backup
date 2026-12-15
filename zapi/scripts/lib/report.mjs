import fs from "node:fs/promises";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { stringifyJson, scalarText } from "./json.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(path.resolve(HERE, "../package.json"), "utf8"));
export const VERSION = pkg.version;
const DEFAULT_TEMPLATE = path.resolve(HERE, "../../templates/response.html");

const REQUIRED_PLACEHOLDERS = [
  "FLOW_TITLE",
  "SOURCE_FILE",
  "GENERATED_AT",
  "STATUS",
  "STATUS_LABEL",
  "SUMMARY_TEXT",
  "SUMMARY",
  "STEPS",
  "DATA",
  "VERSION",
];

export async function renderReport({ flow, steps, summary, generatedAt = new Date(), templatePath = DEFAULT_TEMPLATE }) {
  const template = await fs.readFile(templatePath, "utf8");
  const status = summary.failed > 0 ? "failed" : "passed";
  // 只序列化一次：侧边栏、步骤区与内嵌 JSON 都读同一份 data，加字段只改 buildReportData。
  const data = buildReportData({ flow, steps, summary, generatedAt });
  const vars = {
    FLOW_TITLE: esc(flow.ast.title),
    SOURCE_FILE: esc(flow.absPath),
    GENERATED_AT: esc(formatDateTime(generatedAt)),
    STATUS: status,
    STATUS_LABEL: status === "passed" ? "全部通过" : "存在失败",
    SUMMARY_TEXT: esc(
      `${summary.passed}/${summary.total} 通过${summary.failed > 0 ? `，${summary.failed} 失败` : ""}${
        summary.skipped > 0 ? `，${summary.skipped} 跳过` : ""
      }${
        summary.assertions && summary.assertions.total > 0
          ? `，断言 ${summary.assertions.passed}/${summary.assertions.total} 通过`
          : ""
      }`,
    ),
    SUMMARY: renderSummary(summary),
    SIDEBAR: renderSidebar(flow, data.steps, summary),
    STEPS: data.steps.map((step, index) => renderStep(step, index)).join("\n"),
    DATA: serializeData(data),
    VERSION,
  };
  return fillTemplate(template, vars);
}

/**
 * 步骤的 JSON 字段映射：报告内嵌数据（full=true）与 run --json（full=false）共用，
 * 新增字段只改这里，避免两处漂移。full=false 时省略请求/响应明细与大字段，
 * 改给 responseCode 与 failedOps 两个摘要字段。
 */
export function serializeStep(step, { full = true } = {}) {
  const data = {
    section: step.section,
    number: step.number,
    name: step.name,
    kind: step.kind || "interface",
    doc: step.doc || null,
    overrides: pickOverrides(step),
    method: step.method,
    methodInferred: Boolean(step.methodInferred),
    url: step.url,
    branch: (step.branch || []).map((ref) => ({
      number: ref.number,
      expected: Boolean(ref.expected),
    })),
    conditions: (step.conditions || []).map((item) => ({
      number: item.number,
      expr: item.expr,
      message: item.message || "",
      source: item.source || item.expr,
      passed: Boolean(item.passed),
      valueText: item.valueText ?? null,
      error: item.error || null,
    })),
    conditionResult:
      step.conditionResult === true ? true : step.conditionResult === false ? false : null,
    skippedReason: step.skippedReason || null,
    durationMs: step.durationMs,
    status: step.status,
    error: step.error || null,
    assertions: (step.assertions || []).map((item) => ({
      expr: item.expr,
      message: item.message,
      origin: item.origin || null,
      passed: Boolean(item.passed),
      error: item.error || null,
    })),
  };
  if (full) {
    data.request = step.request || null;
    data.response = step.response || null;
    data.preOps = (step.preOps || []).map(serializeOp);
    data.postOps = (step.postOps || []).map(serializeOp);
    return data;
  }
  data.responseCode = step.response ? step.response.code : null;
  data.failedOps = [...(step.preOps || []), ...(step.postOps || [])]
    .filter((op) => !op.passed)
    .map((op) => ({
      number: op.number,
      op: op.op,
      source: op.source,
      origin: op.origin || null,
      message: op.message || "",
      error: op.error || null,
    }));
  return data;
}

/**
 * 取步骤的覆盖汇总：合并后的信息可能在 overridesInfo，也可能已挂在 overrides 上；
 * 只有带 total 的对象才算汇总（parser 阶段的 overrides 是原始表格数组）。
 */
export function pickOverrides(step) {
  const info = step.overridesInfo || step.overrides;
  return info && typeof info.total === "number" ? info : null;
}

/**
 * 报告内嵌的结构化数据：report 子命令直接读它，不必解析 HTML。
 * 只保留可 JSON 序列化的字段，避免把运行时对象（如 FormData）写进报告。
 */
export function buildReportData({ flow, steps, summary, generatedAt = new Date() }) {
  return {
    version: VERSION,
    flow: flow.ast.title,
    file: flow.absPath,
    generatedAt: formatDateTime(generatedAt),
    status: summary.failed > 0 ? "failed" : "passed",
    summary,
    steps: steps.map((step) => serializeStep(step)),
  };
}

function serializeOp(op) {
  return {
    op: op.op,
    number: op.number,
    kind: op.kind,
    source: op.source,
    origin: op.origin || null,
    passed: Boolean(op.passed),
    message: op.message || "",
    error: op.error || null,
  };
}

/** JSON 放进 <script> 前转义 <、U+2028、U+2029，避免提前闭合标签或破坏解析。 */
function serializeData(data) {
  return stringifyJson(data)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export async function writeReport({ flow, steps, summary, generatedAt = new Date(), templatePath }) {
  const html = await renderReport({ flow, steps, summary, generatedAt, templatePath });
  const dir = path.join(path.dirname(flow.absPath), "response");
  await fs.mkdir(dir, { recursive: true });
  const stem = path.basename(flow.absPath, path.extname(flow.absPath));
  const stamp = formatTimestamp(generatedAt);
  let file = path.join(dir, `${stem}-${stamp}.html`);
  let suffix = 2;
  while (await exists(file)) {
    file = path.join(dir, `${stem}-${stamp}-${suffix}.html`);
    suffix += 1;
  }
  await fs.writeFile(file, html, "utf8");
  return file;
}

function fillTemplate(template, vars) {
  const seen = new Set();
  const out = template.replace(/\{\{([A-Z0-9_]+)\}\}/g, (match, key) => {
    if (!(key in vars)) throw new Error(`HTML 模板占位符 {{ ${key} }} 没有对应值`);
    seen.add(key);
    return String(vars[key]);
  });
  const missing = REQUIRED_PLACEHOLDERS.filter((key) => !seen.has(key));
  if (missing.length > 0) {
    throw new Error(`HTML 模板缺少占位符：${missing.map((key) => `{{${key}}}`).join("、")}`);
  }
  return out;
}

function formatTimestamp(date = new Date()) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

function formatDateTime(date = new Date()) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function renderSummary(summary) {
  const items = [
    { label: "总步骤", value: summary.total, tone: "" },
    { label: "通过", value: summary.passed, tone: "pass" },
    { label: "失败", value: summary.failed, tone: summary.failed > 0 ? "fail" : "" },
  ];
  if (summary.skipped > 0) items.push({ label: "跳过", value: summary.skipped, tone: "skip" });
  items.push({ label: "耗时", value: `${summary.durationMs} ms`, tone: "" });
  return `<section class="stats">${items
    .map(
      (item) =>
        `<div class="stat ${item.tone ? `stat--${item.tone}` : ""}"><span class="stat-value">${esc(
          item.value,
        )}</span><span class="stat-label">${esc(item.label)}</span></div>`,
    )
    .join("")}</section>`;
}

/**
 * 侧边栏：按章节分组列出全部步骤，点击后由模板脚本在右侧详情区展示对应步骤。
 * 没有 JS 时退化成锚点目录，步骤仍然全部可见。
 */
function renderSidebar(flow, steps, summary) {
  const groups = new Map();
  steps.forEach((step, index) => {
    const section = step.section || "测试流程";
    if (!groups.has(section)) groups.set(section, []);
    groups.get(section).push({ step, index });
  });
  const chips = [
    `<span class="chip chip--pass"><b>${esc(summary.passed)}</b> 通过</span>`,
    `<span class="chip chip--fail"><b>${esc(summary.failed)}</b> 失败</span>`,
  ];
  if (summary.skipped > 0) {
    chips.push(`<span class="chip chip--skip"><b>${esc(summary.skipped)}</b> 跳过</span>`);
  }
  const groupsHtml = [...groups.entries()]
    .map(
      ([section, items]) => `<section class="nav-group" data-nav-group>
      <h2 class="nav-group-title"><span>${esc(section)}</span><span class="nav-group-count">${items.length}</span></h2>
      <ul class="nav-list">${items.map(({ step, index }) => renderNavItem(step, index)).join("")}</ul>
    </section>`,
    )
    .join("");
  const fileName = path.basename(flow.absPath || "");
  return `<aside class="sidebar" id="zapi-sidebar" data-sidebar>
  <div class="sidebar-head">
    <p class="sidebar-eyebrow"><span>测试步骤</span><span>${steps.length} 个</span></p>
    <p class="sidebar-flow" title="${esc(flow.ast.title)}">${esc(flow.ast.title)}</p>
    <div class="sidebar-counts">${chips.join("")}</div>
    <label class="sidebar-filter"><input type="search" data-step-filter placeholder="筛选步骤名称…" aria-label="筛选测试步骤" autocomplete="off"></label>
  </div>
  <nav class="sidebar-nav" aria-label="测试步骤" data-step-nav>
    ${groupsHtml}
    <p class="nav-empty" data-nav-empty hidden>没有匹配的步骤</p>
  </nav>
  <div class="sidebar-foot" title="${esc(fileName)}">${esc(fileName)} · zapi ${esc(VERSION)}</div>
</aside>`;
}

function renderNavItem(step, index) {
  const status = step.status === "passed" ? "passed" : step.status === "skipped" ? "skipped" : "failed";
  const statusLabel = status === "passed" ? "通过" : status === "skipped" ? "跳过" : "失败";
  const method = step.kind === "condition" ? null : (step.method || "GET").toUpperCase();
  const meta = [];
  if (method) {
    meta.push(`<span class="method method--${method.toLowerCase()}">${esc(method)}</span>`);
    meta.push(`<span class="nav-duration">${esc(step.durationMs)} ms</span>`);
  } else {
    meta.push('<span class="nav-kind">条件步骤</span>');
    if (step.conditionResult === true) {
      meta.push('<span class="nav-flag nav-flag--true">true</span>');
    } else if (step.conditionResult === false) {
      meta.push('<span class="nav-flag nav-flag--false">false</span>');
    }
  }
  const search = [step.section, step.number, step.name, method || "条件", statusLabel]
    .filter(Boolean)
    .join(" ");
  return `<li class="nav-entry">
      <a class="nav-item nav-item--${status}" href="#step-${index + 1}" data-step-link data-step-index="${index}" data-search="${esc(search)}" title="${esc(step.name)} · ${statusLabel}">
        <span class="nav-dot" aria-hidden="true"></span>
        <span class="nav-main"><span class="nav-title"><span class="nav-no">${esc(step.number)}.</span> ${esc(step.name)}</span><span class="nav-sub">${meta.join("")}</span></span>
        <span class="sr-only">${statusLabel}</span>
      </a>
    </li>`;
}

function renderStep(step, index) {
  const status = step.status === "passed" ? "passed" : step.status === "skipped" ? "skipped" : "failed";
  const statusLabel = status === "passed" ? "通过" : status === "skipped" ? "跳过" : "失败";
  const parts = [];
  parts.push(
    `<details class="step step--${status}" id="step-${index + 1}"${status === "failed" ? " open" : ""}>`,
  );
  parts.push('<summary class="step-header">');
  parts.push(`<span class="badge badge--${status}">${statusLabel}</span>`);
  parts.push(
    `<h2><span class="step-no">${esc(step.section)} ${step.number}.</span> ${esc(step.name)}</h2>`,
  );
  if (step.kind === "condition") {
    parts.push('<span class="kind-ref">条件步骤</span>');
    if (step.conditionResult === true) {
      parts.push('<span class="condition-ref condition-ref--true">条件成立</span>');
    } else if (step.conditionResult === false) {
      parts.push('<span class="condition-ref condition-ref--false">条件不成立</span>');
    }
  }
  if (step.branch && step.branch.length > 0) {
    const text = step.branch.map((ref) => `${ref.number}:${ref.expected}`).join(" 且 ");
    parts.push(`<span class="branch-ref" title="所属条件分支">分支 ${esc(text)}</span>`);
  }
  if (step.doc) {
    parts.push(
      `<span class="doc-ref" title="${esc(step.doc.path)}">文档：${esc(step.doc.title)}</span>`,
    );
  }
  if (step.overrides && step.overrides.total > 0) {
    const names = [...step.overrides.replaced, ...step.overrides.added];
    parts.push(
      `<span class="override-ref" title="覆盖参数：${esc(names.join("、"))}">覆盖 ${step.overrides.total} 项</span>`,
    );
  }
  if (step.kind !== "condition") {
    const method = (step.method || "GET").toUpperCase();
    parts.push(`<span class="method method--${method.toLowerCase()}">${esc(method)}</span>`);
    if (step.methodInferred) {
      parts.push('<span class="inferred" title="url 段首未声明方法，按是否有请求体推断">推断</span>');
    }
    parts.push(`<code class="step-url">${esc(step.url)}</code>`);
  }
  parts.push(`<span class="step-duration">${esc(step.durationMs)} ms</span>`);
  parts.push("</summary>");
  parts.push('<div class="step-body">');
  if (status === "skipped") {
    parts.push(
      `<div class="alert alert--skip"><strong>已跳过</strong><p>${esc(
        step.skippedReason || "所属条件分支不满足",
      )}</p></div>`,
    );
  } else if (step.kind === "condition") {
    parts.push(renderConditions(step.conditions, step.conditionResult));
  } else {
    parts.push(renderRequest(step.request, step.overrides));
    parts.push(renderResponse(step.response));
    parts.push(renderAssertions(step.assertions));
    parts.push(renderOps("前置操作", step.preOps));
    parts.push(renderOps("后置操作", step.postOps));
  }
  if (step.error) {
    parts.push(`<div class="alert alert--fail"><strong>步骤错误</strong><p>${esc(step.error)}</p></div>`);
  }
  parts.push("</div></details>");
  return parts.join("\n");
}

function renderConditions(conditions, result) {
  const items = (conditions || [])
    .map((item) => {
      const detail = item.error
        ? item.error
        : item.message
          ? item.message
          : `实际值：${item.valueText}`;
      return `<li class="check ${item.passed ? "check--pass" : "check--fail"}">
    <span class="check-icon">${item.passed ? "✓" : "✗"}</span>
    <div class="check-body"><code class="check-expr">${esc(item.expr)}</code><p class="check-msg">${esc(
      detail,
    )}</p></div>
  </li>`;
    })
    .join("");
  const resultText = result === true ? "true" : result === false ? "false" : "未得出";
  const resultClass = result === true ? "true" : result === false ? "false" : "unknown";
  return `<section class="block"><h3>条件</h3><ul class="checks">${items}</ul><p class="condition-result">条件结果：<strong class="condition-result--${resultClass}">${resultText}</strong></p></section>`;
}

function renderRequest(request, overrides) {
  if (!request) {
    return '<section class="block"><h3>请求参数</h3><p class="muted">未发送请求（步骤在组装请求阶段终止）。</p></section>';
  }
  const bodyLabel =
    request.bodyType === "urlencoded"
      ? "请求体（form-urlencoded）"
      : request.bodyType === "multipart"
        ? "请求体（multipart/form-data）"
        : "请求体";
  const bodyText =
    request.body == null
      ? null
      : request.bodyType === "urlencoded"
        ? request.bodyText
        : request.bodyType === "multipart"
          ? renderMultipartBody(request)
          : stringifyJson(request.body, 2);
  const isForm = request.bodyType === "urlencoded" || request.bodyType === "multipart";
  const bodyMarks = overrideMarks(overrides, isForm ? "form" : "body");
  const bodyNote = renderOverrideNote(bodyMarks);
  const blocks = [
    renderKvTable("请求头", request.headers, overrideMarks(overrides, "headers")),
    renderKvTable("path 参数", request.path, overrideMarks(overrides, "pathParams")),
    renderKvTable("query 参数", request.query, overrideMarks(overrides, "query")),
    `<div class="param-block"><h4>${esc(bodyLabel)}</h4>${bodyNote}${
      bodyText == null ? '<p class="muted">无</p>' : `<pre class="code">${esc(bodyText)}</pre>`
    }</div>`,
  ];
  return `<section class="block"><h3>请求参数</h3><p class="request-line"><span class="method method--${(
    request.method || "get"
  ).toLowerCase()}">${esc(request.method)}</span> <code>${esc(request.url)}</code></p><div class="param-grid">${blocks.join(
    "",
  )}</div></section>`;
}

/** multipart 请求体：普通字段按 key = value，文件字段标出实际路径。 */
function renderMultipartBody(request) {
  const files = new Map((request.files || []).map((item) => [item.name, item]));
  const lines = [];
  for (const [key, value] of Object.entries(request.body)) {
    const file = files.get(key);
    if (file) {
      lines.push(`${key} = (文件) ${file.path}`);
      continue;
    }
    lines.push(`${key} = ${scalarText(value)}`);
  }
  return lines.join("\n");
}

function renderResponse(response) {
  if (!response) {
    return '<section class="block"><h3>响应</h3><p class="muted">无响应（请求未发送或失败）。</p></section>';
  }
  const bodyText = typeof response.body === "string" ? response.body : stringifyJson(response.body, 2);
  const codeClass = response.code >= 200 && response.code < 300 ? "ok" : "bad";
  return `<section class="block"><h3>响应</h3>
    <p class="response-line"><span class="status-code status-code--${codeClass}">${esc(
      response.code,
    )}</span> <span class="muted">${esc(response.statusText || "")}</span> <span class="muted">· ${esc(
      response.durationMs,
    )} ms</span></p>
    <div class="param-grid">
      ${renderKvTable("响应头", response.headers)}
      <div class="param-block"><h4>响应体</h4><pre class="code code--body">${esc(bodyText)}</pre></div>
    </div>
  </section>`;
}

function renderKvTable(title, object, marks) {
  const entries = Object.entries(object || {});
  if (entries.length === 0) {
    return `<div class="param-block"><h4>${esc(title)}</h4><p class="muted">无</p></div>`;
  }
  const rows = entries
    .map(([key, value]) => {
      const mark = marks && marks.get(key);
      return `<tr><td><code>${esc(key)}</code>${mark ? overrideBadge(mark) : ""}</td><td>${esc(
        scalarText(value),
      )}</td></tr>`;
    })
    .join("");
  return `<div class="param-block"><h4>${esc(
    title,
  )}</h4><table class="kv"><thead><tr><th>参数名</th><th>值</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function renderAssertions(assertions) {
  if (!assertions || assertions.length === 0) return "";
  const items = assertions
    .map(
      (item) => `<li class="check ${item.passed ? "check--pass" : "check--fail"}">
    <span class="check-icon">${item.passed ? "✓" : "✗"}</span>
    <div class="check-body">${originBadge(item.origin)}<code class="check-expr">${esc(
      item.expr,
    )}</code><p class="check-msg">${esc(item.passed ? item.message : item.error || item.message)}</p></div>
  </li>`,
    )
    .join("");
  return `<section class="block"><h3>断言</h3><ul class="checks">${items}</ul></section>`;
}

function renderOps(title, ops) {
  if (!ops || ops.length === 0) return "";
  const items = ops
    .map(
      (op) => `<li class="check ${op.passed ? "check--pass" : "check--fail"}">
    <span class="check-icon">${op.passed ? "✓" : "✗"}</span>
    <div class="check-body">${originBadge(op.origin)}<p class="check-title">${esc(op.number)}. ${esc(
      op.op,
    )}</p><code class="check-expr">${esc(op.source)}</code><p class="check-msg">${esc(
      op.error || op.message || "",
    )}</p></div>
  </li>`,
    )
    .join("");
  return `<section class="block"><h3>${esc(title)}</h3><ul class="checks">${items}</ul></section>`;
}

/** 覆盖标记：参数名 -> "replace"（覆盖文档行）| "add"（流程新增）。 */
function overrideMarks(overrides, section) {
  const marks = new Map();
  const info = overrides && overrides.sections ? overrides.sections[section] : null;
  if (!info) return marks;
  for (const name of info.replaced) marks.set(name, "replace");
  for (const name of info.added) marks.set(name, "add");
  return marks;
}

function overrideBadge(kind) {
  return kind === "add"
    ? '<span class="origin origin--add">新增</span>'
    : '<span class="origin origin--override">覆盖</span>';
}

function renderOverrideNote(marks) {
  if (!marks || marks.size === 0) return "";
  const items = [...marks.entries()].map(
    ([name, kind]) => `${esc(name)}（${kind === "add" ? "新增" : "覆盖"}）`,
  );
  return `<p class="override-note">覆盖参数：${items.join("、")}</p>`;
}

function originBadge(origin) {
  if (origin === "doc") return '<span class="origin origin--doc">文档</span>';
  if (origin === "flow") return '<span class="origin origin--flow">流程</span>';
  return "";
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => {
    switch (char) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#39;";
    }
  });
}

async function exists(file) {
  try {
    await fs.access(file);
    return true;
  } catch {
    return false;
  }
}
