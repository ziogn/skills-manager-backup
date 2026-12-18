import { listResults, pruneResults } from "../lib/results.mjs";
import { UsageError, parseArgs } from "./args.mjs";
import { formatDisplayTime, formatSize, printTable } from "./format.mjs";

export async function cmdResults(args) {
  const { positional, flags } = parseArgs(args, { command: "results" });
  const target = positional[0];
  if (!target) {
    throw new UsageError("results 需要 Markdown 文件路径，例如：results examples/user-flow.md");
  }
  if (flags.keep !== undefined && !flags.prune) {
    throw new UsageError("--keep 只能和 --prune 一起使用");
  }
  if (flags.prune) {
    const keep = flags.keep === undefined ? 1 : Number(flags.keep);
    if (!Number.isInteger(keep) || keep < 0) {
      throw new UsageError(`--keep 必须是不小于 0 的整数，实际是 ${flags.keep}`);
    }
    const result = await pruneResults(target, { keep });
    if (flags.json) {
      console.log(
        JSON.stringify(
          {
            dir: result.dir,
            stem: result.stem,
            keep: result.keep,
            kept: result.kept.map((item) => item.name),
            deleted: result.deleted.map((item) => item.name),
          },
          null,
          2,
        ),
      );
      return 0;
    }
    console.log(`响应结果：${result.dir}`);
    console.log(`保留 ${result.kept.length} 个，删除 ${result.deleted.length} 个`);
    for (const item of result.deleted) console.log(`  已删除：${item.name}`);
    return 0;
  }
  const { dir, stem, items } = await listResults(target);
  if (flags.json) {
    console.log(JSON.stringify({ dir, stem, items }, null, 2));
    return 0;
  }
  console.log(`响应结果：${dir}`);
  if (items.length === 0) {
    console.log("暂无响应结果。运行 run 子命令后会在这里生成 HTML 报告。");
    return 0;
  }
  console.log(`共 ${items.length} 个\n`);
  const header = ["序号", "文件名", "生成时间", "状态", "断言", "大小"];
  const rows = items.map((item, index) => [
    String(index + 1),
    item.name,
    formatDisplayTime(item.timestamp),
    item.status === "passed" ? "通过" : item.status === "failed" ? "失败" : "未知",
    item.summary,
    formatSize(item.size),
  ]);
  printTable(header, rows);
  return 0;
}

