import fs from "node:fs/promises";
import path from "node:path";

import { TestFileError } from "./parser.mjs";

/**
 * 接口集合配置：项目根目录 .auto-api-test/config.json
 * 形如 { "apiPath": "docs/apiCollects" }，apiPath 相对 config.json 所在目录解析。
 */

export const CONFIG_DIR = ".auto-api-test";
export const CONFIG_FILE = "config.json";
export const CONFIG_EXAMPLE = '{"apiPath": "docs/apiCollects"}';

async function isFile(target) {
  try {
    const stat = await fs.stat(target);
    return stat.isFile();
  } catch {
    return false;
  }
}

async function loadConfig(configPath, rootDir) {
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
  const apiPath = typeof parsed.apiPath === "string" ? parsed.apiPath.trim() : "";
  if (!apiPath) {
    throw new TestFileError(`接口集合配置缺少 apiPath：${configPath}（示例：${CONFIG_EXAMPLE}）`);
  }
  return {
    configPath,
    rootDir,
    apiPath,
    apiDir: path.resolve(rootDir, apiPath),
  };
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
 * 返回 null 表示项目没有声明接口集合。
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

/** 需要接口集合时调用：找不到配置直接报错，文案里带创建方法。 */
export async function requireApiConfig(options = {}) {
  const config = await findApiConfig(options);
  if (!config) {
    throw new TestFileError(
      `未找到 ${CONFIG_DIR}/${CONFIG_FILE}：引用接口文档前，请先在项目根目录创建该文件并声明 apiPath（示例：${CONFIG_EXAMPLE}）`,
      { file: options.flowFile || null },
    );
  }
  return config;
}

/** 校验 apiPath 指向的目录真实存在。 */
export async function assertApiDir(config) {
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
