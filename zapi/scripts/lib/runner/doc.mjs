import fs from "node:fs/promises";
import { parseApiDoc, TestFileError } from "../parser.mjs";
import { requireApiConfig, assertApiDir, resolveDocPath } from "../config.mjs";

export async function getApiConfig(ctx, flowAbsPath) {
  if (ctx.apiConfig !== undefined) return ctx.apiConfig;
  const config = await requireApiConfig({ cwd: ctx.cwd || process.cwd(), flowFile: flowAbsPath });
  await assertApiDir(config);
  ctx.apiConfig = config;
  return config;
}

export async function loadApiDoc(docPath, ctx, ref) {
  if (!ctx.docCache) ctx.docCache = new Map();
  if (ctx.docCache.has(docPath)) return ctx.docCache.get(docPath);
  let text;
  try {
    text = await fs.readFile(docPath, "utf8");
  } catch {
    throw new TestFileError(
      `接口文档不存在：${docPath}（引用自 ${ref.file} 第 ${ref.line + 1} 行）`,
    );
  }
  const doc = parseApiDoc(text, docPath);
  ctx.docCache.set(docPath, doc);
  return doc;
}

/** 把引用了接口文档的步骤展开成完整步骤；没有引用的步骤原样返回。 */

export async function resolveStepDocs(steps, flowAbsPath, ctx) {
  const out = [];
  for (const step of steps) {
    if (!step.docRef) {
      out.push(step);
      continue;
    }
    const config = await getApiConfig(ctx, flowAbsPath);
    const docPath = resolveDocPath(step.docRef.value, flowAbsPath, config);
    const doc = await loadApiDoc(docPath, ctx, { file: flowAbsPath, line: step.docRef.line });
    out.push(mergeStepWithDoc(step, doc));
  }
  return out;
}

/**
 * 接口文档 + 流程叠加：接口规格取自文档，流程可按参数名覆盖；
 * 断言/前置操作/后置操作按「文档在前、流程在后」拼接。
 */

export function mergeStepWithDoc(step, doc) {
  const overrides = step.overrides || {};
  const sections = {
    headers: mergeRows(doc.headers, overrides.headers, "请求头参数", step),
    pathParams: mergeRows(doc.pathParams, overrides.pathParams, "path 参数", step),
    query: mergeRows(doc.query, overrides.query, "query 参数", step),
    form: mergeRows(doc.form, overrides.form, "param 参数", step),
    body: mergeRows(doc.body, overrides.body, "请求体参数", step),
  };
  if (sections.form.rows.length > 0 && sections.body.rows.length > 0) {
    throw new TestFileError(
      `步骤「${step.number}. ${step.name}」的「param 参数」与「请求体参数」不能同时使用：前者按表单发送，后者按 JSON 发送`,
      { file: step.docRef.file, line: step.docRef.line },
    );
  }
  const assertions = [
    ...doc.assertions.map((item) => ({ ...item, origin: "doc" })),
    ...step.assertions.map((item) => ({ ...item, origin: "flow" })),
  ];
  if (assertions.length === 0) {
    throw new TestFileError(
      `步骤「${step.number}. ${step.name}」引用了接口文档，但文档与流程都没有断言：至少写一条断言`,
      { file: step.docRef.file, line: step.docRef.line },
    );
  }
  return {
    ...step,
    doc: { path: doc.file, title: doc.title },
    url: doc.url,
    headers: sections.headers.rows,
    pathParams: sections.pathParams.rows,
    query: sections.query.rows,
    form: sections.form.rows,
    body: sections.body.rows,
    overridesInfo: buildOverridesInfo(sections),
    assertions,
    preOps: [
      ...doc.preOps.map((op) => ({ ...op, origin: "doc" })),
      ...step.preOps.map((op) => ({ ...op, origin: "flow" })),
    ],
    postOps: [
      ...doc.postOps.map((op) => ({ ...op, origin: "doc" })),
      ...step.postOps.map((op) => ({ ...op, origin: "flow" })),
    ],
  };
}

/**
 * 按参数名合并一个参数段：文档行在前，流程行按名整行替换（类型/必填/描述/示例都取流程行）；
 * 文档有、流程没有的行原样保留；流程里文档没有的参数名追加到末尾。
 */

export function mergeRows(docRows, flowRows, label, step) {
  const rows = (docRows || []).map((row) => ({ ...row }));
  const replaced = [];
  const added = [];
  if (!flowRows || flowRows.length === 0) return { rows, replaced, added };
  const index = new Map(rows.map((row, position) => [row.name, position]));
  const seen = new Set();
  for (const row of flowRows) {
    if (seen.has(row.name)) {
      throw new TestFileError(
        `步骤「${step.number}. ${step.name}」的覆盖段「${label}」里参数「${row.name}」重复出现`,
        { file: row.file, line: row.line },
      );
    }
    seen.add(row.name);
    if (index.has(row.name)) {
      rows[index.get(row.name)] = { ...row, override: "replace" };
      replaced.push(row.name);
    } else {
      rows.push({ ...row, override: "add" });
      added.push(row.name);
    }
  }
  return { rows, replaced, added };
}

/** 汇总各参数段的覆盖情况，供报告标注；没有覆盖时返回 null。 */

export function buildOverridesInfo(sections) {
  const info = { total: 0, replaced: [], added: [], sections: {} };
  for (const [key, value] of Object.entries(sections)) {
    info.sections[key] = { replaced: value.replaced, added: value.added };
    info.replaced.push(...value.replaced);
    info.added.push(...value.added);
  }
  info.total = info.replaced.length + info.added.length;
  return info.total > 0 ? info : null;
}
