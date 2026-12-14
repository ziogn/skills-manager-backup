import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderReport } from "../lib/report.mjs";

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
