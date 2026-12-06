#!/usr/bin/env node
import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { runTestFile, checkTestFile, collectSteps, summarize, persistParams } from "./lib/runner.mjs";
import { writeReport, VERSION } from "./lib/report.mjs";
import { createFlow, createApiDoc } from "./lib/scaffold.mjs";
import { listResults, pruneResults } from "./lib/results.mjs";
import { loadReport, formatReportText, countAssertions } from "./lib/inspect.mjs";
import { findApiConfig, setConfigValue, CONFIG_KEYS, CONFIG_KEY_HINTS, CONFIG_EXAMPLE } from "./lib/config.mjs";
import { TestFileError } from "./lib/parser.mjs";
import { stringifyJson } from "./lib/json.mjs";

const USAGE = `zapi — 把 Markdown 接口测试流程跑成 HTML 响应报告

用法：
  node scripts/zapi.mjs new [path] [流程描述] [--force] [--name <名称>]
  node scripts/zapi.mjs new-doc <path|接口描述> [接口描述] [--url <路径>] [--method <方法>] [--force]
  node scripts/zapi.mjs set [变量名] [变量值] [--json]
  node scripts/zapi.mjs run <path> [--timeout <ms>] [--json] [--persist-params]
  node scripts/zapi.mjs run <path> --check
  node scripts/zapi.mjs results <path> [--json]
  node scripts/zapi.mjs results <path> --prune [--keep <n>]
  node scripts/zapi.mjs report <path> [--file <报告>] [--assertions] [--body] [--full] [--json]

子命令：
  new      新增测试流程 Markdown 文件；流程描述按行写「1. 名称 方法 /路径」，用「前置: ./x.md」声明前置流程
           设置了 autoTestPath 时可以省略 path，只写流程描述，文件落到 autoTestPath 目录
  new-doc  新增接口文档 Markdown 文件；只写文件名时落到 .zapi/config.json 的 apiPath 目录
           给 --url 时按「接口描述-路径-方法.md」命名规范推导文件名，并预填 url 段
  set      读写 .zapi/config.json 的配置项（apiPath、autoTestPath）；不带参数时列出当前配置
  run      解析并执行测试流程，结果写入 Markdown 同级 response/ 目录
  results  列出该 Markdown 文件已有的全部响应结果
  report   读取最新（或指定）HTML 报告，打印步骤、断言与响应摘要，不必打开 HTML

选项：
  --timeout <ms>    单次请求超时，默认 30000
  --check           只做静态校验，不发请求（含接口文档引用）
  --json            输出机器可读 JSON
  --persist-params  把「=> param.xxx」写入的公共参数回写到 JSON 文件
  --force           new / new-doc 覆盖已存在文件
  --name <名称>     new 省略 path 时指定文件名（默认取流程描述里第一个接口步骤名）
  --url <路径>      new-doc 接口路径，按命名规范推导文件名并预填 url 段
  --method <方法>   new-doc 请求方式，默认 GET
  --prune           results 删除旧报告，默认只保留最新 1 份
  --keep <n>        --prune 保留份数，0 表示全部删除
  --file <报告>     report 指定报告文件名或路径，默认最新
  --assertions      report 展开全部断言（默认只展开失败项）
  --body            report 展开全部响应体（默认只展开失败步骤）
  --full            report 不截断响应体
  -h, --help        打印本用法并退出 0（子命令后同样可用）

退出码：0 成功；1 有步骤失败（report 读到失败报告同样返回 1）；2 用法/解析/配置错误`;

const BOOLEAN_FLAGS = new Set([
  "force",
  "check",
  "json",
  "help",
  "persist-params",
  "prune",
  "assertions",
  "body",
  "full",
]);
const VALUE_FLAGS = new Set(["timeout", "keep", "file", "name", "url", "method"]);
const ALL_FLAGS = new Set([...BOOLEAN_FLAGS, ...VALUE_FLAGS]);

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
  if (rest.includes("--help") || rest.includes("-h")) {
    console.log(USAGE);
    return 0;
  }
  if (command === "new") return cmdNew(rest);
  if (command === "new-doc") return cmdNewDoc(rest);
  if (command === "set") return cmdSet(rest);
  if (command === "run") return cmdRun(rest);
  if (command === "results") return cmdResults(rest);
  if (command === "report") return cmdReport(rest);
  throw new UsageError(`未知子命令：${command}`);
}

async function cmdNew(args) {
  const { positional, flags } = parseArgs(args);
  const config = await findApiConfig({ cwd: process.cwd() });
  const autoTestDir = config ? config.autoTestDir : null;
  const { target, description } = splitNewArgs(positional, autoTestDir);
  if (!target && !autoTestDir) {
    throw new UsageError(
      'new 需要目标路径，例如：new examples/order-flow.md "1. 登录 POST /api/auth/login"；' +
        '也可以先 set autoTestPath，再只写流程描述：new "1. 登录 POST /api/auth/login"',
    );
  }
  const result = await createFlow({
    target,
    description,
    force: Boolean(flags.force),
    defaultDir: autoTestDir,
    name: flags.name,
  });
  console.log(`已创建：${result.path}`);
  if (result.usedDefaultDir) {
    console.log(`存放目录：${path.dirname(result.path)}（来自 ${config.configPath} 的 autoTestPath）`);
  }
  console.log(`接口步骤：${result.steps} 个`);
  console.log(`前置条件：${result.preconditions} 个`);
  console.log(
    `公共参数：${result.paramsPath}${result.createdParams ? "（已创建空对象，请补充 baseUrl 等公共参数）" : ""}`,
  );
  if (result.ignored.length > 0) {
    console.log(`未识别的描述行（已忽略）：${result.ignored.join("；")}`);
  }
  console.log(`下一步：编辑 Markdown 后运行 node scripts/zapi.mjs run ${result.path}`);
  return 0;
}

/**
 * new 的参数拆分：
 * - 没设置 autoTestPath：第一个位置参数就是 path（保持旧行为）；
 * - 设置了 autoTestPath：第一个参数像路径（.md、含目录、./ 开头）才当 path，
 *   否则整串当流程描述，文件落到 autoTestPath，文件名取第一个接口步骤名或 --name。
 */
function splitNewArgs(positional, autoTestDir) {
  if (positional.length === 0) return { target: null, description: "" };
  const first = positional[0];
  if (!autoTestDir) {
    if (looksLikeDescriptionStart(first)) {
      throw new UsageError(
        'new 需要目标路径：new <path> "1. 登录 POST /api/auth/login"；' +
          '如果只想写流程描述，请先设置默认目录：set autoTestPath "tests/api"',
      );
    }
    return { target: first, description: joinDescription(positional.slice(1)) };
  }
  // 描述行优先判断：像「1. 登录 POST /api/auth/login」这种带斜杠的描述不能被当成路径。
  if (looksLikeDescriptionStart(first)) return { target: null, description: joinDescription(positional) };
  if (looksLikePath(first)) return { target: first, description: joinDescription(positional.slice(1)) };
  if (/\s/.test(first)) return { target: null, description: joinDescription(positional) };
  return { target: first, description: joinDescription(positional.slice(1)) };
}

function looksLikePath(value) {
  if (!value) return false;
  if (/\.md$/i.test(value)) return true;
  if (value.includes("/") || value.includes("\\")) return true;
  if (value.startsWith(".") || value.startsWith("~")) return true;
  return path.isAbsolute(value);
}

function looksLikeDescriptionStart(value) {
  return /^\d+[.、)]/.test(value) || /^前置(?:条件)?\s*[:：]/.test(value);
}

function joinDescription(parts) {
  if (parts.length === 0) return "";
  if (parts.length === 1) return parts[0];
  // 未加引号时 shell 会把「1. 登录 POST /api/x」拆成多个参数，用空格拼回一行；
  // 多个带引号的描述行则按行拼接。
  if (/^\d+[.、)]$/.test(parts[0]) || /^前置(?:条件)?\s*[:：]$/.test(parts[0])) return parts.join(" ");
  return parts.join("\n");
}

async function cmdSet(args) {
  const { positional, flags } = parseArgs(args);
  const [name, ...rest] = positional;
  if (!name) {
    const config = await findApiConfig({ cwd: process.cwd() });
    if (flags.json) {
      console.log(
        JSON.stringify(
          {
            configPath: config ? config.configPath : null,
            values: config ? Object.fromEntries(CONFIG_KEYS.map((key) => [key, config.raw[key] ?? null])) : {},
            resolved: config ? { apiPath: config.apiDir, autoTestPath: config.autoTestDir } : {},
          },
          null,
          2,
        ),
      );
      return 0;
    }
    if (!config) {
      console.log("当前项目还没有 .zapi/config.json");
      console.log('设置方式：node scripts/zapi.mjs set apiPath "docs/apiCollects"');
      console.log('          node scripts/zapi.mjs set autoTestPath "tests/api"');
      return 0;
    }
    console.log(`配置文件：${config.configPath}`);
    for (const key of CONFIG_KEYS) {
      const value = config.raw[key];
      const resolved = key === "apiPath" ? config.apiDir : config.autoTestDir;
      console.log(`  ${key}：${value ? `${value}（${resolved}）` : "（未设置）"}`);
      console.log(`    ${CONFIG_KEY_HINTS[key]}`);
    }
    return 0;
  }
  if (!CONFIG_KEYS.includes(name)) {
    throw new UsageError(`未知配置项：${name}（支持：${CONFIG_KEYS.join("、")}）`);
  }
  if (rest.length === 0) {
    const config = await findApiConfig({ cwd: process.cwd() });
    const value = config ? config.raw[name] : undefined;
    if (flags.json) {
      console.log(
        JSON.stringify(
          { key: name, value: value ?? null, configPath: config ? config.configPath : null },
          null,
          2,
        ),
      );
      return 0;
    }
    if (!value) {
      console.log(`${name}：未设置（配置文件：${config ? config.configPath : "无"}）`);
      console.log(`设置方式：node scripts/zapi.mjs set ${name} "<值>"`);
      return 0;
    }
    const resolved = name === "apiPath" ? config.apiDir : config.autoTestDir;
    console.log(`${name}：${value}`);
    console.log(`解析目录：${resolved}`);
    console.log(`配置文件：${config.configPath}`);
    return 0;
  }
  const value = rest.join(" ");
  const config = await setConfigValue({ name, value, cwd: process.cwd() });
  const resolved = name === "apiPath" ? config.apiDir : config.autoTestDir;
  const exists = await dirExists(resolved);
  if (flags.json) {
    console.log(
      JSON.stringify(
        { ok: true, key: name, value: config.raw[name], configPath: config.configPath, resolved, exists },
        null,
        2,
      ),
    );
    return 0;
  }
  console.log(`已设置：${name} = ${config.raw[name]}`);
  console.log(`配置文件：${config.configPath}`);
  console.log(`解析目录：${resolved}`);
  if (!exists) {
    console.log(`提示：目录还不存在，运行前请先创建：mkdir -p "${resolved}"`);
  }
  if (name === "autoTestPath") {
    console.log('下一步：new 只写流程描述即可，例如 node scripts/zapi.mjs new "1. 登录 POST /api/auth/login"');
  }
  return 0;
}

async function dirExists(target) {
  try {
    const stat = await fs.stat(target);
    return stat.isDirectory();
  } catch {
    return false;
  }
}

async function cmdNewDoc(args) {
  const { positional, flags } = parseArgs(args);
  const target = positional[0];
  const url = typeof flags.url === "string" ? flags.url : null;
  if (!target && !url) {
    throw new UsageError(
      'new-doc 需要目标路径或接口描述，例如：new-doc login "用户登录"；' +
        '按命名规范生成：new-doc "添加用户" --url /api/student/add --method POST',
    );
  }
  const description = positional.slice(1).join(" ");
  const config = await findApiConfig({ cwd: process.cwd() });
  if (config && !config.apiPath) {
    throw new TestFileError(`接口集合配置缺少 apiPath：${config.configPath}（示例：${CONFIG_EXAMPLE}）`);
  }
  const result = await createApiDoc({
    target,
    description,
    force: Boolean(flags.force),
    apiDir: config ? config.apiDir : null,
    url,
    method: typeof flags.method === "string" ? flags.method : null,
  });
  console.log(`已创建：${result.path}`);
  console.log(`接口描述：${result.title}`);
  if (config) {
    console.log(`接口集合：${config.apiDir}（来自 ${config.configPath}）`);
  } else {
    console.log("提示：项目还没有 .zapi/config.json，测试流程暂时无法引用该文档");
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

async function cmdResults(args) {
  const { positional, flags } = parseArgs(args);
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

async function cmdReport(args) {
  const { positional, flags } = parseArgs(args);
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

function displayPath(file) {
  const rel = path.relative(process.cwd(), file);
  return rel && !rel.startsWith("..") ? rel : file;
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
      const body = arg.slice(2);
      const eq = body.indexOf("=");
      const key = eq < 0 ? body : body.slice(0, eq);
      const inline = eq < 0 ? undefined : body.slice(eq + 1);
      if (!ALL_FLAGS.has(key)) {
        throw new UsageError(`未知选项：--${key}${suggestFlag(key)}`);
      }
      if (inline !== undefined) {
        if (BOOLEAN_FLAGS.has(key)) {
          throw new UsageError(`--${key} 是开关选项，不接受值（实际是 --${key}=${inline}）`);
        }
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
      } else {
        throw new UsageError(`--${key} 需要一个值`);
      }
      continue;
    }
    positional.push(arg);
  }
  return { positional, flags };
}

/** 未知选项时给一个最接近的候选，避免把 --persist-params 拼错后静默失效。 */
function suggestFlag(key) {
  const candidates = [...ALL_FLAGS].filter((flag) => {
    if (Math.abs(flag.length - key.length) > 3) return false;
    return flag.startsWith(key.slice(0, 3)) || key.startsWith(flag.slice(0, 3));
  });
  if (candidates.length === 0) return "";
  return `（是想写 --${candidates[0]} 吗？）`;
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
