import { loadReport, formatReportText } from "../lib/inspect.mjs";
import { stringifyJson } from "../lib/json.mjs";
import { UsageError, parseArgs } from "./args.mjs";

export async function cmdReport(args) {
  const { positional, flags } = parseArgs(args, { command: "report" });
  const target = positional[0];
  if (!target) {
    throw new UsageError("report 需要 Markdown 或 HTML 路径，例如：report examples/user-flow.md");
  }
  const report = await loadReport({ target, file: flags.file });
  if (flags.json) {
    console.log(stringifyJson(report, 2));
    return report.legacy ? 0 : report.status === "failed" ? 1 : 0;
  }
  console.log(
    formatReportText(report, {
      body: Boolean(flags.body),
      full: Boolean(flags.full),
      assertions: Boolean(flags.assertions),
    }),
  );
  const failed = report.legacy ? report.meta.status === "failed" : report.status === "failed";
  return failed ? 1 : 0;
}

