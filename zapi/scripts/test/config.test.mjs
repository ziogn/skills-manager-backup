import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseApiDoc, parseTestFile, TestFileError } from "../lib/parser.mjs";
import { resolveTemplate } from "../lib/dsl.mjs";
import { findApiConfig, requireApiConfig, resolveDocPath, setConfigValue } from "../lib/config.mjs";
import { mergeStepWithDoc, persistParams, runTestFile, summarize } from "../lib/runner.mjs";
import { renderReport } from "../lib/report.mjs";
import { isRawNumber, parseJson, stringifyJson } from "../lib/json.mjs";
import { apiDocFileName } from "../lib/scaffold.mjs";
import { CLI, FENCE, PARAM_HEADER, apiDocText, makeTempProject, uploadDocText, uploadFlowText, makeUploadProject, overrideDocText, overrideFlowText, makeOverrideProject, captureFetch, conditionFlowText, flagFetch, makeConditionProject } from "./helpers.mjs";

test("findApiConfig walks up from a nested directory", async () => {
  const root = await makeTempProject();
  await fs.mkdir(path.join(root, ".zapi"), { recursive: true });
  await fs.writeFile(
    path.join(root, ".zapi", "config.json"),
    JSON.stringify({ apiPath: "docs/apiCollects" }),
  );
  const nested = path.join(root, "a", "b", "c");
  await fs.mkdir(nested, { recursive: true });
  const config = await findApiConfig({ cwd: nested });
  assert.ok(config);
  assert.equal(config.apiDir, path.join(root, "docs", "apiCollects"));
  await fs.rm(root, { recursive: true, force: true });
});

test("requireApiConfig explains how to create the config", async () => {
  const root = await makeTempProject();
  await assert.rejects(
    () => requireApiConfig({ cwd: root }),
    (err) => err instanceof TestFileError && /未找到 \.zapi\/config\.json/.test(err.message),
  );
  await fs.rm(root, { recursive: true, force: true });
});

test("resolveDocPath resolves against apiPath unless ./ prefixed", () => {
  const config = { apiDir: "/proj/docs/apiCollects" };
  assert.equal(
    resolveDocPath("user-detail.md", "/proj/tests/flow.md", config),
    "/proj/docs/apiCollects/user-detail.md",
  );
  assert.equal(resolveDocPath("./local.md", "/proj/tests/flow.md", config), "/proj/tests/local.md");
  assert.equal(resolveDocPath("/abs/doc.md", "/proj/tests/flow.md", config), "/abs/doc.md");
});

test("setConfigValue 保留已有配置项并解析目录", async () => {
  const root = await makeTempProject();
  await fs.mkdir(path.join(root, ".zapi"), { recursive: true });
  await fs.writeFile(
    path.join(root, ".zapi", "config.json"),
    JSON.stringify({ apiPath: "docs/apiCollects" }),
  );
  const config = await setConfigValue({ name: "autoTestPath", value: "tests/api", cwd: root });
  assert.equal(config.raw.apiPath, "docs/apiCollects");
  assert.equal(config.raw.autoTestPath, "tests/api");
  assert.equal(config.autoTestDir, path.join(root, "tests", "api"));
  const saved = JSON.parse(await fs.readFile(path.join(root, ".zapi", "config.json"), "utf8"));
  assert.deepEqual(saved, { apiPath: "docs/apiCollects", autoTestPath: "tests/api" });
  await assert.rejects(
    () => setConfigValue({ name: "unknown", value: "x", cwd: root }),
    /未知配置项/,
  );
  await assert.rejects(
    () => setConfigValue({ name: "apiPath", value: "  ", cwd: root }),
    /不能为空/,
  );
  await fs.rm(root, { recursive: true, force: true });
});

test("set 子命令写入配置并列出当前值", async () => {
  const root = await makeTempProject();
  const created = spawnSync(process.execPath, [CLI, "set", "autoTestPath", "tests/api"], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(created.status, 0);
  assert.match(created.stdout, /已设置：autoTestPath = tests\/api/);
  assert.match(created.stdout, /目录还不存在/);
  const saved = JSON.parse(await fs.readFile(path.join(root, ".zapi", "config.json"), "utf8"));
  assert.deepEqual(saved, { autoTestPath: "tests/api" });

  const second = spawnSync(process.execPath, [CLI, "set", "apiPath", "docs/apiCollects"], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(second.status, 0);
  const merged = JSON.parse(await fs.readFile(path.join(root, ".zapi", "config.json"), "utf8"));
  assert.deepEqual(merged, { autoTestPath: "tests/api", apiPath: "docs/apiCollects" });

  const listed = spawnSync(process.execPath, [CLI, "set"], { cwd: root, encoding: "utf8" });
  assert.equal(listed.status, 0);
  assert.match(listed.stdout, /apiPath：docs\/apiCollects/);
  assert.match(listed.stdout, /autoTestPath：tests\/api/);

  const json = spawnSync(process.execPath, [CLI, "set", "--json"], { cwd: root, encoding: "utf8" });
  assert.equal(json.status, 0);
  const parsed = JSON.parse(json.stdout);
  assert.equal(parsed.values.autoTestPath, "tests/api");
  assert.equal(parsed.resolved.autoTestPath, path.join(root, "tests", "api"));

  const unknown = spawnSync(process.execPath, [CLI, "set", "foo", "bar"], { cwd: root, encoding: "utf8" });
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /未知配置项：foo/);
  await fs.rm(root, { recursive: true, force: true });
});

test("new 设置 autoTestPath 后可只写流程描述", async () => {
  const root = await makeTempProject();
  await fs.mkdir(path.join(root, ".zapi"), { recursive: true });
  await fs.writeFile(
    path.join(root, ".zapi", "config.json"),
    JSON.stringify({ autoTestPath: "tests/api" }),
  );
  const result = spawnSync(process.execPath, [CLI, "new", "1. 登录 POST /api/auth/login"], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(result.status, 0);
  const target = path.join(root, "tests", "api", "登录.md");
  assert.match(result.stdout, new RegExp(`已创建：${target.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
  assert.match(result.stdout, /存放目录：.*autoTestPath/);
  const text = await fs.readFile(target, "utf8");
  assert.match(text, /^# 登录$/m);
  assert.match(text, /POST \{baseUrl\}\/api\/auth\/login/);
  assert.ok(await fs.stat(path.join(root, "tests", "api", "params.json")));
  await fs.rm(root, { recursive: true, force: true });
});

test("new 设置 autoTestPath 后裸文件名落到默认目录，显式路径不受影响", async () => {
  const root = await makeTempProject();
  await fs.mkdir(path.join(root, ".zapi"), { recursive: true });
  await fs.writeFile(
    path.join(root, ".zapi", "config.json"),
    JSON.stringify({ autoTestPath: "tests/api" }),
  );
  const named = spawnSync(process.execPath, [CLI, "new", "login-flow", "1. 登录 POST /api/auth/login"], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(named.status, 0);
  assert.ok(await fs.stat(path.join(root, "tests", "api", "login-flow.md")));

  const explicit = spawnSync(process.execPath, [CLI, "new", "./explicit.md", "1. 登录 POST /api/auth/login"], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(explicit.status, 0);
  assert.ok(await fs.stat(path.join(root, "explicit.md")));

  const custom = spawnSync(
    process.execPath,
    [CLI, "new", "1. 查询 GET /api/users", "--name", "query-users"],
    { cwd: root, encoding: "utf8" },
  );
  assert.equal(custom.status, 0);
  assert.ok(await fs.stat(path.join(root, "tests", "api", "query-users.md")));
  await fs.rm(root, { recursive: true, force: true });
});

test("new 未设置 autoTestPath 时只写描述会提示先 set", async () => {
  const root = await makeTempProject();
  const result = spawnSync(process.execPath, [CLI, "new", "1. 登录 POST /api/auth/login"], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /set autoTestPath/);
  await fs.rm(root, { recursive: true, force: true });
});

test("apiDocFileName 按「接口描述-路径-方法」生成文件名", () => {
  assert.equal(
    apiDocFileName({ description: "添加用户", url: "/api/student/add", method: "POST" }),
    "添加用户-api-student-add-post.md",
  );
  assert.equal(
    apiDocFileName({ description: "查询用户详情", url: "{baseUrl}/api/users/{id}", method: "GET" }),
    "查询用户详情-api-users-{id}-get.md",
  );
});

test("new-doc --url 按命名规范生成文件并预填 url 段", async () => {
  const root = await makeTempProject();
  await fs.mkdir(path.join(root, ".zapi"), { recursive: true });
  await fs.mkdir(path.join(root, "docs", "apiCollects"), { recursive: true });
  await fs.writeFile(
    path.join(root, ".zapi", "config.json"),
    JSON.stringify({ apiPath: "docs/apiCollects" }),
  );
  const result = spawnSync(
    process.execPath,
    [CLI, "new-doc", "添加用户", "--url", "/api/student/add", "--method", "POST"],
    { cwd: root, encoding: "utf8" },
  );
  assert.equal(result.status, 0, result.stderr);
  const file = path.join(root, "docs", "apiCollects", "添加用户-api-student-add-post.md");
  const text = await fs.readFile(file, "utf8");
  assert.match(text, /^# 添加用户$/m);
  assert.match(text, /^POST \{baseUrl\}\/api\/student\/add$/m);
  await fs.rm(root, { recursive: true, force: true });
});

test("new-doc 在配置缺少 apiPath 时给出明确错误", async () => {
  const root = await makeTempProject();
  await fs.mkdir(path.join(root, ".zapi"), { recursive: true });
  await fs.writeFile(
    path.join(root, ".zapi", "config.json"),
    JSON.stringify({ autoTestPath: "tests/api" }),
  );
  const result = spawnSync(process.execPath, [CLI, "new-doc", "login", "用户登录"], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /接口集合配置缺少 apiPath/);
  await fs.rm(root, { recursive: true, force: true });
});
