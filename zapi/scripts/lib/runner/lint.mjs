import fs from "node:fs/promises";
import path from "node:path";
import { parseTestFile, TestFileError } from "../parser.mjs";
import { resolveTemplate } from "../dsl.mjs";
import { parseJson } from "../json.mjs";
import { pickOverrides } from "../report.mjs";
import { resolveUploadPath } from "./http.mjs";
import { resolveStepDocs } from "./doc.mjs";
import { enterFlow } from "./context.mjs";

export const LINT_RULES = [
  {
    pattern: /\.size\b/,
    message: (expr) =>
      `断言「${expr}」使用了 .size：JSON 响应里没有该属性，断言可能恒真；数组请用 .length`,
  },
];

export function lintSteps(steps, absPath, ctx) {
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

export function stepRefSources(step) {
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

export const STEP_REF_RE = /\{(\d+)\.([^{}]*)\}/g;

/** 静态检查 {N.response...} 引用：越界、前向引用、指向条件步骤都只会在运行时才炸。 */

export function lintStepRefs(steps, absPath, ctx) {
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

export function addWarning(ctx, warning) {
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

async function checkTestText(text, absPath, ctx = { stack: [] }) {
  enterFlow(ctx, absPath);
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
      (sum, step) => {
        const info = pickOverrides(step);
        return sum + (info ? info.total : 0);
      },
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

export async function checkUploads(steps) {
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

export async function readText(file) {
  try {
    return await fs.readFile(file, "utf8");
  } catch (err) {
    throw new TestFileError(`无法读取文件：${file}（${err.code || err.message}）`, { file });
  }
}

export async function loadParams(paramsPath, sourceFile) {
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
