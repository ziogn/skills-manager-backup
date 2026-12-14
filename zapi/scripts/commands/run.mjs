import path from "node:path";
import { runTestFile, checkTestFile, collectSteps, summarize, persistParams } from "../lib/runner.mjs";
import { writeReport, VERSION, pickOverrides } from "../lib/report.mjs";
import { loadReport, formatReportText, countAssertions } from "../lib/inspect.mjs";
import { TestFileError } from "../lib/parser.mjs";
import { UsageError, parseArgs } from "./args.mjs";
import { displayPath } from "./format.mjs";

export async function cmdRun(args) {
  const { positional, flags } = parseArgs(args);
  const target = positional[0];
  if (!target) {
    throw new UsageError("run 需要 Markdown 文件路径，例如：run examples/user-flow.md");
  }
  if (flags.check) {
    try {
      const result = await checkTestFile(target);
      const preSteps = result.ast.preconditions.steps;
      const flowSteps = result.ast.steps;
      const preCount = preSteps.length;
      const flowCount = flowSteps.length;
      const preConditionCount = preSteps.filter((step) => step.kind === "condition").length;
      const flowConditionCount = flowSteps.filter((step) => step.kind === "condition").length;
      const conditionCount = preConditionCount + flowConditionCount;
      const branchCount = [...preSteps, ...flowSteps].reduce(
        (sum, step) => sum + (step.branch ? step.branch.length : 0),
        0,
      );
      const preRefs = result.ast.preconditions.fileRefs.length;
      if (flags.json) {
        console.log(
          JSON.stringify(
            {
              ok: true,
              file: result.absPath,
              steps: preCount + flowCount,
              flowSteps: flowCount,
              preconditionSteps: preCount,
              conditionSteps: conditionCount,
              branches: branchCount,
              preconditionFiles: preRefs,
              apiDocs: result.docs.length,
              uploads: result.uploads.length,
              overrides: result.overrides,
              params: result.paramsPath,
              warnings: result.warnings,
            },
            null,
            2,
          ),
        );
        return 0;
      }
      console.log(`校验通过：${result.absPath}`);
      console.log(
        `接口步骤：${preCount + flowCount - conditionCount} 个（测试流程 ${
          flowCount - flowConditionCount
        }，前置条件 ${preCount - preConditionCount}）`,
      );
      if (conditionCount > 0) {
        console.log(`条件步骤：${conditionCount} 个（条件分支引用 ${branchCount} 处）`);
      }
      if (preRefs > 0) console.log(`前置流程：${preRefs} 个文件引用`);
      if (result.docs.length > 0) console.log(`接口文档：${result.docs.length} 个引用`);
      if (result.uploads.length > 0) console.log(`上传文件：${result.uploads.length} 个`);
      if (result.overrides > 0) console.log(`覆盖参数：${result.overrides} 项`);
      console.log(`公共参数：${result.paramsPath}`);
      for (const warning of result.warnings) {
        console.log(`提示：${warning.message}（${displayPath(warning.file)}:${warning.line}）`);
      }
      return 0;
    } catch (err) {
      if (flags.json && err instanceof TestFileError) {
        console.log(
          JSON.stringify(
            {
              ok: false,
              file: path.resolve(target),
              error: err.format(),
            },
            null,
            2,
          ),
        );
        return 2;
      }
      throw err;
    }
  }
  if (flags.timeout !== undefined && typeof flags.timeout !== "string") {
    throw new UsageError("--timeout 需要毫秒数");
  }
  const timeoutMs = flags.timeout === undefined ? 30000 : Number(flags.timeout);
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new UsageError(`--timeout 必须是正整数毫秒，实际是 ${flags.timeout}`);
  }
  const flow = await runTestFile(target, { timeoutMs });
  const steps = collectSteps(flow);
  const summary = summarize(steps);
  const generatedAt = new Date();
  const reportPath = await writeReport({ flow, steps, summary, generatedAt });

  let persisted = null;
  if (flags["persist-params"]) {
    const paramsPath = path.resolve(path.dirname(flow.absPath), flow.ast.paramsRef);
    persisted = await persistParams({ paramsPath, params: flow.params, assigned: flow.assigned });
  }

  if (flags.json) {
    console.log(
      JSON.stringify(
        {
          flow: flow.ast.title,
          file: flow.absPath,
          report: reportPath,
          paramsPersisted: persisted,
          summary,
          steps: steps.map((step) => ({
            section: step.section,
            number: step.number,
            name: step.name,
            kind: step.kind || "interface",
            doc: step.doc || null,
            overrides: pickOverrides(step),
            method: step.method,
            url: step.url,
            branch: (step.branch || []).map((ref) => ({
              number: ref.number,
              expected: Boolean(ref.expected),
            })),
            conditionResult:
              step.conditionResult === true ? true : step.conditionResult === false ? false : null,
            conditions: (step.conditions || []).map((item) => ({
              number: item.number,
              expr: item.expr,
              message: item.message || "",
              passed: Boolean(item.passed),
              valueText: item.valueText ?? null,
              error: item.error || null,
            })),
            skippedReason: step.skippedReason || null,
            status: step.status,
            durationMs: step.durationMs,
            error: step.error,
            responseCode: step.response ? step.response.code : null,
            assertions: (step.assertions || []).map((item) => ({
              expr: item.expr,
              message: item.message,
              origin: item.origin || null,
              passed: Boolean(item.passed),
              error: item.error || null,
            })),
            failedOps: [...(step.preOps || []), ...(step.postOps || [])]
              .filter((op) => !op.passed)
              .map((op) => ({
                number: op.number,
                op: op.op,
                source: op.source,
                origin: op.origin || null,
                message: op.message || "",
                error: op.error || null,
              })),
          })),
        },
        null,
        2,
      ),
    );
  } else {
    console.log(`流程：${flow.ast.title}`);
    console.log(`文件：${flow.absPath}`);
    console.log(
      `步骤：${summary.passed} 通过 / ${summary.failed} 失败${
        summary.skipped > 0 ? ` / ${summary.skipped} 跳过` : ""
      } / 共 ${summary.total}`,
    );
    if (summary.assertions.total > 0) {
      console.log(`断言：${summary.assertions.passed}/${summary.assertions.total} 通过`);
    }
    console.log(`耗时：${summary.durationMs} ms`);
    for (const step of steps) {
      const mark = step.status === "passed" ? "✓" : step.status === "skipped" ? "-" : "✗";
      const counts = countAssertions([step]);
      const countText = counts.total > 0 ? `（断言 ${counts.passed}/${counts.total}）` : "";
      const conditionText =
        step.kind === "condition"
          ? `（条件 ${
              step.conditionResult === true
                ? "true"
                : step.conditionResult === false
                  ? "false"
                  : "未得出"
            }）`
          : "";
      const note =
        step.status === "skipped"
          ? ` — 跳过：${step.skippedReason || "所属条件分支不满足"}`
          : step.error
            ? ` — ${step.error}`
            : "";
      console.log(
        `  ${mark} [${step.section}] ${step.number}. ${step.name}${conditionText}${countText}${note}`,
      );
      for (const item of step.conditions || []) {
        if (item.passed) continue;
        const detail =
          item.error || item.message || (item.valueText != null ? `实际值：${item.valueText}` : "");
        console.log(`      条件 ✗：${item.expr}${detail ? ` — ${detail}` : ""}`);
      }
      for (const item of step.assertions || []) {
        if (item.passed) continue;
        const detail = item.error || item.message;
        console.log(`      断言 ✗：${item.expr}${detail ? ` — ${detail}` : ""}`);
      }
      for (const op of [...(step.preOps || []), ...(step.postOps || [])]) {
        if (op.passed) continue;
        console.log(`      操作 ✗：${op.number}. ${op.op} — ${op.error || op.message || "未通过"}`);
      }
    }
    console.log(`报告：${reportPath}`);
    if (persisted) {
      console.log(
        persisted.keys.length > 0
          ? `公共参数已回写：${persisted.path}（${persisted.keys.join("、")}）`
          : `公共参数未回写：本次没有「=> param.xxx」赋值（${persisted.path}）`,
      );
    }
  }
  return summary.failed > 0 ? 1 : 0;
}

