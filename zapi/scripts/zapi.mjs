import process from "node:process";
import { VERSION } from "./lib/report.mjs";
import { TestFileError } from "./lib/parser.mjs";
import { UsageError } from "./commands/args.mjs";
import { cmdNew, cmdNewDoc } from "./commands/scaffold.mjs";
import { cmdSet } from "./commands/set.mjs";
import { cmdRun } from "./commands/run.mjs";
import { cmdResults } from "./commands/results.mjs";
import { cmdReport } from "./commands/report.mjs";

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
  -v, --version     打印版本号并退出 0

退出码：0 成功；1 有步骤失败（report 读到失败报告同样返回 1）；2 用法/解析/配置错误`;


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
