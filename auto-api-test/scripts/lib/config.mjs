import fs from "node:fs/promises";
import path from "node:path";

import { TestFileError } from "./parser.mjs";

/**
 * 项目配置：项目根目录 .auto-api-test/config.json
 * 形如 { "apiPath": "docs/apiCollects", "autoTestPath": "tests/api" }
 * 两个路径都相对 config.json 所在目录解析。
 */

export const CONFIG_DIR = ".auto-api-test";
export const CONFIG_FILE = "config.json";
export const CONFIG_EXAMPLE = '{"apiPath": "docs/apiCollects", "autoTestPath": "tests/api"}';
export const CONFIG_KEYS = ["apiPath", "autoTestPath"];
export const CONFIG_KEY_HINTS = {
  apiPath: "接口文档目录：new-doc 只写文件名时的落点，流程里「> xxx.md」的解析基准",
  autoTestPath: "测试流程默认目录：new 只给流程描述（或只给文件名）时的落点",
};

async function isFile(target) {
  try {
    const stat = await fs.stat(target);
    return stat.isFile();
  } catch {
    return false;
  }
}

function normalizePathValue(value) {
  return typeof value === "string" ? value.trim() : "";
}

async function readConfigFile(configPath) {
  let raw;
  try {
    raw = await fs.readFile(configPath, "utf8");
  } catch (err) {
    throw new TestFileError(`接口集合配置读取失败：${configPath}（${err.code || err.message}）`);
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new TestFileError(`接口集合配置不是合法 JSON：${configPath}（${err.message}）`);
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new TestFileError(`接口集合配置必须是 JSON 对象：${configPath}`);
  }
  return parsed;
}

function buildConfig(configPath, rootDir, parsed) {
  const apiPath = normalizePathValue(parsed.apiPath);
  const autoTestPath = normalizePathValue(parsed.autoTestPath);
  return {
    configPath,
    rootDir,
    raw: parsed,
    apiPath: apiPath || null,
    apiDir: apiPath ? path.resolve(rootDir, apiPath) : null,
    autoTestPath: autoTestPath || null,
    autoTestDir: autoTestPath ? path.resolve(rootDir, autoTestPath) : null,
  };
}

async function loadConfig(configPath, rootDir) {
  const parsed = await readConfigFile(configPath);
  return buildConfig(configPath, rootDir, parsed);
}

async function walkUp(start) {
  let dir = path.resolve(start);
  for (;;) {
    const configPath = path.join(dir, CONFIG_DIR, CONFIG_FILE);
    if (await isFile(configPath)) return loadConfig(configPath, dir);
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/**
 * 从 cwd 向上查找 .auto-api-test/config.json；找不到再退到测试文件所在目录向上查找。
 * 返回 null 表示项目没有声明配置。
 * 配置里只写了 autoTestPath、没写 apiPath 时同样返回（apiPath/apiDir 为 null），
 * 需要接口文档的能力再调用 requireApiConfig 校验。
 */
export async function findApiConfig({ cwd = process.cwd(), flowFile = null } = {}) {
  const starts = [cwd];
  if (flowFile) starts.push(path.dirname(path.resolve(flowFile)));
  for (const start of starts) {
    const found = await walkUp(start);
    if (found) return found;
  }
  return null;
}

/** 需要接口集合时调用：找不到配置或缺少 apiPath 直接报错，文案里带创建方法。 */
export async function requireApiConfig(options = {}) {
  const config = await findApiConfig(options);
  if (!config) {
    throw new TestFileError(
      `未找到 ${CONFIG_DIR}/${CONFIG_FILE}：引用接口文档前，请先在项目根目录创建该文件并声明 apiPath（示例：${CONFIG_EXAMPLE}）`,
      { file: options.flowFile || null },
    );
  }
  if (!config.apiPath) {
    throw new TestFileError(`接口集合配置缺少 apiPath：${config.configPath}（示例：${CONFIG_EXAMPLE}）`);
  }
  return config;
}

/** 校验 apiPath 指向的目录真实存在。 */
export async function assertApiDir(config) {
  if (!config.apiPath) {
    throw new TestFileError(`接口集合配置缺少 apiPath：${config.configPath}（示例：${CONFIG_EXAMPLE}）`);
  }
  let stat;
  try {
    stat = await fs.stat(config.apiDir);
  } catch {
    throw new TestFileError(`接口集合目录不存在：${config.apiDir}（来自 ${config.configPath} 的 apiPath）`);
  }
  if (!stat.isDirectory()) {
    throw new TestFileError(`接口集合路径不是目录：${config.apiDir}（来自 ${config.configPath} 的 apiPath）`);
  }
}

/**
 * set 子命令：把配置项写进 .auto-api-test/config.json。
 * 已有配置就写最近的一份（保留其他键），没有就在 cwd 下新建。
 */
export async function setConfigValue({ name, value, cwd = process.cwd() }) {
  if (!CONFIG_KEYS.includes(name)) {
    throw new TestFileError(`未知配置项：${name}（支持：${CONFIG_KEYS.join("、")}）`);
  }
  const trimmed = String(value ?? "").trim();
  if (!trimmed) {
    throw new TestFileError(`配置项 ${name} 的值不能为空（示例：set ${name} "${name === "apiPath" ? "docs/apiCollects" : "tests/api"}"）`);
  }
  const existing = await findApiConfig({ cwd });
  const configPath = existing ? existing.configPath : path.join(path.resolve(cwd), CONFIG_DIR, CONFIG_FILE);
  const rootDir = path.dirname(path.dirname(configPath));
  const parsed = existing ? { ...existing.raw } : {};
  parsed[name] = trimmed;
  await fs.mkdir(path.dirname(configPath), { recursive: true });
  await fs.writeFile(configPath, `${JSON.stringify(parsed, null, 2)}\n`, "utf8");
  return buildConfig(configPath, rootDir, parsed);
}

/**
 * 解析步骤里的文档引用：
 * - 绝对路径：原样使用；
 * - ./ 或 ../ 开头：相对测试文件所在目录；
 * - 其他：相对 apiPath 目录。
 */
export function resolveDocPath(refValue, flowAbsPath, config) {
  const value = String(refValue).trim();
  if (path.isAbsolute(value)) return value;
  if (value.startsWith("./") || value.startsWith("../")) {
    return path.resolve(path.dirname(flowAbsPath), value);
  }
  return path.resolve(config.apiDir, value);
}
