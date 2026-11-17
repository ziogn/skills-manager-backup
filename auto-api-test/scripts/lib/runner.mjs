import fs from "node:fs/promises";
import path from "node:path";
import { parseTestFile, TestFileError } from "./parser.mjs";
import { evaluate, resolveTemplate, setPath, getPath, UndefinedVariableError } from "./dsl.mjs";

/**
 * 执行引擎：解析章节 → 合并公共参数 → 按顺序跑前置条件与测试步骤 → 收集结果。
 */

export class StepError extends Error {
  constructor(message) {
    super(message);
    this.name = "StepError";
  }
}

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
  const ctx = { params: {}, stack: [], timeoutMs, fetchImpl, assigned: new Set() };
  const flow = await runFlow(absPath, ctx);
  return { ...flow, params: ctx.params, assigned: [...ctx.assigned] };
}

async function runFlow(absPath, ctx) {
  if (ctx.stack.includes(absPath)) {
    throw new TestFileError(
      `前置条件循环引用：${[...ctx.stack, absPath].map((item) => path.basename(item)).join(" → ")}`,
      { file: absPath },
    );
  }
  ctx.stack.push(absPath);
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

    const preSteps = await runSteps(ast.preconditions.steps, ctx, "前置条件");
    const steps = await runSteps(ast.steps, ctx, "测试流程");
    return { ast, absPath, preFileResults, preSteps, steps };
  } finally {
    ctx.stack.pop();
  }
}

async function runSteps(steps, ctx, sectionLabel) {
  const results = [];
  const stepMap = new Map();
  for (const step of steps) {
    const result = await runStep(step, { ...ctx, stepMap, sectionLabel });
    results.push(result);
    stepMap.set(step.number, { request: result.request, response: result.response });
  }
  return results;
}

async function runStep(step, ctx) {
  const startedAt = Date.now();
  const declaredMethod = step.url.method;
  const inferredMethod = declaredMethod || (step.body.length > 0 ? "POST" : "GET");
  const result = {
    section: ctx.sectionLabel,
    number: step.number,
    name: step.name,
    method: inferredMethod,
    methodInferred: !declaredMethod,
    url: step.url.raw,
    request: null,
    response: null,
    assertions: [],
    preOps: [],
    postOps: [],
    error: null,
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
    for (const row of step.body) {
      const raw = resolveRow(row, scope, "请求体参数");
      if (isEmpty(raw)) {
        if (row.required) throw new StepError(`必填请求体参数「${row.name}」的值为空`);
        continue;
      }
      setPath(body, row.name, coerce(raw, row.type, row.name));
      hasBody = true;
    }

    let method = step.url.method;
    if (!method) {
      method = hasBody ? "POST" : "GET";
      result.methodInferred = true;
    }
    if ((method === "GET" || method === "HEAD") && hasBody) {
      throw new StepError(`${method} 请求不能带请求体参数，请在 url 段首显式声明方法`);
    }

    const finalUrl = appendQuery(url, query);
    const request = {
      method,
      url: finalUrl,
      headers,
      path: pathValues,
      query,
      body: hasBody ? body : null,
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

function resolveRow(row, scope, label) {
  try {
    return resolveTemplate(row.example, scope);
  } catch (err) {
    if (err instanceof UndefinedVariableError) {
      throw new StepError(`${label}「${row.name}」引用了${err.message}`);
    }
    throw err;
  }
}

function isEmpty(value) {
  return value === undefined || value === null || (typeof value === "string" && value.trim() === "");
}

function coerce(raw, type, name) {
  const text = String(raw).trim();
  switch (type) {
    case "string":
      return String(raw);
    case "number": {
      const value = Number(text);
      if (!Number.isFinite(value)) throw new StepError(`请求体参数「${name}」不是合法数字：${raw}`);
      return value;
    }
    case "integer": {
      const value = Number(text);
      if (!Number.isInteger(value)) throw new StepError(`请求体参数「${name}」不是合法整数：${raw}`);
      return value;
    }
    case "boolean": {
      if (text === "true" || text === "1") return true;
      if (text === "false" || text === "0") return false;
      throw new StepError(`请求体参数「${name}」不是合法布尔值：${raw}`);
    }
    case "object":
    case "array": {
      let parsed;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new StepError(`请求体参数「${name}」不是合法 JSON：${raw}`);
      }
      if (type === "array" && !Array.isArray(parsed)) {
        throw new StepError(`请求体参数「${name}」应为数组：${raw}`);
      }
      if (type === "object" && (parsed === null || typeof parsed !== "object" || Array.isArray(parsed))) {
        throw new StepError(`请求体参数「${name}」应为对象：${raw}`);
      }
      return parsed;
    }
    case "null":
      return null;
    default:
      throw new StepError(`未知参数类型「${type}」`);
  }
}

function appendQuery(url, query) {
  const entries = Object.entries(query);
  if (entries.length === 0) return url;
  const search = new URLSearchParams();
  for (const [key, value] of entries) {
    search.append(key, typeof value === "string" ? value : JSON.stringify(value));
  }
  const hashIndex = url.indexOf("#");
  const base = hashIndex >= 0 ? url.slice(0, hashIndex) : url;
  const hash = hashIndex >= 0 ? url.slice(hashIndex) : "";
  const separator = base.includes("?") ? "&" : "?";
  return `${base}${separator}${search.toString()}${hash}`;
}

async function sendRequest(request, ctx) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ctx.timeoutMs);
  const startedAt = Date.now();
  try {
    const headers = { ...request.headers };
    const init = { method: request.method, headers, signal: controller.signal, redirect: "follow" };
    if (request.body != null) {
      init.body = JSON.stringify(request.body);
      if (!hasHeader(headers, "content-type")) headers["Content-Type"] = "application/json";
    }
    const res = await ctx.fetchImpl(request.url, init);
    const rawBody = await res.text();
    const durationMs = Date.now() - startedAt;
    const responseHeaders = {};
    res.headers.forEach((value, key) => {
      responseHeaders[key.toLowerCase()] = value;
    });
    let body = rawBody;
    const contentType = responseHeaders["content-type"] || "";
    if (contentType.includes("json") || /^\s*[\[{]/.test(rawBody)) {
      try {
        body = JSON.parse(rawBody);
      } catch {
        body = rawBody;
      }
    }
    return {
      response: {
        code: res.status,
        statusText: res.statusText,
        headers: responseHeaders,
        body,
        rawBody,
        durationMs,
      },
      durationMs,
    };
  } catch (err) {
    if (err && (err.name === "AbortError" || err.code === "ABORT_ERR")) {
      throw new StepError(`请求超时（${ctx.timeoutMs} ms）`);
    }
    throw new StepError(`请求失败：${err && err.message ? err.message : String(err)}`);
  } finally {
    clearTimeout(timer);
  }
}

function hasHeader(headers, name) {
  const target = name.toLowerCase();
  return Object.keys(headers).some((key) => key.toLowerCase() === target);
}

function runAssertions(assertions, scope) {
  return assertions.map((item) => {
    const base = { title: item.text, expr: item.statement.expr, message: item.statement.message };
    try {
      const value = evaluate(item.statement.expr, scope);
      return { ...base, passed: Boolean(value), error: null };
    } catch (err) {
      return { ...base, passed: false, error: err && err.message ? err.message : String(err) };
    }
  });
}

function runOps(ops, scope) {
  const results = [];
  for (const op of ops) {
    for (const statement of op.statements) {
      const base = {
        op: op.title,
        number: op.number,
        kind: statement.statement.kind,
        source: statement.text,
      };
      try {
        if (statement.statement.kind === "assert") {
          const value = evaluate(statement.statement.expr, scope);
          results.push({ ...base, passed: Boolean(value), message: statement.statement.message, error: null });
        } else {
          const value = evaluate(statement.statement.expr, scope);
          const target = statement.statement.target.replace(/^param\./, "");
          setPath(scope.param, target, value);
          if (scope.assigned) scope.assigned.add(target);
          results.push({ ...base, passed: true, message: `已写入 param.${target}`, error: null });
        }
      } catch (err) {
        results.push({
          ...base,
          passed: false,
          message: statement.statement.message || "",
          error: err && err.message ? err.message : String(err),
        });
      }
    }
  }
  return results;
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
  const durationMs = steps.reduce((sum, step) => sum + (step.durationMs || 0), 0);
  return { total, passed, failed, durationMs };
}

export async function checkTestFile(filePath, ctx = { stack: [] }) {
  const absPath = path.resolve(filePath);
  if (ctx.stack.includes(absPath)) {
    throw new TestFileError(
      `前置条件循环引用：${[...ctx.stack, absPath].map((item) => path.basename(item)).join(" → ")}`,
      { file: absPath },
    );
  }
  ctx.stack.push(absPath);
  try {
    const text = await readText(absPath);
    const ast = parseTestFile(text, absPath);
    const paramsPath = path.resolve(path.dirname(absPath), ast.paramsRef);
    await loadParams(paramsPath, absPath);
    for (const ref of ast.preconditions.fileRefs) {
      await checkTestFile(path.resolve(path.dirname(absPath), ref.value), ctx);
    }
    return { ast, absPath, paramsPath };
  } finally {
    ctx.stack.pop();
  }
}

async function readText(file) {
  try {
    return await fs.readFile(file, "utf8");
  } catch (err) {
    throw new TestFileError(`无法读取文件：${file}（${err.code || err.message}）`, { file });
  }
}

async function loadParams(paramsPath, sourceFile) {
  let raw;
  try {
    raw = await fs.readFile(paramsPath, "utf8");
  } catch (err) {
    throw new TestFileError(`公共参数文件读取失败：${paramsPath}（${err.code || err.message}）`, {
      file: sourceFile,
    });
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new TestFileError(`公共参数文件不是合法 JSON：${paramsPath}（${err.message}）`, {
      file: sourceFile,
    });
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new TestFileError(`公共参数文件必须是 JSON 对象：${paramsPath}`, { file: sourceFile });
  }
  return parsed;
}

/**
 * 把本次运行中通过「=> param.xxx」写入的公共参数回写到 JSON 文件。
 * 只回写被赋值过的键，文件里其余键与顺序保持不变。
 */
export async function persistParams({ paramsPath, params, assigned }) {
  const keys = [...new Set(assigned || [])];
  if (keys.length === 0) return { path: paramsPath, keys: [] };
  let current = {};
  try {
    const raw = await fs.readFile(paramsPath, "utf8");
    const parsed = JSON.parse(raw);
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
  await fs.writeFile(paramsPath, `${JSON.stringify(current, null, 2)}\n`, "utf8");
  return { path: paramsPath, keys: written };
}
