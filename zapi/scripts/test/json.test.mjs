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

test("parseJson 保留超出安全整数范围的整数，stringifyJson 原样写回", () => {
  const value = parseJson('{"code":0,"data":{"id":1234567890123456789,"amount":12.5,"ok":true,"none":null}}');
  assert.ok(isRawNumber(value.data.id));
  assert.equal(String(value.data.id), "1234567890123456789");
  assert.equal(value.data.amount, 12.5);
  assert.equal(value.data.ok, true);
  assert.equal(value.data.none, null);
  assert.equal(
    stringifyJson(value),
    '{"code":0,"data":{"id":1234567890123456789,"amount":12.5,"ok":true,"none":null}}',
  );
  // 安全范围内的整数仍是普通 Number，行为不变。
  assert.equal(parseJson("9007199254740991"), 9007199254740991);
  assert.ok(isRawNumber(parseJson("9007199254740992")));
  assert.ok(isRawNumber(parseJson("-9007199254740992")));
  // 嵌套数组里的整数同样保精度。
  assert.equal(
    stringifyJson(parseJson('[1234567890123456789,{"id":9876543210987654321}]')),
    '[1234567890123456789,{"id":9876543210987654321}]',
  );
});

test("stringifyJson 与 JSON.stringify 语义一致", () => {
  const samples = [
    null,
    true,
    false,
    0,
    1.5,
    1e21,
    "x",
    [],
    {},
    [1, [2, { a: 3 }]],
    { a: undefined, b: 1, c: [undefined, 2] },
    { d: new Date("2020-01-02T03:04:05Z") },
    "中文 <tag>",
  ];
  for (const sample of samples) {
    assert.equal(stringifyJson(sample), JSON.stringify(sample));
    assert.equal(stringifyJson(sample, 2), JSON.stringify(sample, null, 2));
  }
  assert.equal(stringifyJson(undefined), undefined);
  assert.equal(stringifyJson(NaN), "null");
  assert.equal(stringifyJson(Infinity), "null");
  const circular = {};
  circular.self = circular;
  assert.throws(() => stringifyJson(circular), TypeError);
});

test("parseJson 拒绝非法 JSON，且不污染原型", () => {
  for (const bad of ["", "{", "[1,]", '{"a":}', "01", "1.", "tru", '{"a":1}x']) {
    assert.throws(() => parseJson(bad), SyntaxError, `应拒绝：${bad}`);
  }
  const parsed = parseJson('{"__proto__":{"polluted":true},"a":1}');
  assert.equal({}.polluted, undefined);
  assert.ok(Object.prototype.hasOwnProperty.call(parsed, "__proto__"));
});

test("响应里的 19 位 ID 在报告与内嵌数据中保持原样", async () => {
  const root = await makeTempProject();
  await fs.writeFile(path.join(root, "params.json"), JSON.stringify({ baseUrl: "http://127.0.0.1:1" }));
  const flowPath = path.join(root, "big-id.md");
  await fs.writeFile(
    flowPath,
    `# big-id

## 公共参数声明

> ./params.json

## 前置条件

无

## 测试流程

### 1. 查询订单

#### url

GET {baseUrl}/api/orders/1

#### 断言

1. assert response.code == 200, ok
2. assert String(response.body.data.id) === "1234567890123456789", id 一致
`,
  );
  const raw = '{"code":0,"data":{"id":1234567890123456789,"orderNo":"A1","nested":{"big":-9223372036854775808}}}';
  const result = await runTestFile(flowPath, {
    cwd: root,
    fetchImpl: async () => new Response(raw, { status: 200, headers: { "content-type": "application/json" } }),
  });
  assert.equal(result.steps[0].status, "passed");
  assert.equal(String(result.steps[0].response.body.data.id), "1234567890123456789");
  assert.equal(String(result.steps[0].response.body.data.nested.big), "-9223372036854775808");

  const html = await renderReport({ flow: result, steps: result.steps, summary: summarize(result.steps) });
  const bodyBlock = /<pre class="code code--body">([\s\S]*?)<\/pre>/.exec(html);
  assert.ok(bodyBlock, "报告应包含响应体");
  assert.match(bodyBlock[1], /&quot;id&quot;: 1234567890123456789/);
  assert.match(bodyBlock[1], /&quot;big&quot;: -9223372036854775808/);
  assert.doesNotMatch(bodyBlock[1], /1234567890123456800/);

  const match = /<script type="application\/json" id="zapi-data">([\s\S]*?)<\/script>/.exec(html);
  assert.ok(match, "报告应包含内嵌数据");
  assert.match(match[1], /"id":1234567890123456789/);
  assert.doesNotMatch(match[1], /1234567890123456800/);
  const data = parseJson(match[1]);
  assert.equal(String(data.steps[0].response.body.data.id), "1234567890123456789");
  await fs.rm(root, { recursive: true, force: true });
});

test("大整数 ID 断言用 String 比较能识别错误值", async () => {
  const root = await makeTempProject();
  await fs.writeFile(path.join(root, "params.json"), JSON.stringify({ baseUrl: "http://127.0.0.1:1" }));
  const flowPath = path.join(root, "big-id-wrong.md");
  await fs.writeFile(
    flowPath,
    `# big-id-wrong

## 公共参数声明

> ./params.json

## 前置条件

无

## 测试流程

### 1. 查询订单

#### url

GET {baseUrl}/api/orders/1

#### 断言

1. assert String(response.body.data.id) === "1234567890123456789", id 一致
`,
  );
  const raw = '{"code":0,"data":{"id":1234567890123456788}}';
  const result = await runTestFile(flowPath, {
    cwd: root,
    fetchImpl: async () => new Response(raw, { status: 200, headers: { "content-type": "application/json" } }),
  });
  assert.equal(result.steps[0].status, "failed");
  assert.equal(result.steps[0].assertions[0].passed, false);
  await fs.rm(root, { recursive: true, force: true });
});

test("请求体 integer 大整数原样发送，不被舍入", async () => {
  const root = await makeTempProject();
  await fs.writeFile(path.join(root, "params.json"), JSON.stringify({ baseUrl: "http://127.0.0.1:1" }));
  const flowPath = path.join(root, "big-body.md");
  await fs.writeFile(
    flowPath,
    `# big-body

## 公共参数声明

> ./params.json

## 前置条件

无

## 测试流程

### 1. 创建订单

#### url

POST {baseUrl}/api/orders

#### 请求体参数

| 参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例 |
| - | - | - | - | - |
| userId | integer | 是 | 用户 ID | 1234567890123456789 |
| amount | number | 是 | 金额 | 12.5 |

#### 断言

1. assert response.code == 200, ok
`,
  );
  const calls = [];
  const result = await runTestFile(flowPath, {
    cwd: root,
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return new Response('{"code":0}', { status: 200, headers: { "content-type": "application/json" } });
    },
  });
  assert.equal(result.steps[0].status, "passed");
  assert.equal(calls[0].init.body, '{"userId":1234567890123456789,"amount":12.5}');
  await fs.rm(root, { recursive: true, force: true });
});

test("{n.response.body.data.id} 回传大整数不带引号", async () => {
  const root = await makeTempProject();
  await fs.writeFile(path.join(root, "params.json"), JSON.stringify({ baseUrl: "http://127.0.0.1:1" }));
  const flowPath = path.join(root, "big-template.md");
  await fs.writeFile(
    flowPath,
    `# big-template

## 公共参数声明

> ./params.json

## 前置条件

无

## 测试流程

### 1. 查询订单

#### url

GET {baseUrl}/api/orders/1

#### 断言

1. assert response.code == 200, ok

### 2. 查询用户

#### url

POST {baseUrl}/api/users/{1.response.body.data.id}

#### 请求体参数

| 参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例 |
| - | - | - | - | - |
| userId | integer | 是 | 用户 ID | {1.response.body.data.id} |

#### 断言

1. assert response.code == 200, ok
`,
  );
  const calls = [];
  const result = await runTestFile(flowPath, {
    cwd: root,
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return new Response('{"code":0,"data":{"id":1234567890123456789}}', {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
  });
  assert.equal(result.steps[1].status, "passed");
  assert.equal(calls[1].url, "http://127.0.0.1:1/api/users/1234567890123456789");
  assert.equal(calls[1].init.body, '{"userId":1234567890123456789}');
  await fs.rm(root, { recursive: true, force: true });
});

test("number 类型的大整数同样原样发送", async () => {
  const root = await makeTempProject();
  await fs.writeFile(path.join(root, "params.json"), JSON.stringify({ baseUrl: "http://127.0.0.1:1" }));
  const flowPath = path.join(root, "big-number.md");
  await fs.writeFile(
    flowPath,
    `# big-number

## 公共参数声明

> ./params.json

## 前置条件

无

## 测试流程

### 1. 创建订单

#### url

POST {baseUrl}/api/orders

#### 请求体参数

| 参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例 |
| - | - | - | - | - |
| orderId | number | 是 | 订单 ID | 2118170102206758914 |
| amount | number | 是 | 金额 | 12.5 |

#### 断言

1. assert response.code == 200, ok
`,
  );
  const calls = [];
  const result = await runTestFile(flowPath, {
    cwd: root,
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return new Response('{"code":0}', { status: 200, headers: { "content-type": "application/json" } });
    },
  });
  assert.equal(result.steps[0].status, "passed");
  assert.equal(calls[0].init.body, '{"orderId":2118170102206758914,"amount":12.5}');
  await fs.rm(root, { recursive: true, force: true });
});

test("persistParams 回写大整数保持原样", async () => {
  const root = await makeTempProject();
  const paramsPath = path.join(root, "params.json");
  await fs.writeFile(paramsPath, '{"baseUrl":"http://127.0.0.1:1"}\n');
  const params = { baseUrl: "http://127.0.0.1:1", orderId: parseJson("1234567890123456789") };
  const result = await persistParams({ paramsPath, params, assigned: ["orderId"] });
  assert.deepEqual(result.keys, ["orderId"]);
  const text = await fs.readFile(paramsPath, "utf8");
  assert.match(text, /"orderId": 1234567890123456789/);
  assert.doesNotMatch(text, /1234567890123456800/);
  await fs.rm(root, { recursive: true, force: true });
});

test("report 子命令输出大整数不丢精度", async () => {
  const root = await makeTempProject();
  const file = path.join(root, "big-20260101000000.html");
  const payload = `{"version":"1.4.0","flow":"big","file":"/tmp/big.md","generatedAt":"2026-01-01 00:00:00","status":"passed","summary":{"total":1,"passed":1,"failed":0,"durationMs":1,"assertions":{"total":1,"passed":1,"failed":0}},"steps":[{"section":"测试流程","number":1,"name":"查询","method":"GET","url":"http://127.0.0.1:1/api/x","durationMs":1,"status":"passed","error":null,"request":null,"response":{"code":200,"body":{"data":{"id":1234567890123456789}}},"assertions":[{"expr":"response.code == 200","message":"ok","origin":"flow","passed":true,"error":null}],"preOps":[],"postOps":[]}]}`;
  await fs.writeFile(
    file,
    `<html><body><script type="application/json" id="zapi-data">${payload}</script></body></html>`,
  );
  const json = spawnSync(process.execPath, [CLI, "report", file, "--json"], { encoding: "utf8" });
  assert.equal(json.status, 0);
  assert.match(json.stdout, /"id": 1234567890123456789/);
  assert.doesNotMatch(json.stdout, /1234567890123456800/);
  const text = spawnSync(process.execPath, [CLI, "report", file, "--body"], { encoding: "utf8" });
  assert.equal(text.status, 0);
  assert.match(text.stdout, /"id":1234567890123456789/);
  assert.doesNotMatch(text.stdout, /1234567890123456800/);
  await fs.rm(root, { recursive: true, force: true });
});
