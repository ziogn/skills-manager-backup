import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderReport, buildReportData, serializeStep } from "../lib/report.mjs";
import { ALL_FLAGS, COMMAND_FLAGS } from "../commands/args.mjs";

const CLI = fileURLToPath(new URL("../zapi.mjs", import.meta.url));
const ROOT = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));
const pkg = JSON.parse(await fs.readFile(path.resolve(ROOT, "scripts/package.json"), "utf8"));

function usage() {
  const result = spawnSync(process.execPath, [CLI, "--help"], { encoding: "utf8" });
  assert.equal(result.status, 0);
  return result.stdout;
}

/** USAGE 里「子命令：」到「选项：」之间的命令行前缀，如 new / new-doc。 */
function usageCommands(text) {
  const block = text.split("子命令：")[1]?.split("选项：")[0] ?? "";
  const names = [];
  for (const line of block.split("\n")) {
    const match = /^ {2}([a-z][a-z-]*) {2,}\S/.exec(line);
    if (match) names.push(match[1]);
  }
  return names;
}

/** USAGE「用法：」段里每个子命令实际列出的选项（--help 每个子命令都能用，不写在用法行里）。 */
function usageCommandFlags(text) {
  const block = text.split("用法：")[1]?.split("子命令：")[0] ?? "";
  const flags = {};
  for (const line of block.split("\n")) {
    const match = /^ {2}node scripts\/zapi\.mjs ([a-z][a-z-]*)(.*)$/.exec(line);
    if (!match) continue;
    const [, command, rest] = match;
    flags[command] ??= new Set();
    for (const found of rest.matchAll(/--([a-z][a-z-]*)/g)) flags[command].add(found[1]);
  }
  return Object.fromEntries(Object.entries(flags).map(([command, set]) => [command, [...set].sort()]));
}

test("--help 的子命令集合与 references/cli.md 的章节一一对应", async () => {
  const cli = await fs.readFile(path.resolve(ROOT, "references/cli.md"), "utf8");
  const documented = [...cli.matchAll(/^## ([a-z][a-z-]*)/gm)].map((match) => match[1]);
  assert.deepEqual(usageCommands(usage()), documented);
});

test("--help 列出 -v/--version，且两者打印 package.json 版本", () => {
  assert.match(usage(), /^ {2}-v, --version {2,}打印版本号并退出 0$/m);
  for (const flag of ["--version", "-v"]) {
    const result = spawnSync(process.execPath, [CLI, flag], { encoding: "utf8" });
    assert.equal(result.status, 0);
    assert.equal(result.stdout.trim(), pkg.version);
  }
});

test("报告 HTML 的步骤区与内嵌 JSON 同源：L 步骤都在，覆盖项一致", async () => {
  const flow = { ast: { title: "单源校验" }, absPath: "/tmp/single-source.md" };
  const steps = [
    {
      section: "测试流程",
      number: 1,
      name: "查询用户详情",
      kind: "interface",
      method: "GET",
      methodInferred: false,
      url: "{baseUrl}/api/users/1",
      durationMs: 7,
      status: "passed",
      assertions: [],
      conditions: [],
      preOps: [],
      postOps: [],
      request: { method: "GET", url: "http://127.0.0.1/api/users/1", headers: {}, path: {}, query: {}, body: null, bodyType: "json" },
      response: { code: 200, statusText: "OK", headers: { "content-type": "application/json" }, body: { code: 0 }, durationMs: 6 },
      overridesInfo: { total: 2, replaced: ["id"], added: ["token"], sections: { query: { replaced: ["id"], added: ["token"] } } },
    },
  ];
  const summary = { total: 1, passed: 1, failed: 0, skipped: 0, durationMs: 7, assertions: { total: 0, passed: 0, failed: 0 } };
  const html = await renderReport({ flow, steps, summary, generatedAt: new Date(2026, 0, 1, 0, 0, 0) });
  const match = /<script type="application\/json" id="zapi-data">([\s\S]*?)<\/script>/.exec(html);
  assert.ok(match, "报告必须内嵌 zapi-data");
  const data = JSON.parse(match[1]);
  assert.equal(data.steps.length, 1);
  assert.equal(data.steps[0].name, "查询用户详情");
  assert.equal(data.steps[0].overrides.total, 2);
  assert.deepEqual(data.steps[0].overrides.added, ["token"]);
  assert.match(html, /<h2><span class="step-no">测试流程 1\.<\/span> 查询用户详情<\/h2>/);
  assert.match(html, /覆盖 2 项/);
  assert.match(html, /title="覆盖参数：id、token"/);
});

test("run --json 与报告内嵌数据共用一份步骤字段映射", async () => {
  const step = {
    section: "测试流程",
    number: 1,
    name: "查询用户详情",
    kind: "interface",
    method: "GET",
    url: "{baseUrl}/api/users/1",
    durationMs: 7,
    status: "passed",
    assertions: [{ expr: "response.code == 200", message: "ok", passed: true }],
    conditions: [],
    preOps: [],
    postOps: [],
    request: { method: "GET", url: "http://127.0.0.1/api/users/1", headers: {}, path: {}, query: {}, body: null, bodyType: "json" },
    response: { code: 200, statusText: "OK", headers: {}, body: { code: 0 }, durationMs: 6 },
  };
  const full = serializeStep(step);
  const slim = serializeStep(step, { full: false });
  for (const key of Object.keys(slim)) {
    if (key === "responseCode" || key === "failedOps") continue;
    assert.ok(key in full, `run --json 的字段 ${key} 也要出现在报告内嵌数据里`);
  }
  assert.equal("request" in slim || "response" in slim || "preOps" in slim, false, "run --json 不该带请求响应明细");
  assert.equal(slim.responseCode, 200);
  assert.deepEqual(slim.failedOps, []);
  const embedded = buildReportData({ flow: { ast: { title: "T" }, absPath: "/tmp/t.md" }, steps: [step], summary: { total: 1, passed: 1, failed: 0, skipped: 0 } });
  assert.deepEqual(embedded.steps[0], full, "报告内嵌步骤必须与 serializeStep 输出逐字段一致");
  const runSource = await fs.readFile(path.resolve(ROOT, "scripts/commands/run.mjs"), "utf8");
  assert.match(runSource, /serializeStep\(step, \{ full: false \}\)/, "run --json 必须复用 serializeStep");
  assert.equal(runSource.includes("section: step.section"), false, "run.mjs 不该再手写一份字段映射");
});

test("每个子命令只接受自己文档里列出的选项", () => {
  const commands = usageCommands(usage());
  assert.deepEqual(Object.keys(COMMAND_FLAGS).sort(), [...commands].sort(), "COMMAND_FLAGS 与 --help 的子命令要一一对应");
  for (const [command, flags] of Object.entries(COMMAND_FLAGS)) {
    for (const flag of flags) assert.ok(ALL_FLAGS.has(flag), `${command} 登记的 --${flag} 不在全局选项表里`);
  }
  const known = new Set(Object.values(COMMAND_FLAGS).flat());
  const help = usage();
  for (const flag of ALL_FLAGS) {
    assert.ok(known.has(flag), `全局选项 --${flag} 没有任何子命令认领`);
    assert.ok(help.includes(`--${flag}`), `USAGE 没有列出 --${flag}`);
  }
  const documentedFlags = usageCommandFlags(help);
  assert.deepEqual(Object.keys(documentedFlags).sort(), Object.keys(COMMAND_FLAGS).sort(), "USAGE 用法行要覆盖所有子命令");
  for (const [command, flags] of Object.entries(COMMAND_FLAGS)) {
    const expected = flags.filter((flag) => flag !== "help").sort();
    assert.deepEqual(documentedFlags[command], expected, `子命令 ${command} 的用法行选项要与 COMMAND_FLAGS 一致`);
  }
  assert.equal(help.split("用法：")[1].split("子命令：")[0].includes("--version"), false, "用法行不该列 --version");
  const cases = [
    [["new", "x.md", "--json"], /选项 --json 不能用于 new 子命令/],
    [["results", "x.md", "--timeout", "500"], /选项 --timeout 不能用于 results 子命令/],
    [["set", "--prune"], /选项 --prune 不能用于 set 子命令/],
    [["report", "x.md", "--force"], /选项 --force 不能用于 report 子命令/],
    [["run", "x.md", "--url", "/x"], /选项 --url 不能用于 run 子命令/],
    [["run", "x.md", "--method", "PATCH"], /选项 --method 不能用于 run 子命令/],
    [["new-doc", "x.md", "--name", "y"], /选项 --name 不能用于 new-doc 子命令/],
  ];
  for (const [argv, expected] of cases) {
    const result = spawnSync(process.execPath, [CLI, ...argv], { encoding: "utf8" });
    assert.equal(result.status, 2, `${argv.join(" ")} 应退出 2`);
    assert.match(result.stderr, expected);
  }
});

test("new 同时给目标路径与 --name 时报用法错误，不再静默忽略", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "zapi-name-"));
  try {
    const result = spawnSync(
      process.execPath,
      [CLI, "new", path.join(dir, "x.md"), "1. 登录 POST /api/auth/login", "--name", "别的名字"],
      { encoding: "utf8" },
    );
    assert.equal(result.status, 2, "--name 与目标路径同时出现应退出 2");
    assert.match(result.stderr, /--name 只在省略目标路径时生效/);
    await assert.rejects(fs.readFile(path.join(dir, "x.md"), "utf8"));
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
