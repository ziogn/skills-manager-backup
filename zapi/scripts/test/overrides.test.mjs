import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pickOverrides, buildReportData } from "../lib/report.mjs";

const CLI = fileURLToPath(new URL("../zapi.mjs", import.meta.url));
const ROOT = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));
const INFO = { total: 1, replaced: ["userId"], added: [], sections: {} };

test("pickOverrides：只认带 total 的汇总，parser 的原始表格数组不算", () => {
  assert.equal(pickOverrides({ overridesInfo: INFO, overrides: { body: [] } }), INFO);
  assert.equal(pickOverrides({ overrides: INFO }), INFO);
  assert.equal(pickOverrides({ overrides: { headers: [], body: [{ name: "userId" }] } }), null);
  assert.equal(pickOverrides({}), null);
  assert.equal(pickOverrides({ overridesInfo: null, overrides: null }), null);
});

test("buildReportData 与 HTML 同源：只有 overrides 时 JSON 也带覆盖信息", () => {
  const data = buildReportData({
    flow: { ast: { title: "覆盖同源" }, absPath: "/tmp/x.md" },
    steps: [{ section: "测试流程", number: 2, name: "创建订单", kind: "interface", url: "/api/orders", overrides: INFO }],
    summary: { total: 1, passed: 1, failed: 0, skipped: 0, durationMs: 1, assertions: { total: 0, passed: 0, failed: 0 } },
    generatedAt: new Date(2026, 0, 1, 0, 0, 0),
  });
  assert.equal(data.steps[0].overrides.total, 1);
  assert.deepEqual(data.steps[0].overrides.replaced, ["userId"]);
});

test("run --check --json 的覆盖计数与步骤明细都来自同一个汇总", () => {
  const result = spawnSync(process.execPath, [CLI, "run", path.resolve(ROOT, "examples/api-flow.md"), "--check", "--json"], {
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  const data = JSON.parse(result.stdout);
  assert.equal(data.overrides, 2, "覆盖计数不能因为步骤挂在 overrides 上而丢");
  assert.equal(data.steps, 4, "check 模式的 steps 是计数，不是明细数组");
});
