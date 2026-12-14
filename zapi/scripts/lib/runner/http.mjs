import fs from "node:fs/promises";
import path from "node:path";
import { StepError } from "./errors.mjs";
import { resolveTemplate, UndefinedVariableError } from "../dsl.mjs";
import { parseJson, stringifyJson, scalarText, RawNumber } from "../json.mjs";

export function resolveRow(row, scope, label) {
  try {
    return resolveTemplate(row.example, scope);
  } catch (err) {
    if (err instanceof UndefinedVariableError) {
      throw new StepError(`${label}「${row.name}」引用了${err.message}`);
    }
    throw err;
  }
}

export function isEmpty(value) {
  return value === undefined || value === null || (typeof value === "string" && value.trim() === "");
}

export function coerce(raw, type, name) {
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

export function appendQuery(url, query) {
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

export async function sendRequest(request, ctx) {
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

export function getHeader(headers, name) {
  const target = name.toLowerCase();
  const key = Object.keys(headers).find((item) => item.toLowerCase() === target);
  return key ? headers[key] : "";
}

/** 取 Content-Type 的媒体类型部分（去掉 charset 等参数）。 */

export function mediaType(value) {
  if (!value) return "";
  return String(value).split(";")[0].trim().toLowerCase();
}

/**
 * param 参数的编码方式由 Content-Type 决定：
 * multipart/form-data → multipart；application/x-www-form-urlencoded 或未声明 → urlencoded。
 * 未声明 Content-Type 但含 file 类型参数时按 multipart 处理。
 */

export function resolveFormEncoding(headers, hasFile) {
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

export function resolveUploadPath(raw, row) {
  const value = String(raw).trim();
  if (path.isAbsolute(value)) return value;
  const base = row.file ? path.dirname(row.file) : process.cwd();
  return path.resolve(base, value);
}

/** 把 param 参数（可能含 a.b 嵌套）编码成 application/x-www-form-urlencoded。 */

export function encodeForm(form) {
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

export async function buildFormData(request) {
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

export function hasHeader(headers, name) {
  const target = name.toLowerCase();
  return Object.keys(headers).some((key) => key.toLowerCase() === target);
}
