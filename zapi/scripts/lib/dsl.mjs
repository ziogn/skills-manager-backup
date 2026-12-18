/**
 * 断言 DSL：按 JS 语法求值，作用域只有 response / request / param / steps。
 * steps 以步骤序号为键，值为 { request, response, status, assertions }，供条件步骤引用前面的步骤。
 */

import { isRawNumber } from "./json.mjs";

class DslError extends Error {
  constructor(message) {
    super(message);
    this.name = "DslError";
  }
}

export class UndefinedVariableError extends Error {
  constructor(variable, detail) {
    super(`未定义：${variable}${detail ? `（${detail}）` : ""}`);
    this.name = "UndefinedVariableError";
    this.variable = variable;
  }
}

const compiled = new Map();

/**
 * 表达式唯一的编译入口：作用域就是这四个名字，改作用域只改这里。
 * 求值与语法校验（跑 --check 时）都走它，避免两处参数名各写一份。
 */
const SCOPE_KEYS = ["response", "request", "param", "steps"];

export function buildExpression(expr) {
  // eslint-disable-next-line no-new-func
  return new Function(...SCOPE_KEYS, `"use strict"; return (${expr});`);
}

export function evaluate(expr, scope = {}) {
  try {
    let fn = compiled.get(expr);
    if (!fn) {
      fn = buildExpression(expr);
      compiled.set(expr, fn);
    }
    return fn(scope.response ?? null, scope.request ?? null, scope.param ?? {}, scope.steps ?? {});
  } catch (err) {
    throw new DslError(`表达式执行失败：${expr}（${err && err.message ? err.message : String(err)}）`);
  }
}

export function getPath(object, pathText) {
  const parts = String(pathText).split(".").filter(Boolean);
  let current = object;
  for (const key of parts) {
    if (current == null || typeof current !== "object") return undefined;
    current = current[key];
  }
  return current;
}

export function setPath(object, pathText, value) {
  const parts = String(pathText).split(".").filter(Boolean);
  if (parts.length === 0) return;
  let current = object;
  for (let i = 0; i < parts.length - 1; i += 1) {
    const key = parts[i];
    if (current[key] == null || typeof current[key] !== "object") current[key] = {};
    current = current[key];
  }
  current[parts[parts.length - 1]] = value;
}

/**
 * 把字符串里的 {变量} 替换成实际值。
 * - {baseUrl} / {param.baseUrl}：公共参数
 * - {2.response.body.data.name}：第 2 步的响应
 * - {path参数}：path 参数（由调用方先放进 pathParams）
 * 不像变量的花括号（JSON 对象）原样保留。
 */
export function resolveTemplate(text, scope = {}) {
  let out = String(text);
  const pathParams = scope.pathParams || {};
  for (const [name, value] of Object.entries(pathParams)) {
    if (!name) continue;
    out = out.split(`{${name}}`).join(stringifyValue(value));
  }
  out = out.replace(/\{([^{}]*)\}/g, (match, rawInner) => {
    const inner = rawInner.trim();
    if (!inner) return match;
    const stepMatch = /^(\d+)\.(.+)$/.exec(inner);
    if (stepMatch) {
      const stepNumber = Number(stepMatch[1]);
      const expr = stepMatch[2].trim();
      const step = scope.steps instanceof Map ? scope.steps.get(stepNumber) : scope.steps && scope.steps[stepNumber];
      if (!step) throw new UndefinedVariableError(match, `第 ${stepNumber} 步不存在或尚未执行`);
      if (!step.response) throw new UndefinedVariableError(match, `第 ${stepNumber} 步没有响应`);
      const value = evaluate(expr, { response: step.response, request: step.request, param: scope.param });
      return stringifyValue(value);
    }
    if (/^[A-Za-z_$\u4e00-\u9fa5][\w$.\u4e00-\u9fa5]*$/.test(inner)) {
      const key = inner.startsWith("param.") ? inner.slice("param.".length) : inner;
      const value = getPath(scope.param, key);
      if (value === undefined) {
        throw new UndefinedVariableError(match, "公共参数与前置响应中都没有该字段");
      }
      return stringifyValue(value);
    }
    return match;
  });
  return out;
}

function stringifyValue(value) {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
    return String(value);
  }
  // 大整数 ID 回传时不能带引号，否则服务端收到的是字符串。
  if (isRawNumber(value)) return value.raw;
  return JSON.stringify(value);
}
