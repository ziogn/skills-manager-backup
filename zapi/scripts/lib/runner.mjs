import fs from "node:fs/promises";
import path from "node:path";
import { parseTestFile, parseApiDoc, TestFileError } from "./parser.mjs";
import { requireApiConfig, assertApiDir, resolveDocPath } from "./config.mjs";
import { evaluate, resolveTemplate, setPath, getPath, UndefinedVariableError } from "./dsl.mjs";
import { parseJson, stringifyJson, scalarText, isRawNumber, RawNumber } from "./json.mjs";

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
    overrides: step.overridesInfo || null,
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
    overrides: step.overridesInfo || null,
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
      // 把 19 位 ID 声明成 number 时同样不能舍入。
      if (/^-?\d+$/.test(text) && !Number.isSafeInteger(value)) return new RawNumber(text);
      return value;
    }
    case "integer": {
      const value = Number(text);
      if (!Number.isInteger(value)) throw new StepError(`请求体参数「${name}」不是合法整数：${raw}`);
      // 超出安全整数范围（如 19 位雪花 ID）保留原始字面量，避免发送时被舍入。
      return Number.isSafeInteger(value) ? value : new RawNumber(text);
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
        parsed = parseJson(text);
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
    case "file":
      return String(raw);
    // enum 只表达「取值来自固定集合」，按字符串发送；可选值写在参数描述里。
    case "enum":
      return String(raw);
    default:
      throw new StepError(`未知参数类型「${type}」`);
  }
}

function appendQuery(url, query) {
  const entries = Object.entries(query);
  if (entries.length === 0) return url;
  const search = new URLSearchParams();
  for (const [key, value] of entries) {
    search.append(key, scalarText(value));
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
      if (request.bodyType === "urlencoded") {
        init.body = request.bodyText;
        if (!hasHeader(headers, "content-type")) {
          headers["Content-Type"] = "application/x-www-form-urlencoded";
        }
      } else if (request.bodyType === "multipart") {
        init.body = await buildFormData(request);
        // boundary 由 fetch 生成，声明的 Content-Type 必须去掉，否则服务端解析失败。
        for (const key of Object.keys(headers)) {
          if (key.toLowerCase() === "content-type") delete headers[key];
        }
      } else {
        init.body = stringifyJson(request.body);
        if (!hasHeader(headers, "content-type")) headers["Content-Type"] = "application/json";
      }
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
        body = parseJson(rawBody);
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

/** 取请求头（大小写不敏感），没有返回空串。 */
function getHeader(headers, name) {
  const target = name.toLowerCase();
  const key = Object.keys(headers).find((item) => item.toLowerCase() === target);
  return key ? headers[key] : "";
}

/** 取 Content-Type 的媒体类型部分（去掉 charset 等参数）。 */
function mediaType(value) {
  if (!value) return "";
  return String(value).split(";")[0].trim().toLowerCase();
}

/**
 * param 参数的编码方式由 Content-Type 决定：
 * multipart/form-data → multipart；application/x-www-form-urlencoded 或未声明 → urlencoded。
 * 未声明 Content-Type 但含 file 类型参数时按 multipart 处理。
 */
function resolveFormEncoding(headers, hasFile) {
  const declared = getHeader(headers, "content-type");
  const media = mediaType(declared);
  if (!media) return hasFile ? "multipart" : "urlencoded";
  if (media === "multipart/form-data") return "multipart";
  if (media === "application/x-www-form-urlencoded") return "urlencoded";
  throw new StepError(
    `param 参数只能配 application/x-www-form-urlencoded 或 multipart/form-data，当前 Content-Type 是「${declared}」`,
  );
}

/** 上传文件路径：相对声明该参数行的 Markdown 文件解析，绝对路径原样使用。 */
function resolveUploadPath(raw, row) {
  const value = String(raw).trim();
  if (path.isAbsolute(value)) return value;
  const base = row.file ? path.dirname(row.file) : process.cwd();
  return path.resolve(base, value);
}

/** 把 param 参数（可能含 a.b 嵌套）编码成 application/x-www-form-urlencoded。 */
function encodeForm(form) {
  const search = new URLSearchParams();
  const walk = (prefix, value) => {
    if (value !== null && typeof value === "object" && !Array.isArray(value)) {
      for (const [key, child] of Object.entries(value)) {
        walk(prefix ? `${prefix}[${key}]` : key, child);
      }
      return;
    }
    search.append(prefix, scalarText(value));
  };
  for (const [key, value] of Object.entries(form)) walk(key, value);
  return search.toString();
}

/** 组装 multipart/form-data：普通参数按文本字段，file 类型参数读文件后按文件字段。 */
async function buildFormData(request) {
  const form = new FormData();
  const fileNames = new Set((request.files || []).map((item) => item.name));
  const walk = (prefix, dotted, value) => {
    if (value !== null && typeof value === "object" && !Array.isArray(value)) {
      for (const [key, child] of Object.entries(value)) {
        walk(prefix ? `${prefix}[${key}]` : key, dotted ? `${dotted}.${key}` : key, child);
      }
      return;
    }
    if (fileNames.has(dotted)) return;
    form.append(prefix, scalarText(value));
  };
  for (const [key, value] of Object.entries(request.body)) walk(key, key, value);
  for (const file of request.files || []) {
    let buffer;
    try {
      buffer = await fs.readFile(file.path);
    } catch (err) {
      throw new StepError(`param 参数「${file.name}」的文件读取失败：${file.path}（${err.code || err.message}）`);
    }
    form.append(file.name, new Blob([buffer]), file.filename);
  }
  return form;
}

function hasHeader(headers, name) {
  const target = name.toLowerCase();
  return Object.keys(headers).some((key) => key.toLowerCase() === target);
}

function runAssertions(assertions, scope) {
  return assertions.map((item) => {
    const base = {
      title: item.text,
      expr: item.statement.expr,
      message: item.statement.message,
      origin: item.origin || null,
    };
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
        origin: op.origin || null,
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

async function getApiConfig(ctx, flowAbsPath) {
  if (ctx.apiConfig !== undefined) return ctx.apiConfig;
  const config = await requireApiConfig({ cwd: ctx.cwd || process.cwd(), flowFile: flowAbsPath });
  await assertApiDir(config);
  ctx.apiConfig = config;
  return config;
}

async function loadApiDoc(docPath, ctx, ref) {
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
async function resolveStepDocs(steps, flowAbsPath, ctx) {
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
function mergeRows(docRows, flowRows, label, step) {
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
function buildOverridesInfo(sections) {
  const info = { total: 0, replaced: [], added: [], sections: {} };
  for (const [key, value] of Object.entries(sections)) {
    info.sections[key] = { replaced: value.replaced, added: value.added };
    info.replaced.push(...value.replaced);
    info.added.push(...value.added);
  }
  info.total = info.replaced.length + info.added.length;
  return info.total > 0 ? info : null;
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
const LINT_RULES = [
  {
    pattern: /\.size\b/,
    message: (expr) =>
      `断言「${expr}」使用了 .size：JSON 响应里没有该属性，断言可能恒真；数组请用 .length`,
  },
];

function lintSteps(steps, absPath, ctx) {
  for (const step of steps) {
    const groups = [
      ["断言", step.assertions || []],
      ["条件", step.conditions || []],
    ];
    for (const [label, items] of groups) {
      for (const item of items) {
        const expr = (item.statement && item.statement.expr) || item.text || "";
        for (const rule of LINT_RULES) {
          if (!rule.pattern.test(expr)) continue;
          // 文档来源的断言/条件要指到文档文件，行号才是文档里的行号。
          const file = item.origin === "doc" && step.doc ? step.doc.path : absPath;
          addWarning(ctx, {
            file,
            line: item.line,
            step: `${step.number}. ${step.name}`,
            expr,
            message: rule.message(expr).replace(/^断言/, label),
          });
        }
      }
    }
  }
}

/**
 * 步骤里会被 resolveTemplate 展开的文本：url 与五个参数段的示例值。
 * 断言/条件/操作按 JS 直接求值，不做模板替换，所以不参与引用检查。
 */
function stepRefSources(step) {
  const sources = [];
  // 引用接口文档的步骤，url 来自文档，行号也是文档里的行号。
  if (step.url) sources.push({ text: step.url.raw, line: step.url.line, file: step.doc ? step.doc.path : null });
  for (const key of ["headers", "pathParams", "query", "form", "body"]) {
    for (const row of step[key] || []) {
      if (!row.example) continue;
      sources.push({ text: row.example, line: row.line, file: row.file || null });
    }
  }
  return sources;
}

const STEP_REF_RE = /\{(\d+)\.([^{}]*)\}/g;

/** 静态检查 {N.response...} 引用：越界、前向引用、指向条件步骤都只会在运行时才炸。 */
function lintStepRefs(steps, absPath, ctx) {
  const byNumber = new Map(steps.map((step) => [step.number, step]));
  for (const step of steps) {
    for (const source of stepRefSources(step)) {
      STEP_REF_RE.lastIndex = 0;
      let match;
      while ((match = STEP_REF_RE.exec(source.text)) !== null) {
        const target = Number(match[1]);
        const ref = match[0];
        let message = null;
        if (target >= step.number) {
          message = `引用了 ${ref}：第 ${target} 步还没执行，运行时拿不到响应（只能引用本步骤之前的步骤）`;
        } else if (!byNumber.has(target)) {
          message = `引用了 ${ref}：本流程没有第 ${target} 步`;
        } else if (byNumber.get(target).kind === "condition") {
          message = `引用了 ${ref}：第 ${target} 步是条件步骤，没有响应`;
        }
        if (!message) continue;
        addWarning(ctx, {
          file: source.file || absPath,
          line: source.line,
          step: `${step.number}. ${step.name}`,
          expr: ref,
          message,
        });
      }
    }
  }
}

function addWarning(ctx, warning) {
  if (!ctx.warnings) ctx.warnings = [];
  if (!ctx.warningKeys) ctx.warningKeys = new Set();
  const key = `${warning.file}:${warning.line}:${warning.expr}`;
  if (ctx.warningKeys.has(key)) return;
  ctx.warningKeys.add(key);
  ctx.warnings.push(warning);
}

export async function checkTestFile(filePath, ctx = { stack: [] }) {
  const absPath = path.resolve(filePath);
  const text = await readText(absPath);
  return checkTestText(text, absPath, ctx);
}

/**
 * 与 checkTestFile 相同的静态校验，但正文由调用方给出（写盘前预检用）。
 * 引用的前置流程、接口文档、上传文件仍从磁盘读取。
 */
export async function checkTestText(text, absPath, ctx = { stack: [] }) {
  if (ctx.stack.includes(absPath)) {
    throw new TestFileError(
      `前置条件循环引用：${[...ctx.stack, absPath].map((item) => path.basename(item)).join(" → ")}`,
      { file: absPath },
    );
  }
  ctx.stack.push(absPath);
  try {
    const ast = parseTestFile(text, absPath);
    const paramsPath = path.resolve(path.dirname(absPath), ast.paramsRef);
    await loadParams(paramsPath, absPath);
    for (const ref of ast.preconditions.fileRefs) {
      await checkTestFile(path.resolve(path.dirname(absPath), ref.value), ctx);
    }
    const preSteps = await resolveStepDocs(ast.preconditions.steps, absPath, ctx);
    const steps = await resolveStepDocs(ast.steps, absPath, ctx);
    const docs = [...new Set([...preSteps, ...steps].filter((step) => step.doc).map((step) => step.doc.path))];
    const uploads = await checkUploads([...preSteps, ...steps]);
    const overrides = [...preSteps, ...steps].reduce(
      (sum, step) => sum + (step.overridesInfo ? step.overridesInfo.total : 0),
      0,
    );
    lintSteps(preSteps, absPath, ctx);
    lintSteps(steps, absPath, ctx);
    lintStepRefs(preSteps, absPath, ctx);
    lintStepRefs(steps, absPath, ctx);
    return { ast, absPath, paramsPath, docs, uploads, overrides, warnings: ctx.warnings || [] };
  } finally {
    ctx.stack.pop();
  }
}

/** 静态校验 file 类型 param 参数指向的文件是否存在；含 {模板} 的路径留到运行时再解析。 */
async function checkUploads(steps) {
  const uploads = [];
  for (const step of steps) {
    for (const row of step.form || []) {
      if (row.type !== "file") continue;
      if (/\{.+?\}/.test(row.example)) continue;
      const abs = resolveUploadPath(row.example, row);
      uploads.push(abs);
      try {
        await fs.access(abs);
      } catch {
        throw new TestFileError(`param 参数「${row.name}」的文件不存在：${abs}`, {
          file: row.file,
          line: row.line,
        });
      }
    }
  }
  return uploads;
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
    parsed = parseJson(raw);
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
