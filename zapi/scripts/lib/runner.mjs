import fs from "node:fs/promises";
import path from "node:path";
import { parseTestFile, TestFileError } from "./parser.mjs";
import { StepError } from "./runner/errors.mjs";
import { evaluate, resolveTemplate, setPath, getPath } from "./dsl.mjs";
import { parseJson, stringifyJson, isRawNumber } from "./json.mjs";
import { pickOverrides } from "./report.mjs";
import { resolveRow, isEmpty, coerce, appendQuery, sendRequest, getHeader, mediaType, resolveFormEncoding, resolveUploadPath, encodeForm } from "./runner/http.mjs";
import { resolveStepDocs } from "./runner/doc.mjs";
import { runAssertions, runOps } from "./runner/assert.mjs";
import { readText, loadParams } from "./runner/lint.mjs";
import { enterFlow } from "./runner/context.mjs";

export async function runTestFile(filePath, options = {}) {
  const absPath = path.resolve(filePath);
  const timeoutMs = Number(options.timeoutMs ?? 30000);
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new Error(`超时时间必须是正整数毫秒，实际是 ${options.timeoutMs}`);
  }
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    throw new Error("当前 Node 没有可用的 fetch，请使用 Node 18.17 及以上版本");
  }
  const ctx = {
    params: {},
    stack: [],
    timeoutMs,
    fetchImpl,
    assigned: new Set(),
    cwd: options.cwd ?? process.cwd(),
  };
  const flow = await runFlow(absPath, ctx);
  return { ...flow, params: ctx.params, assigned: [...ctx.assigned] };
}

async function runFlow(absPath, ctx) {
  enterFlow(ctx, absPath);
  try {
    const text = await readText(absPath);
    const ast = parseTestFile(text, absPath);
    const paramsPath = path.resolve(path.dirname(absPath), ast.paramsRef);
    const ownParams = await loadParams(paramsPath, absPath);
    for (const [key, value] of Object.entries(ownParams)) {
      if (!(key in ctx.params)) ctx.params[key] = value;
    }

    const preFileResults = [];
    for (const ref of ast.preconditions.fileRefs) {
      const refPath = path.resolve(path.dirname(absPath), ref.value);
      preFileResults.push(await runFlow(refPath, ctx));
    }

    const preSteps = await runSteps(await resolveStepDocs(ast.preconditions.steps, absPath, ctx), ctx, "前置条件");
    const steps = await runSteps(await resolveStepDocs(ast.steps, absPath, ctx), ctx, "测试流程");
    return { ast, absPath, preFileResults, preSteps, steps };
  } finally {
    ctx.stack.pop();
  }
}

async function runSteps(steps, ctx, sectionLabel) {
  const results = [];
  const stepMap = new Map();
  const conditions = new Map();
  let lastResponse = null;
  for (const step of steps) {
    const branch = evaluateBranch(step, conditions);
    if (!branch.run) {
      results.push(makeSkippedResult(step, sectionLabel, branch.reason, { ...ctx, stepMap }));
      continue;
    }
    const result =
      step.kind === "condition"
        ? await runConditionStep(step, { ...ctx, stepMap, sectionLabel, lastResponse })
        : await runInterfaceStep(step, { ...ctx, stepMap, sectionLabel });
    results.push(result);
    if (step.kind === "condition") {
      if (result.status === "passed") conditions.set(step.number, result.conditionResult);
      continue;
    }
    if (result.status !== "skipped") {
      stepMap.set(step.number, {
        request: result.request,
        response: result.response,
        status: result.status,
        assertions: result.assertions,
      });
      if (result.response) lastResponse = result.response;
    }
  }
  return results;
}

/** 判断步骤的「所属条件分支」是否满足；没有声明分支时总是执行。 */

function evaluateBranch(step, conditions) {
  if (!step.branch || step.branch.length === 0) return { run: true };
  for (const ref of step.branch) {
    const actual = conditions.get(ref.number);
    if (actual === undefined) {
      return {
        run: false,
        reason: `条件步骤 ${ref.number} 未执行（被跳过或执行失败），无法判断分支`,
      };
    }
    if (actual !== ref.expected) {
      return {
        run: false,
        reason: `条件步骤 ${ref.number} 结果为 ${actual}，本步骤要求 ${ref.expected}`,
      };
    }
  }
  return { run: true };
}

function makeSkippedResult(step, sectionLabel, reason, ctx) {
  const declaredMethod = step.kind === "interface" ? step.url.method : null;
  const inferredMethod =
    step.kind === "interface" ? declaredMethod || (step.body.length > 0 ? "POST" : "GET") : null;
  let url = step.kind === "interface" ? step.url.raw : null;
  if (step.kind === "interface") {
    try {
      const scope = { param: ctx.params, steps: ctx.stepMap || new Map(), pathParams: {} };
      const pathValues = {};
      for (const row of step.pathParams) {
        pathValues[row.name] = resolveRow(row, scope, "path 参数");
      }
      scope.pathParams = pathValues;
      url = resolveTemplate(step.url.raw, scope);
    } catch {
      url = step.url.raw;
    }
  }
  return {
    section: sectionLabel,
    number: step.number,
    name: step.name,
    kind: step.kind,
    doc: step.doc || null,
    overrides: pickOverrides(step),
    method: inferredMethod,
    methodInferred: step.kind === "interface" ? !declaredMethod : false,
    url,
    branch: step.branch || [],
    conditions: [],
    conditionResult: null,
    request: null,
    response: null,
    assertions: [],
    preOps: [],
    postOps: [],
    error: null,
    skippedReason: reason,
    status: "skipped",
    durationMs: 0,
  };
}

/** 条件步骤：不发请求，只对前面的步骤结果求值；全部为真 → true，任一为假 → false。 */

async function runConditionStep(step, ctx) {
  const startedAt = Date.now();
  const result = {
    section: ctx.sectionLabel,
    number: step.number,
    name: step.name,
    kind: "condition",
    doc: null,
    overrides: null,
    method: null,
    methodInferred: false,
    url: null,
    branch: step.branch || [],
    conditions: [],
    conditionResult: null,
    request: null,
    response: null,
    assertions: [],
    preOps: [],
    postOps: [],
    error: null,
    skippedReason: null,
    status: "failed",
    durationMs: 0,
  };
  try {
    const scope = {
      param: ctx.params,
      steps: Object.fromEntries(ctx.stepMap),
      response: ctx.lastResponse ?? null,
      request: null,
    };
    let allPassed = true;
    let firstError = null;
    for (const item of step.conditions) {
      const base = {
        number: item.number,
        expr: item.statement.expr,
        message: item.statement.message || "",
        source: item.statement.source,
      };
      try {
        const value = evaluate(item.statement.expr, scope);
        const passed = Boolean(value);
        if (!passed) allPassed = false;
        result.conditions.push({ ...base, passed, valueText: previewValue(value), error: null });
      } catch (err) {
        allPassed = false;
        const message = err && err.message ? err.message : String(err);
        if (!firstError) firstError = `条件「${item.statement.expr}」求值失败：${message}`;
        result.conditions.push({ ...base, passed: false, valueText: null, error: message });
      }
    }
    if (firstError) throw new StepError(firstError);
    result.conditionResult = allPassed;
    result.status = "passed";
  } catch (err) {
    result.error = err instanceof TestFileError ? err.format() : err && err.message ? err.message : String(err);
    result.status = "failed";
  }
  result.durationMs = Date.now() - startedAt;
  return result;
}

/** 条件结果里展示的实际值：只保留可读的短文本，避免把大对象写进报告。 */

function previewValue(value) {
  if (value === undefined) return "undefined";
  if (value === null) return "null";
  if (typeof value === "string") return value.length > 200 ? `${value.slice(0, 200)}…` : value;
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
    return String(value);
  }
  if (isRawNumber(value)) return value.raw;
  try {
    const text = stringifyJson(value);
    return text.length > 200 ? `${text.slice(0, 200)}…` : text;
  } catch {
    return String(value);
  }
}

async function runInterfaceStep(step, ctx) {
  const startedAt = Date.now();
  const declaredMethod = step.url.method;
  const inferredMethod = declaredMethod || (step.body.length > 0 ? "POST" : "GET");
  const result = {
    section: ctx.sectionLabel,
    number: step.number,
    name: step.name,
    kind: "interface",
    doc: step.doc || null,
    overrides: pickOverrides(step),
    method: inferredMethod,
    methodInferred: !declaredMethod,
    url: step.url.raw,
    branch: step.branch || [],
    conditions: [],
    conditionResult: null,
    request: null,
    response: null,
    assertions: [],
    preOps: [],
    postOps: [],
    error: null,
    skippedReason: null,
    status: "failed",
    durationMs: 0,
  };

  try {
    const scope = { param: ctx.params, steps: ctx.stepMap, pathParams: {} };

    const pathValues = {};
    for (const row of step.pathParams) {
      const value = resolveRow(row, scope, "path 参数");
      if (isEmpty(value)) throw new StepError(`path 参数「${row.name}」缺少值`);
      pathValues[row.name] = value;
    }
    scope.pathParams = pathValues;

    const url = resolveTemplate(step.url.raw, scope);

    const headers = {};
    for (const row of step.headers) {
      const value = resolveRow(row, scope, "请求头参数");
      if (isEmpty(value)) {
        if (row.required) throw new StepError(`必填请求头参数「${row.name}」的值为空`);
        continue;
      }
      headers[row.name] = value;
    }

    const query = {};
    for (const row of step.query) {
      const value = resolveRow(row, scope, "query 参数");
      if (isEmpty(value)) {
        if (row.required) throw new StepError(`必填 query 参数「${row.name}」的值为空`);
        continue;
      }
      query[row.name] = value;
    }

    const body = {};
    let hasBody = false;
    for (const row of step.body || []) {
      const raw = resolveRow(row, scope, "请求体参数");
      if (isEmpty(raw)) {
        if (row.required) throw new StepError(`必填请求体参数「${row.name}」的值为空`);
        continue;
      }
      setPath(body, row.name, coerce(raw, row.type, row.name));
      hasBody = true;
    }

    const form = {};
    const files = [];
    let hasForm = false;
    for (const row of step.form || []) {
      const raw = resolveRow(row, scope, "param 参数");
      if (isEmpty(raw)) {
        if (row.required) throw new StepError(`必填 param 参数「${row.name}」的值为空`);
        continue;
      }
      if (row.type === "file") {
        const filePath = resolveUploadPath(raw, row);
        files.push({ name: row.name, path: filePath, filename: path.basename(filePath) });
        setPath(form, row.name, filePath);
      } else {
        setPath(form, row.name, coerce(raw, row.type, row.name));
      }
      hasForm = true;
    }
    const formEncoding = hasForm ? resolveFormEncoding(headers, files.length > 0) : null;
    if (files.length > 0 && formEncoding !== "multipart") {
      throw new StepError(
        `param 参数「${files[0].name}」是 file 类型，需要 Content-Type: multipart/form-data`,
      );
    }
    if (hasForm && hasBody) {
      throw new StepError(
        `param 参数与请求体参数不能同时使用：前者按 ${
          formEncoding === "multipart" ? "multipart/form-data" : "application/x-www-form-urlencoded"
        } 发送，后者按 JSON 发送`,
      );
    }
    if (hasBody) {
      const declared = getHeader(headers, "content-type");
      const media = mediaType(declared);
      if (media === "multipart/form-data" || media === "application/x-www-form-urlencoded") {
        throw new StepError(
          `请求体参数按 JSON 发送，与 Content-Type「${declared}」冲突：表单参数请改用「param 参数」`,
        );
      }
    }

    let method = step.url.method;
    if (!method) {
      method = hasBody || hasForm ? "POST" : "GET";
      result.methodInferred = true;
    }
    if ((method === "GET" || method === "HEAD") && (hasBody || hasForm)) {
      throw new StepError(`${method} 请求不能带请求体参数/param 参数，请在 url 段首显式声明方法`);
    }

    const finalUrl = appendQuery(url, query);
    const request = {
      method,
      url: finalUrl,
      headers,
      path: pathValues,
      query,
      body: hasBody ? body : hasForm ? form : null,
      bodyType: hasBody ? "json" : hasForm ? formEncoding : null,
      bodyText: hasForm && formEncoding === "urlencoded" ? encodeForm(form) : null,
      files: files.length > 0 ? files : null,
    };
    result.request = request;
    result.method = method;
    result.url = finalUrl;

    result.preOps = runOps(step.preOps, { request, response: null, param: ctx.params, assigned: ctx.assigned });
    if (result.preOps.some((op) => !op.passed)) {
      throw new StepError("前置操作未通过，已终止该步骤（未发送请求）");
    }

    const { response, durationMs } = await sendRequest(request, ctx);
    result.response = response;
    result.durationMs = durationMs;

    result.assertions = runAssertions(step.assertions, { request, response, param: ctx.params });
    result.postOps = runOps(step.postOps, { request, response, param: ctx.params, assigned: ctx.assigned });
    const failed = result.assertions.some((item) => !item.passed) || result.postOps.some((op) => !op.passed);
    result.status = failed ? "failed" : "passed";
  } catch (err) {
    result.error = err instanceof TestFileError ? err.format() : err && err.message ? err.message : String(err);
    result.status = "failed";
    result.durationMs = Date.now() - startedAt;
  }
  return result;
}

export function collectSteps(flow) {
  const out = [];
  for (const sub of flow.preFileResults || []) {
    const label = `前置流程 ${path.basename(sub.absPath)}`;
    for (const step of collectSteps(sub)) out.push({ ...step, section: label });
  }
  out.push(...flow.preSteps);
  out.push(...flow.steps);
  return out;
}

export function summarize(steps) {
  const total = steps.length;
  const passed = steps.filter((step) => step.status === "passed").length;
  const failed = steps.filter((step) => step.status === "failed").length;
  const skipped = steps.filter((step) => step.status === "skipped").length;
  const durationMs = steps.reduce((sum, step) => sum + (step.durationMs || 0), 0);
  const assertions = { total: 0, passed: 0, failed: 0 };
  for (const step of steps) {
    for (const item of step.assertions || []) {
      assertions.total += 1;
      if (item.passed) assertions.passed += 1;
      else assertions.failed += 1;
    }
  }
  return { total, passed, failed, skipped, durationMs, assertions };
}

/** 静态检查里能提前发现的断言写法问题；只提示，不阻断运行。 */

export async function persistParams({ paramsPath, params, assigned }) {
  const keys = [...new Set(assigned || [])];
  if (keys.length === 0) return { path: paramsPath, keys: [] };
  let current = {};
  try {
    const raw = await fs.readFile(paramsPath, "utf8");
    const parsed = parseJson(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) current = parsed;
  } catch (err) {
    if (!err || err.code !== "ENOENT") throw err;
  }
  const written = [];
  for (const key of keys) {
    const value = getPath(params, key);
    if (value === undefined) continue;
    setPath(current, key, value);
    written.push(key);
  }
  await fs.mkdir(path.dirname(paramsPath), { recursive: true });
  await fs.writeFile(paramsPath, `${stringifyJson(current, 2)}\n`, "utf8");
  return { path: paramsPath, keys: written };
}

export { mergeStepWithDoc } from "./runner/doc.mjs";
export { checkTestFile } from "./runner/lint.mjs";
