import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { walkFiles } from "./helpers.mjs";

const CLI = fileURLToPath(new URL("../zapi.mjs", import.meta.url));
const ROOT = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));

function check(flow) {
  const result = spawnSync(process.execPath, [CLI, "run", path.resolve(ROOT, "examples", flow), "--check", "--json"], {
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

function checkText(flow) {
  const result = spawnSync(process.execPath, [CLI, "run", path.resolve(ROOT, "examples", flow), "--check"], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

const read = (rel) => fs.readFile(path.resolve(ROOT, rel), "utf8");

test("--check 的输出与 references/checklist.md 承诺的文案一致", async () => {
  assert.match(checkText("api-flow.md"), /接口文档：4 个引用/);
  assert.match(checkText("api-flow.md"), /覆盖参数：2 项/);
  assert.match(checkText("conditional-flow.md"), /条件步骤：2 个（条件分支引用 7 处）/);
  assert.match(checkText("user-flow.md"), /接口步骤：4 个（测试流程 3，前置条件 1）/);
  const checklist = await read("references/checklist.md");
  for (const line of ["接口文档：4 个引用」「覆盖参数：2 项", "条件步骤：2 个（条件分支引用 7 处）"]) {
    assert.ok(checklist.includes(line), `checklist.md 应写明实际输出：${line}`);
  }
});

test("文档里的步骤总数等于 前置流程 + 前置条件 + 测试流程", async () => {
  const login = check("login-flow.md").steps;
  const user = check("user-flow.md");
  const cond = check("conditional-flow.md");
  const api = check("api-flow.md");
  assert.equal(login + user.preconditionSteps + user.flowSteps, 5, "user-flow 共 5 步");
  assert.equal(login + cond.preconditionSteps + cond.flowSteps, 8, "conditional-flow 共 8 步");
  assert.equal(login + api.preconditionSteps + api.flowSteps, 5, "api-flow 共 5 步");
  const readme = await read("README.md");
  assert.ok(readme.includes("步骤：5 通过 / 0 失败 / 共 5"), "README.md 的冒烟输出要写 5 步");
  const expectedCond = "6 通过 / 0 失败 / 2 跳过 / 共 8";
  for (const rel of ["references/checklist.md", "scripts/README.md"]) {
    assert.ok((await read(rel)).includes(expectedCond), `${rel} 的条件流程输出要与实际一致`);
  }
});

test("断言数与条件步骤数跨文档一致", async () => {
  const cond = check("conditional-flow.md");
  assert.equal(cond.conditionSteps, 2);
  assert.equal(cond.branches, 7);
  const docs = await Promise.all(["README.md", "references/checklist.md", "scripts/README.md"].map(read));
  const hits = docs.filter((text) => text.includes("断言：14/14 通过")).length;
  assert.equal(hits, 3, "user-flow 的断言数在三份文档里要一致");
  assert.ok(docs[1].includes("2 个条件步骤") || docs[1].includes("条件步骤：2 个"));
});

test("占位符表、模板与校验器三方一致", async () => {
  const readme = await read("scripts/README.md");
  const table = readme.split("## HTML 模板占位符")[1].split("## Markdown 模板")[0];
  const documented = new Set([...table.matchAll(/`(\{\{[A-Z_]+\}\})`/g)].map((m) => m[1]));
  const template = await read("templates/response.html");
  const used = new Set([...template.matchAll(/(\{\{[A-Z_]+\}\})/g)].map((m) => m[1]));
  for (const name of used) assert.ok(documented.has(name), `模板用了未登记的占位符 ${name}`);
  const report = await read("scripts/lib/report.mjs");
  const required = /const REQUIRED_PLACEHOLDERS = \[([\s\S]*?)\]/.exec(report)[1];
  for (const [, name] of required.matchAll(/"([A-Z_]+)"/g)) {
    assert.ok(documented.has(`{{${name}}}`), `校验器要求的 {{${name}}} 没写进占位符表`);
    assert.ok(template.includes(`{{${name}}}`), `模板缺少校验器要求的 {{${name}}}`);
  }
  assert.ok(documented.has("{{SIDEBAR}}") && /可选/.test(table.split("{{SIDEBAR}}")[1].split("\n")[0]), "{{SIDEBAR}} 要标可选");
});
test("模块表、目录树与真实脚本文件一致", async () => {
  const scripts = path.resolve(ROOT, "scripts");
  const actual = new Set();
  for (const full of await walkFiles(scripts)) {
    if (!full.endsWith(".mjs")) continue;
    const rel = path.relative(scripts, full).split(path.sep).join("/");
    if (rel.startsWith("test/")) continue;
    actual.add(rel);
  }
  const readme = await read("scripts/README.md");
  const table = readme.split("## 模块")[1].split("## HTML 模板占位符")[0];
  const documented = new Set([...table.matchAll(/^\| `([^`]+\.mjs)`/gm)].map((m) => m[1]));
  for (const rel of actual) assert.ok(documented.has(rel), `README 模块表漏了 scripts/${rel}`);
  for (const rel of documented) assert.ok(actual.has(rel), `README 模块表登记了不存在的 scripts/${rel}`);
  const tree = (await read("SKILL.md")).split("## 目录结构")[1].split("```")[1];
  for (const dir of ["commands/", "lib/", "test/"]) assert.ok(tree.includes("├── " + dir) || tree.includes("└── " + dir), `SKILL.md 目录结构要列出 ${dir}`);
  const maintenance = await read("references/maintenance.md");
  assert.ok(maintenance.includes("脚本文件新增或移动"), "维护文档要提醒同步目录结构与模块表");
});

function pickPort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

function startMock(port) {
  const child = spawn(process.execPath, [path.resolve(ROOT, "examples", "mock-server.mjs")], {
    env: { ...process.env, MOCK_PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const ready = new Promise((resolve, reject) => {
    let output = "";
    const timer = setTimeout(() => reject(new Error(`mock 服务 10s 内未就绪：${output}`)), 10000);
    child.stdout.on("data", (chunk) => {
      output += chunk;
      if (output.includes("mock server:")) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.stderr.on("data", (chunk) => {
      output += chunk;
    });
    child.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`mock 服务提前退出（${code}）：${output}`));
    });
  });
  return { child, ready };
}

test("user-flow 实跑 14/14 断言，文档承诺有执行证据", { timeout: 60000 }, async () => {
  const port = await pickPort();
  const mock = startMock(port);
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "zapi-doc-"));
  try {
    await mock.ready;
    await fs.cp(path.resolve(ROOT, "examples"), root, { recursive: true });
    await fs.rm(path.join(root, "response"), { recursive: true, force: true });
    const paramsPath = path.join(root, "params.json");
    const params = JSON.parse(await fs.readFile(paramsPath, "utf8"));
    await fs.writeFile(paramsPath, JSON.stringify({ ...params, baseUrl: `http://127.0.0.1:${port}` }, null, 2));
    const result = spawnSync(process.execPath, [CLI, "run", path.join(root, "user-flow.md")], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /步骤：5 通过 \/ 0 失败 \/ 共 5/);
    assert.match(result.stdout, /断言：14\/14 通过/);
  } finally {
    mock.child.kill("SIGTERM");
    await fs.rm(root, { recursive: true, force: true });
  }
});
