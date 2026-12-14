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

test("报告标出被覆盖的参数", async () => {
  const html = await renderReport({
    flow: { ast: { title: "覆盖示例" }, absPath: "/tmp/override-flow.md" },
    steps: [
      {
        section: "测试流程",
        number: 1,
        name: "创建订单",
        status: "passed",
        method: "POST",
        url: "http://127.0.0.1:1/api/orders",
        durationMs: 1,
        doc: { path: "/tmp/order.md", title: "创建订单" },
        overrides: {
          total: 1,
          replaced: ["userId"],
          added: [],
          sections: {
            headers: { replaced: [], added: [] },
            pathParams: { replaced: [], added: [] },
            query: { replaced: [], added: [] },
            form: { replaced: [], added: [] },
            body: { replaced: ["userId"], added: [] },
          },
        },
        request: {
          method: "POST",
          url: "http://127.0.0.1:1/api/orders",
          headers: {},
          path: {},
          query: {},
          body: { userId: 7 },
          bodyType: "json",
          bodyText: '{"userId":7}',
        },
        response: { code: 200, statusText: "OK", durationMs: 1, headers: {}, body: { code: 0 } },
        assertions: [],
      },
    ],
    summary: { total: 1, passed: 1, failed: 0, durationMs: 1 },
  });
  assert.match(html, /override-ref/);
  assert.match(html, /覆盖 1 项/);
  assert.match(html, /覆盖参数：userId（覆盖）/);
});

test("报告内嵌结构化数据，断言明细可直接解析", async () => {
  const html = await renderReport({
    flow: { ast: { title: "内嵌数据" }, absPath: "/tmp/embedded-flow.md" },
    steps: [
      {
        section: "测试流程",
        number: 1,
        name: "查询",
        status: "failed",
        method: "GET",
        url: "http://127.0.0.1:1/api/x",
        durationMs: 5,
        request: { method: "GET", url: "http://127.0.0.1:1/api/x", headers: {}, path: {}, query: {}, body: null },
        response: { code: 200, statusText: "OK", durationMs: 5, headers: {}, body: { text: "</script><b>x</b>" } },
        assertions: [
          { expr: "response.code == 200", message: "响应异常", origin: "flow", passed: true },
          { expr: "response.body.code == 0", message: "业务码异常", origin: "flow", passed: false, error: "期望 0，实际 1" },
        ],
        preOps: [],
        postOps: [],
      },
    ],
    summary: { total: 1, passed: 0, failed: 1, durationMs: 5, assertions: { total: 2, passed: 1, failed: 1 } },
  });
  const match = /<script type="application\/json" id="zapi-data">([\s\S]*?)<\/script>/.exec(html);
  assert.ok(match, "报告应包含内嵌数据");
  const data = JSON.parse(match[1]);
  assert.equal(data.flow, "内嵌数据");
  assert.equal(data.status, "failed");
  assert.deepEqual(data.summary.assertions, { total: 2, passed: 1, failed: 1 });
  assert.equal(data.steps[0].assertions[1].passed, false);
  assert.equal(data.steps[0].response.code, 200);
  assert.equal(data.steps[0].response.body.text, "</script><b>x</b>");
  assert.ok(html.includes("\\u003c/script>"), "响应体里的 < 应转义，避免提前闭合 script");
});

test("report 子命令读取指定 HTML 报告并返回失败退出码", async () => {
  const root = await makeTempProject();
  const payload = {
    version: "1.3.0",
    flow: "demo",
    file: "/tmp/demo.md",
    generatedAt: "2026-01-01 00:00:00",
    status: "failed",
    summary: { total: 1, passed: 0, failed: 1, durationMs: 3, assertions: { total: 1, passed: 0, failed: 1 } },
    steps: [
      {
        section: "测试流程",
        number: 1,
        name: "查询",
        method: "GET",
        url: "http://127.0.0.1:1/api/x",
        durationMs: 3,
        status: "failed",
        error: null,
        request: null,
        response: { code: 500, body: { code: 1 } },
        assertions: [
          { expr: "response.code == 200", message: "响应异常", origin: "flow", passed: false, error: "期望 200，实际 500" },
        ],
        preOps: [],
        postOps: [],
      },
    ],
  };
  const file = path.join(root, "demo-20260101000000.html");
  await fs.writeFile(
    file,
    `<html><body><script type="application/json" id="zapi-data">${JSON.stringify(payload)}</script></body></html>`,
  );
  const result = spawnSync(process.execPath, [CLI, "report", file], { encoding: "utf8" });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /断言 ✗：response\.code == 200/);
  assert.match(result.stdout, /响应 500/);
  const json = spawnSync(process.execPath, [CLI, "report", file, "--json"], { encoding: "utf8" });
  assert.equal(json.status, 1);
  assert.equal(JSON.parse(json.stdout).steps[0].assertions[0].passed, false);
  await fs.rm(root, { recursive: true, force: true });
});

test("results --prune 只保留最新报告", async () => {
  const root = await makeTempProject();
  const dir = path.join(root, "response");
  await fs.mkdir(dir, { recursive: true });
  for (const stamp of ["20260101000000", "20260102000000", "20260103000000"]) {
    await fs.writeFile(path.join(dir, `demo-${stamp}.html`), "<html></html>");
  }
  await fs.writeFile(path.join(root, "demo.md"), "# demo\n");
  const result = spawnSync(
    process.execPath,
    [CLI, "results", path.join(root, "demo.md"), "--prune", "--keep", "2"],
    { encoding: "utf8" },
  );
  assert.equal(result.status, 0);
  assert.match(result.stdout, /保留 2 个，删除 1 个/);
  assert.deepEqual((await fs.readdir(dir)).sort(), ["demo-20260102000000.html", "demo-20260103000000.html"]);
  await fs.rm(root, { recursive: true, force: true });
});

test("report 兼容没有内嵌数据的旧报告", async () => {
  const root = await makeTempProject();
  const file = path.join(root, "old-20260101000000.html");
  await fs.writeFile(
    file,
    '<html><head><title>old · 接口测试报告</title><meta name="zapi:status" content="passed"><meta name="zapi:summary" content="2/2 通过"><meta name="zapi:generated-at" content="2026-01-01 00:00:00"></head><body></body></html>',
  );
  const result = spawnSync(process.execPath, [CLI, "report", file], { encoding: "utf8" });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /旧版本生成/);
  assert.match(result.stdout, /2\/2 通过/);
  await fs.rm(root, { recursive: true, force: true });
});

test("summarize 统计断言通过数", () => {
  const summary = summarize([
    { status: "passed", durationMs: 1, assertions: [{ passed: true }, { passed: true }] },
    { status: "failed", durationMs: 2, assertions: [{ passed: false }] },
  ]);
  assert.deepEqual(summary.assertions, { total: 3, passed: 2, failed: 1 });
});

test("报告渲染条件步骤、分支与跳过", async () => {
  const html = await renderReport({
    flow: { ast: { title: "条件报告" }, absPath: "/tmp/condition-report.md" },
    steps: [
      {
        section: "测试流程",
        number: 1,
        name: "查询开关",
        kind: "interface",
        status: "passed",
        method: "GET",
        url: "http://127.0.0.1:1/api/flags/beta",
        durationMs: 1,
        request: { method: "GET", url: "http://127.0.0.1:1/api/flags/beta", headers: {}, path: {}, query: {}, body: null },
        response: { code: 200, statusText: "OK", durationMs: 1, headers: {}, body: { code: 0 } },
        assertions: [],
        preOps: [],
        postOps: [],
        branch: [],
        conditions: [],
        conditionResult: null,
        skippedReason: null,
      },
      {
        section: "测试流程",
        number: 2,
        name: "判断开关",
        kind: "condition",
        status: "passed",
        method: null,
        url: null,
        durationMs: 0,
        request: null,
        response: null,
        assertions: [],
        preOps: [],
        postOps: [],
        branch: [],
        conditions: [
          { number: 1, expr: "steps[1].response.body.code == 0", message: "", source: "steps[1].response.body.code == 0", passed: false, valueText: "false", error: null },
        ],
        conditionResult: false,
        skippedReason: null,
      },
      {
        section: "测试流程",
        number: 3,
        name: "查询用户",
        kind: "interface",
        status: "skipped",
        method: "GET",
        url: "http://127.0.0.1:1/api/users/1",
        durationMs: 0,
        request: null,
        response: null,
        assertions: [],
        preOps: [],
        postOps: [],
        branch: [{ number: 2, expected: true }],
        conditions: [],
        conditionResult: null,
        skippedReason: "条件步骤 2 结果为 false，本步骤要求 true",
      },
    ],
    summary: { total: 3, passed: 2, failed: 0, skipped: 1, durationMs: 1, assertions: { total: 0, passed: 0, failed: 0 } },
  });
  assert.match(html, /step--skipped/);
  assert.match(html, /badge--skipped/);
  assert.match(html, /condition-ref--false/);
  assert.match(html, /branch-ref/);
  assert.match(html, /条件步骤 2 结果为 false/);
  // 侧边栏：三个步骤各一个锚点条目，条件步骤与跳过步骤带对应标记。
  assert.match(html, /<aside class="sidebar" id="zapi-sidebar" data-sidebar>/);
  assert.equal((html.match(/data-step-index="/g) || []).length, 3);
  assert.match(html, /href="#step-2" data-step-link data-step-index="1"/);
  assert.match(html, /nav-item nav-item--skipped/);
  assert.match(html, /nav-kind">条件步骤/);
  assert.match(html, /nav-flag nav-flag--false/);
  assert.match(html, /data-step-filter/);
  assert.match(html, /data-nav-group/);
  const match = /<script type="application\/json" id="zapi-data">([\s\S]*?)<\/script>/.exec(html);
  assert.ok(match, "报告应包含内嵌数据");
  const data = JSON.parse(match[1]);
  assert.equal(data.summary.skipped, 1);
  assert.equal(data.steps[1].kind, "condition");
  assert.equal(data.steps[1].conditionResult, false);
  assert.equal(data.steps[1].conditions[0].passed, false);
  assert.deepEqual(data.steps[2].branch, [{ number: 2, expected: true }]);
  assert.equal(data.steps[2].skippedReason, "条件步骤 2 结果为 false，本步骤要求 true");
});

test("模板不写 {{SIDEBAR}} 时仍按旧布局渲染步骤", async () => {
  const templatePath = fileURLToPath(new URL("../../templates/response.html", import.meta.url));
  const template = (await fs.readFile(templatePath, "utf8")).replaceAll("{{SIDEBAR}}", "");
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "zapi-sidebar-"));
  const customTemplate = path.join(root, "response.html");
  await fs.writeFile(customTemplate, template, "utf8");
  const html = await renderReport({
    flow: { ast: { title: "旧模板" }, absPath: "/tmp/legacy-flow.md" },
    steps: [
      {
        section: "测试流程",
        number: 1,
        name: "查询",
        kind: "interface",
        status: "passed",
        method: "GET",
        url: "http://127.0.0.1:1/api/x",
        durationMs: 1,
        request: { method: "GET", url: "http://127.0.0.1:1/api/x", headers: {}, path: {}, query: {}, body: null },
        response: { code: 200, statusText: "OK", durationMs: 1, headers: {}, body: { code: 0 } },
        assertions: [],
        preOps: [],
        postOps: [],
      },
    ],
    summary: { total: 1, passed: 1, failed: 0, durationMs: 1 },
    templatePath: customTemplate,
  });
  assert.doesNotMatch(html, /id="zapi-sidebar"/);
  assert.match(html, /<details class="step step--passed" id="step-1">/);
  await fs.rm(root, { recursive: true, force: true });
});

test("被跳过的步骤也能解析 {N.response...} 模板", async () => {
  const root = await makeTempProject();
  await fs.writeFile(path.join(root, "params.json"), JSON.stringify({ baseUrl: "http://127.0.0.1:1" }));
  const flowPath = path.join(root, "skip-ref.md");
  await fs.writeFile(
    flowPath,
    `# skip-ref

## 公共参数声明

> ./params.json

## 前置条件

无

## 测试流程

### 1. 查询用户

#### url

GET {baseUrl}/api/users/1

#### 断言

1. assert response.code == 200, ok

### 2. 判断开关

#### 条件

1. steps[1].response.body.data.enabled == true

### 3. 查询订单（被跳过）

#### 所属条件分支
2:true

#### url

GET {baseUrl}/api/orders/{1.response.body.data.id}

#### 断言

1. assert response.code == 200, ok
`,
  );
  const result = await runTestFile(flowPath, {
    cwd: root,
    fetchImpl: async () =>
      new Response('{"code":0,"data":{"id":42,"enabled":false}}', {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
  });
  assert.equal(result.steps[2].status, "skipped");
  assert.equal(result.steps[2].url, "http://127.0.0.1:1/api/orders/42");
  await fs.rm(root, { recursive: true, force: true });
});
