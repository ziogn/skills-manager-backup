import fs from "node:fs/promises";
import path from "node:path";
import { listResults } from "./results.mjs";
import { parseJson, stringifyJson } from "./json.mjs";

/**
 * report 子命令：读取 HTML 报告里内嵌的结构化数据，打印步骤、断言与响应摘要。
 * 报告由 lib/report.mjs 写入 <script type="application/json" id="zapi-data">，
 * 这里不解析 HTML 结构，避免样式改动导致读取失败。
 */

const DATA_RE = /<script type="application\/json" id="zapi-data">([\s\S]*?)<\/script>/;

export class ReportError extends Error {
  constructor(message) {
    super(message);
    this.name = "ReportError";
  }
}

/**
 * 读取一份报告。
 * - target 是 .html：直接读该文件；
 * - target 是 Markdown：读同级 response/ 下最新的报告，可用 file 指定文件名或路径。
 */
export async function loadReport({ target, file = null }) {
  const reportPath = await resolveReportPath({ target, file });
  const html = await fs.readFile(reportPath, "utf8");
  const match = DATA_RE.exec(html);
  if (!match) {
    return { report: reportPath, legacy: true, meta: readMeta(html) };
  }
  let data;
  try {
    data = parseJson(match[1]);
  } catch (err) {
    throw new ReportError(`报告内嵌数据不是合法 JSON：${reportPath}（${err.message}）`);
  }
  return { report: reportPath, legacy: false, ...data };
}

async function resolveReportPath({ target, file }) {
  const abs = path.resolve(target);
  if (/\.html?$/i.test(abs)) {
    if (!(await isFile(abs))) throw new ReportError(`报告不存在：${abs}`);
    return abs;
  }
  const { dir, items } = await listResults(abs);
  if (items.length === 0) {
    throw new ReportError(`暂无响应结果：${dir}（先运行 run ${target}）`);
  }
  if (!file) return items[0].path;
  const candidate = path.isAbsolute(file) ? file : path.join(dir, file);
  if (await isFile(candidate)) return candidate;
  throw new ReportError(
    `报告不存在：${candidate}（可用：${items.map((item) => item.name).join("、")}）`,
  );
}

async function isFile(target) {
  try {
    const stat = await fs.stat(target);
    return stat.isFile();
  } catch {
    return false;
  }
}

/** 旧版报告没有内嵌数据，只能从 meta 标签里读摘要。 */
function readMeta(html) {
  const meta = (name) => {
    const pattern = new RegExp(`<meta\\s+name="${name}"\\s+content="([^"]*)"`, "i");
    const match = pattern.exec(html);
    return match ? match[1] : null;
  };
  const title = /<title>([^<]*)<\/title>/i.exec(html);
  return {
    flow: title ? title[1].replace(/\s*·\s*接口测试报告\s*$/, "") : null,
    status: meta("zapi:status"),
    summaryText: meta("zapi:summary"),
    generatedAt: meta("zapi:generated-at"),
  };
}

/** 文本摘要：默认只展开失败断言与失败操作，--assertions/--body 可展开全部。 */
export function formatReportText(report, { body = false, full = false, assertions = false } = {}) {
  const lines = [];
  lines.push(`报告：${report.report}`);
  if (report.legacy) {
    lines.push(`流程：${report.meta.flow || "未知"}`);
    lines.push(`生成：${report.meta.generatedAt || "未知"}`);
    lines.push(`结果：${report.meta.summaryText || "未知"}`);
    lines.push("提示：该报告由旧版本生成，缺少结构化数据；重新 run 可生成可解析报告。");
    return lines.join("\n");
  }
  const summary = report.summary || {};
  const statusLabel = report.status === "passed" ? "全部通过" : "存在失败";
  const statusSuffix = summary.skipped > 0 ? "" : `（${statusLabel}）`;
  lines.push(`流程：${report.flow}`);
  lines.push(`生成：${report.generatedAt}`);
  lines.push(
    `结果：${summary.passed ?? 0}/${summary.total ?? 0} 通过${
      summary.failed > 0 ? `，${summary.failed} 失败` : ""
    }${summary.skipped > 0 ? `，${summary.skipped} 跳过` : ""}${statusSuffix}`,
  );
  lines.push(`耗时：${summary.durationMs ?? 0} ms`);
  const totals = countAssertions(report.steps || []);
  if (totals.total > 0) lines.push(`断言：${totals.passed}/${totals.total} 通过`);
  lines.push("");
  for (const step of report.steps || []) {
    const mark = step.status === "passed" ? "✓" : step.status === "skipped" ? "-" : "✗";
    const counts = countAssertions([step]);
    const countText = counts.total > 0 ? `  断言 ${counts.passed}/${counts.total}` : "";
    const target =
      step.kind === "condition"
        ? `条件 ${
            step.conditionResult === true
              ? "true"
              : step.conditionResult === false
                ? "false"
                : "未得出"
          }`
        : `${step.method} ${step.url}`;
    lines.push(
      `${mark} [${step.section}] ${step.number}. ${step.name}  ${target}  ${step.durationMs} ms${countText}`,
    );
    if (step.skippedReason) lines.push(`    跳过原因：${step.skippedReason}`);
    if (step.error) lines.push(`    步骤错误：${step.error}`);
    for (const item of step.conditions || []) {
      if (!assertions && item.passed) continue;
      const detail =
        item.error || item.message || (item.valueText != null ? `实际值：${item.valueText}` : "");
      lines.push(`    条件 ${item.passed ? "✓" : "✗"}：${item.expr}${detail ? ` — ${detail}` : ""}`);
    }
    for (const item of step.assertions || []) {
      if (!assertions && item.passed) continue;
      const detail = item.passed ? item.message : item.error || item.message;
      lines.push(`    断言 ${item.passed ? "✓" : "✗"}：${item.expr}${detail ? ` — ${detail}` : ""}`);
    }
    for (const op of [...(step.preOps || []), ...(step.postOps || [])]) {
      if (op.passed) continue;
      lines.push(
        `    操作 ${op.number}. ${op.op}：${op.source} — ${op.error || op.message || "未通过"}`,
      );
    }
    if (body || step.status === "failed") {
      const text = responseText(step.response);
      if (text) lines.push(`    响应 ${step.response.code}：${clip(text, full ? Infinity : 600)}`);
    }
  }
  return lines.join("\n");
}

export function countAssertions(steps) {
  const totals = { total: 0, passed: 0, failed: 0 };
  for (const step of steps) {
    for (const item of step.assertions || []) {
      totals.total += 1;
      if (item.passed) totals.passed += 1;
      else totals.failed += 1;
    }
  }
  return totals;
}

function responseText(response) {
  if (!response || response.body == null) return "";
  if (typeof response.body === "string") return response.body;
  try {
    return stringifyJson(response.body);
  } catch {
    return String(response.body);
  }
}

function clip(text, limit) {
  if (!Number.isFinite(limit) || text.length <= limit) return text;
  return `${text.slice(0, limit)}…（共 ${text.length} 字符，--full 查看全部）`;
}
