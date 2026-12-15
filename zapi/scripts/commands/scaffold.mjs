import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { createFlow, createApiDoc } from "../lib/scaffold.mjs";
import { findApiConfig, CONFIG_EXAMPLE } from "../lib/config.mjs";
import { TestFileError } from "../lib/parser.mjs";
import { UsageError, parseArgs } from "./args.mjs";

/** new 缺目标路径时的唯一文案：设置默认目录与显式传 path 两种写法都覆盖。 */
const NEW_NEEDS_TARGET =
  'new 需要目标路径，例如：new examples/order-flow.md "1. 登录 POST /api/auth/login"；' +
  '只想按流程描述建文件时，先 set autoTestPath "tests/api"，再执行 new "1. 登录 POST /api/auth/login"';

export async function cmdNew(args) {
  const { positional, flags } = parseArgs(args, { command: "new" });
  const config = await findApiConfig({ cwd: process.cwd() });
  const autoTestDir = config ? config.autoTestDir : null;
  const { target, description } = splitNewArgs(positional, autoTestDir);
  if (!target && !autoTestDir) throw new UsageError(NEW_NEEDS_TARGET);
  if (target && flags.name !== undefined) {
    throw new UsageError(`--name 只在省略目标路径时生效（已给出目标路径：${target}）`);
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
    if (looksLikeDescriptionStart(first)) throw new UsageError(NEW_NEEDS_TARGET);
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


export async function dirExists(target) {
  try {
    const stat = await fs.stat(target);
    return stat.isDirectory();
  } catch {
    return false;
  }
}

export async function cmdNewDoc(args) {
  const { positional, flags } = parseArgs(args, { command: "new-doc" });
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
