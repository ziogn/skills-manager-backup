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

test("multipart: file 类型参数按 FormData 发送，Content-Type 交给 fetch", async () => {
  const { root, flowPath } = await makeUploadProject(uploadDocText());
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify({ code: 0 }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  const result = await runTestFile(flowPath, { fetchImpl, cwd: root });
  assert.equal(result.steps[0].status, "passed");
  assert.equal(calls.length, 1);
  const init = calls[0].init;
  assert.ok(init.body instanceof FormData);
  assert.equal(init.body.get("bizType"), "avatar");
  const file = init.body.get("avatar");
  assert.equal(file.name, "fixture.txt");
  assert.equal(await file.text(), "hello");
  assert.equal(
    Object.keys(init.headers).some((key) => key.toLowerCase() === "content-type"),
    false,
  );
  await fs.rm(root, { recursive: true, force: true });
});

test("file 类型参数要求 multipart Content-Type", async () => {
  const { root, flowPath } = await makeUploadProject(
    uploadDocText({ contentType: "application/x-www-form-urlencoded" }),
  );
  const result = await runTestFile(flowPath, {
    cwd: root,
    fetchImpl: async () => {
      throw new Error("不应发送请求");
    },
  });
  assert.equal(result.steps[0].status, "failed");
  assert.match(result.steps[0].error, /是 file 类型，需要 Content-Type: multipart\/form-data/);
  await fs.rm(root, { recursive: true, force: true });
});

test("param 参数只接受 form-urlencoded 与 multipart 的 Content-Type", async () => {
  const { root, flowPath } = await makeUploadProject(
    uploadDocText({
      contentType: "application/json",
      form: `${PARAM_HEADER}\n| bizType | string | 是 | 业务类型 | avatar |`,
    }),
  );
  const result = await runTestFile(flowPath, {
    cwd: root,
    fetchImpl: async () => {
      throw new Error("不应发送请求");
    },
  });
  assert.equal(result.steps[0].status, "failed");
  assert.match(result.steps[0].error, /param 参数只能配 application\/x-www-form-urlencoded 或 multipart\/form-data/);
  await fs.rm(root, { recursive: true, force: true });
});

test("请求体参数与表单 Content-Type 冲突时报错", async () => {
  const { root, flowPath } = await makeUploadProject(
    uploadDocText({
      contentType: "multipart/form-data",
      form: "无",
      body: `${PARAM_HEADER}\n| name | string | 是 | 名称 | demo |`,
    }),
  );
  const result = await runTestFile(flowPath, {
    cwd: root,
    fetchImpl: async () => {
      throw new Error("不应发送请求");
    },
  });
  assert.equal(result.steps[0].status, "failed");
  assert.match(result.steps[0].error, /请求体参数按 JSON 发送，与 Content-Type「multipart\/form-data」冲突/);
  await fs.rm(root, { recursive: true, force: true });
});

test("引用文档的步骤按参数名覆盖同名参数，文档独有行保留", async () => {
  const docBody = `${PARAM_HEADER}
| userId | integer | 是 | 下单用户 ID | 1 |
| amount | number | 是 | 金额 | 30 |
| remark | string | 否 | 备注 | {remark} |`;
  const section = `#### 请求体参数

${PARAM_HEADER}
| userId | integer | 是 | 下单用户 ID | {userId} |`;
  const { root, flowPath } = await makeOverrideProject({
    doc: { body: docBody },
    section,
    params: { userId: 7, remark: "覆盖示例" },
  });
  const calls = [];
  const result = await runTestFile(flowPath, { fetchImpl: captureFetch(calls), cwd: root });
  assert.equal(result.steps[0].status, "passed");
  const body = JSON.parse(calls[0].init.body);
  assert.equal(body.userId, 7);
  assert.equal(body.amount, 30);
  assert.equal(body.remark, "覆盖示例");
  assert.deepEqual(result.steps[0].overrides.replaced, ["userId"]);
  assert.deepEqual(result.steps[0].overrides.added, []);
  assert.equal(result.steps[0].overrides.total, 1);
  await fs.rm(root, { recursive: true, force: true });
});

test("覆盖段里文档没有的参数名按新增追加", async () => {
  const docBody = `${PARAM_HEADER}
| userId | integer | 是 | 下单用户 ID | 1 |`;
  const section = `#### 请求体参数

${PARAM_HEADER}
| userId | integer | 是 | 下单用户 ID | {userId} |
| channel | string | 否 | 渠道 | web |`;
  const { root, flowPath } = await makeOverrideProject({
    doc: { body: docBody },
    section,
    params: { userId: 7 },
  });
  const calls = [];
  const result = await runTestFile(flowPath, { fetchImpl: captureFetch(calls), cwd: root });
  assert.equal(result.steps[0].status, "passed");
  const body = JSON.parse(calls[0].init.body);
  assert.equal(body.channel, "web");
  assert.deepEqual(result.steps[0].overrides.added, ["channel"]);
  assert.equal(result.steps[0].overrides.total, 2);
  await fs.rm(root, { recursive: true, force: true });
});

test("覆盖段写「无」表示不覆盖，保持文档原样", async () => {
  const docBody = `${PARAM_HEADER}
| userId | integer | 是 | 下单用户 ID | 1 |`;
  const { root, flowPath } = await makeOverrideProject({
    doc: { body: docBody },
    section: "#### 请求体参数\n\n无",
  });
  const calls = [];
  const result = await runTestFile(flowPath, { fetchImpl: captureFetch(calls), cwd: root });
  assert.equal(result.steps[0].status, "passed");
  assert.equal(JSON.parse(calls[0].init.body).userId, 1);
  assert.equal(result.steps[0].overrides, null);
  await fs.rm(root, { recursive: true, force: true });
});

test("覆盖行的 file 路径按声明该行的流程文件解析", async () => {
  const doc = {
    headers: `${PARAM_HEADER}
| Content-Type | string | 是 | 编码 | multipart/form-data |`,
    form: `${PARAM_HEADER}
| avatar | file | 是 | 头像 | ./doc-fixture.txt |`,
  };
  const section = `#### param 参数

${PARAM_HEADER}
| avatar | file | 是 | 头像 | ./flow-fixture.txt |`;
  const { root, flowPath } = await makeOverrideProject({ doc, section });
  await fs.writeFile(path.join(root, "docs", "doc-fixture.txt"), "doc");
  await fs.writeFile(path.join(root, "flow-fixture.txt"), "flow");
  const calls = [];
  const result = await runTestFile(flowPath, { fetchImpl: captureFetch(calls), cwd: root });
  assert.equal(result.steps[0].status, "passed");
  const file = calls[0].init.body.get("avatar");
  assert.equal(file.name, "flow-fixture.txt");
  assert.equal(await file.text(), "flow");
  await fs.rm(root, { recursive: true, force: true });
});

test("条件步骤按 true/false 分支执行，未命中的步骤跳过", async () => {
  const steps = `### 1. 查询 beta 开关

#### url

GET {baseUrl}/api/flags/beta

#### 断言

1. assert response.code == 200, ok

### 2. 判断 beta 开关

#### 条件

1. \`steps[1].response.body.data.enabled == true\`

### 3. 查询用户（beta 开启时）

#### 所属条件分支
2:true

#### url

GET {baseUrl}/api/users/1

#### 断言

1. assert response.code == 200, ok

### 4. 查询 stable 开关

#### 所属条件分支
2:false

#### url

GET {baseUrl}/api/flags/stable

#### 断言

1. assert response.code == 200, ok

### 5. 判断 stable 开关

#### 所属条件分支
2:false

#### 条件

1. \`assert steps[4].response.body.data.enabled == true, 'stable 未开启'\`

### 6. 查询订单

#### 所属条件分支
2:false
5:true

#### url

GET {baseUrl}/api/orders

#### 断言

1. assert response.code == 200, ok

### 7. 健康检查

#### 所属条件分支
2:false
5:false

#### url

GET {baseUrl}/api/health

#### 断言

1. assert response.code == 200, ok`;
  const { root, flowPath } = await makeConditionProject(steps);
  const calls = [];
  const result = await runTestFile(flowPath, { fetchImpl: flagFetch(calls), cwd: root });
  assert.deepEqual(
    result.steps.map((step) => step.status),
    ["passed", "passed", "skipped", "passed", "passed", "passed", "skipped"],
  );
  assert.equal(result.steps[1].conditionResult, false);
  assert.equal(result.steps[1].conditions[0].passed, false);
  assert.equal(result.steps[1].conditions[0].valueText, "false");
  assert.match(result.steps[2].skippedReason, /条件步骤 2 结果为 false/);
  assert.equal(result.steps[2].request, null);
  assert.equal(result.steps[4].conditionResult, true);
  assert.match(result.steps[6].skippedReason, /条件步骤 5 结果为 true/);
  assert.equal(calls.length, 3);
  const summary = summarize(result.steps);
  assert.equal(summary.total, 7);
  assert.equal(summary.passed, 5);
  assert.equal(summary.failed, 0);
  assert.equal(summary.skipped, 2);
  await fs.rm(root, { recursive: true, force: true });
});

test("条件求值报错时条件步骤失败，引用它的步骤跳过", async () => {
  const steps = `### 1. 查询

#### url

GET {baseUrl}/api/flags/beta

#### 断言

1. assert response.code == 200, ok

### 2. 判断

#### 条件

1. \`steps[9].response.body.code == 0\`

### 3. 查询用户

#### 所属条件分支
2:true

#### url

GET {baseUrl}/api/users/1

#### 断言

1. assert response.code == 200, ok`;
  const { root, flowPath } = await makeConditionProject(steps);
  const calls = [];
  const result = await runTestFile(flowPath, { fetchImpl: flagFetch(calls), cwd: root });
  assert.equal(result.steps[1].status, "failed");
  assert.equal(result.steps[1].conditionResult, null);
  assert.match(result.steps[1].error, /求值失败/);
  assert.equal(result.steps[2].status, "skipped");
  assert.match(result.steps[2].skippedReason, /条件步骤 2 未执行/);
  assert.equal(calls.length, 1);
  await fs.rm(root, { recursive: true, force: true });
});
