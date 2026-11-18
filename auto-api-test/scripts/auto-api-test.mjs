#!/usr/bin/env node
import path from "node:path";
import process from "node:process";
import { runTestFile, checkTestFile, collectSteps, summarize, persistParams } from "./lib/runner.mjs";
import { writeReport, VERSION } from "./lib/report.mjs";
import { createFlow, createApiDoc } from "./lib/scaffold.mjs";
import { listResults } from "./lib/results.mjs";
import { findApiConfig } from "./lib/config.mjs";
import { TestFileError } from "./lib/parser.mjs";

const USAGE = `auto-api-test — 把 Markdown 接口测试流程跑成 HTML 响应报告

用法：
  node scripts/auto-api-test.mjs new <path> [流程描述] [--force]
  node scripts/auto-api-test.mjs new-doc <path> [接口描述] [--force]
  node scripts/auto-api-test.mjs run <path> [--timeout <ms>] [--json] [--persist-params]
  node scripts/auto-api-test.mjs run <path> --check
  node scripts/auto-api-test.mjs results <path> [--json]

子命令：
  new      新增测试流程 Markdown 文件；流程描述按行写「1. 名称 方法 /路径」，用「前置: ./x.md」声明前置流程
  new-doc  新增接口文档 Markdown 文件；只写文件名时落到 .auto-api-test/config.json 的 apiPath 目录
  run      解析并执行测试流程，结果写入 Markdown 同级 response/ 目录
  results  列出该 Markdown 文件已有的全部响应结果

选项：
  --timeout <ms>    单次请求超时，默认 30000
  --check           只做静态校验，不发请求（含接口文档引用）
  --json            输出机器可读 JSON
  --persist-params  把「=> param.xxx」写入的公共参数回写到 JSON 文件
  --force           new / new-doc 覆盖已存在文件

退出码：0 成功；1 有步骤失败；2 用法/解析/配置错误`;

const BOOLEAN_FLAGS = new Set(["force", "check", "json", "help", "persist-params"]);
const VALUE_FLAGS = new Set(["timeout"]);

class UsageError extends Error {}

async function main(argv) {
  const [command, ...rest] = argv;
  if (!command || command === "-h" || command === "--help" || command === "help") {
    console.log(USAGE);
    return 0;
  }
  if (command === "--version" || command === "-v") {
    console.log(VERSION);
    return 0;
  }
  if (command === "new") return cmdNew(rest);
  if (command === "new-doc") return cmdNewDoc(rest);
  if (command === "run") return cmdRun(rest);
  if (command === "results") return cmdResults(rest);
  throw new UsageError(`未知子命令：${command}`);
}

async function cmdNew(args) {
  const { positional, flags } = parseArgs(args);
  const target = positional[0];
  if (!target) {
    throw new UsageError('new 需要目标路径，例如：new examples/order-flow.md "1. 登录 POST /api/auth/login"');
  }
  const description = positional.slice(1).join(" ");
  const result = await createFlow({ target, description, force: Boolean(flags.force) });
  console.log(`已创建：${result.path}`);
  console.log(`接口步骤：${result.steps} 个`);
  console.log(`前置条件：${result.preconditions} 个`);
  console.log(
    `公共参数：${result.paramsPath}${result.createdParams ? "（已创建空对象，请补充 baseUrl 等公共参数）" : ""}`,
  );
  if (result.ignored.length > 0) {
    console.log(`未识别的描述行（已忽略）：${result.ignored.join("；")}`);
  }
  console.log(`下一步：编辑 Markdown 后运行 node scripts/auto-api-test.mjs run ${result.path}`);
  return 0;
}

async function cmdNewDoc(args) {
  const { positional, flags } = parseArgs(args);
  const target = positional[0];
  if (!target) {
    throw new UsageError('new-doc 需要目标路径，例如：new-doc login "用户登录"');
  }
  const description = positional.slice(1).join(" ");
  const config = await findApiConfig({ cwd: process.cwd() });
  const result = await createApiDoc({
    target,
    description,
    force: Boolean(flags.force),
    apiDir: config ? config.apiDir : null,
  });
  console.log(`已创建：${result.path}`);
  console.log(`接口描述：${result.title}`);
  if (config) {
    console.log(`接口集合：${config.apiDir}（来自 ${config.configPath}）`);
  } else {
    console.log("提示：项目还没有 .auto-api-test/config.json，测试流程暂时无法引用该文档");
  }
  console.log(`下一步：补全 11 个二级标题，然后在测试流程里写「> ${path.basename(result.path)}」`);
  return 0;
}

async function cmdRun(args) {
  const { positional, flags } = parseArgs(args);
  const target = positional[0];
  if (!target) {
    throw new UsageError("run 需要 Markdown 文件路径，例如：run examples/user-flow.md");
  }
  if (flags.check) {
    try {
      const result = await checkTestFile(target);
      const preCount = result.ast.preconditions.steps.length;
      const flowCount = result.ast.steps.length;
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
              preconditionFiles: preRefs,
              apiDocs: result.docs.length,
              uploads: result.uploads.length,
              overrides: result.overrides,
              params: result.paramsPath,
            },
            null,
            2,
          ),
        );
        return 0;
      }
      console.log(`校验通过：${result.absPath}`);
      console.log(`接口步骤：${preCount + flowCount} 个（测试流程 ${flowCount}，前置条件 ${preCount}）`);
      if (preRefs > 0) console.log(`前置流程：${preRefs} 个文件引用`);
      if (result.docs.length > 0) console.log(`接口文档：${result.docs.length} 个引用`);
      if (result.uploads.length > 0) console.log(`上传文件：${result.uploads.length} 个`);
      if (result.overrides > 0) console.log(`覆盖参数：${result.overrides} 项`);
      console.log(`公共参数：${result.paramsPath}`);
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
            method: step.method,
            url: step.url,
            status: step.status,
            durationMs: step.durationMs,
            error: step.error,
          })),
        },
        null,
        2,
      ),
    );
  } else {
    console.log(`流程：${flow.ast.title}`);
    console.log(`文件：${flow.absPath}`);
    console.log(`步骤：${summary.passed} 通过 / ${summary.failed} 失败 / 共 ${summary.total}`);
    console.log(`耗时：${summary.durationMs} ms`);
    for (const step of steps) {
      const mark = step.status === "passed" ? "✓" : "✗";
      console.log(`  ${mark} [${step.section}] ${step.number}. ${step.name}${step.error ? ` — ${step.error}` : ""}`);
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

async function cmdResults(args) {
  const { positional, flags } = parseArgs(args);
  const target = positional[0];
  if (!target) {
    throw new UsageError("results 需要 Markdown 文件路径，例如：results examples/user-flow.md");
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

function parseArgs(args) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "--") {
      positional.push(...args.slice(i + 1));
      break;
    }
    if (arg.startsWith("--")) {
      const [key, inline] = arg.slice(2).split("=");
      if (inline !== undefined) {
        flags[key] = inline;
        continue;
      }
      if (BOOLEAN_FLAGS.has(key)) {
        flags[key] = true;
        continue;
      }
      const next = args[i + 1];
      if (next !== undefined && !next.startsWith("--")) {
        flags[key] = next;
        i += 1;
      } else if (VALUE_FLAGS.has(key)) {
        throw new UsageError(`--${key} 需要一个值`);
      } else {
        flags[key] = true;
      }
      continue;
    }
    positional.push(arg);
  }
  return { positional, flags };
}

function formatDisplayTime(stamp) {
  if (!/^\d{14}$/.test(stamp)) return stamp;
  return `${stamp.slice(0, 4)}-${stamp.slice(4, 6)}-${stamp.slice(6, 8)} ${stamp.slice(8, 10)}:${stamp.slice(
    10,
    12,
  )}:${stamp.slice(12, 14)}`;
}

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function displayWidth(text) {
  let width = 0;
  for (const char of String(text)) {
    width += /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE6F\uFF00-\uFF60\uFFE0-\uFFE6]/.test(
      char,
    )
      ? 2
      : 1;
  }
  return width;
}

function printTable(header, rows) {
  const widths = header.map((cell, index) =>
    Math.max(displayWidth(cell), ...rows.map((row) => displayWidth(row[index]))),
  );
  const render = (cells) =>
    cells
      .map((cell, index) => cell + " ".repeat(Math.max(0, widths[index] - displayWidth(cell))))
      .join("  ");
  console.log(render(header));
  console.log(widths.map((width) => "-".repeat(width)).join("  "));
  for (const row of rows) console.log(render(row));
}

main(process.argv.slice(2))
  .then((code) => {
    process.exitCode = code;
  })
  .catch((err) => {
    if (err instanceof TestFileError) {
      console.error(`错误：${err.format()}`);
      process.exitCode = 2;
      return;
    }
    if (err instanceof UsageError) {
      console.error(`错误：${err.message}\n`);
      console.error(USAGE);
      process.exitCode = 2;
      return;
    }
    console.error(`错误：${err && err.message ? err.message : String(err)}`);
    process.exitCode = 2;
  });
