import process from "node:process";
import { findApiConfig, setConfigValue, CONFIG_KEYS, CONFIG_KEY_HINTS } from "../lib/config.mjs";
import { UsageError, parseArgs } from "./args.mjs";
import { dirExists } from "./scaffold.mjs";

export async function cmdSet(args) {
  const { positional, flags } = parseArgs(args, { command: "set" });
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

