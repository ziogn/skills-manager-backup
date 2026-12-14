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

test("parseOps rejects raw DSL without ##### headings", () => {
  const text = `# ops-empty

## 公共参数声明

> ./params.json

## 前置条件

无

## 测试流程

### 1. 请求

#### url

GET {baseUrl}/api/x

#### 断言

1. assert response.code == 200, ok

#### 前置操作

assert request.headers.token != null
`;
  assert.throws(
    () => parseTestFile(text, "/tmp/ops-empty.md"),
    (err) => err instanceof TestFileError && /缺少五级标题/.test(err.message),
  );
});

test("parseApiDoc reads the 11 fixed sections", () => {
  const doc = parseApiDoc(apiDocText(), "/tmp/user-detail.md");
  assert.equal(doc.title, "查询用户详情");
  assert.equal(doc.url.method, "GET");
  assert.equal(doc.url.raw, "{baseUrl}/api/users/{id}");
  assert.deepEqual(doc.headers.map((row) => row.name), ["token"]);
  assert.deepEqual(doc.pathParams.map((row) => row.name), ["id"]);
  assert.deepEqual(doc.query, []);
  assert.deepEqual(doc.form, []);
  assert.deepEqual(doc.body, []);
  assert.deepEqual(doc.responseSchema.map((row) => row.name), ["code"]);
  assert.match(doc.responseExample.text, /"code": 0/);
  assert.equal(doc.assertions.length, 1);
  assert.equal(doc.preOps.length, 0);
  assert.equal(doc.postOps.length, 1);
});

test("parseApiDoc rejects sections out of order", () => {
  const order = ["请求头参数", "url", "path 参数", "query 参数", "param 参数", "请求体参数", "响应体结构", "响应体示例", "断言", "前置操作", "后置操作"];
  assert.throws(
    () => parseApiDoc(apiDocText({ order }), "/tmp/user-detail.md"),
    (err) => err instanceof TestFileError && /顺序/.test(err.message),
  );
});

test("parseApiDoc rejects param 参数 together with 请求体参数", () => {
  const form = `${PARAM_HEADER}\n| name | string | 是 | 名称 | demo |`;
  const body = `${PARAM_HEADER}\n| userId | integer | 是 | 用户 ID | 1 |`;
  assert.throws(
    () => parseApiDoc(apiDocText({ form, body }), "/tmp/user-detail.md"),
    (err) => err instanceof TestFileError && /不能同时使用/.test(err.message),
  );
});

test("a doc-referencing step cannot redeclare url", () => {
  const text = `# doc-step

## 公共参数声明

> ./params.json

## 前置条件

无

## 测试流程

### 1. 查询用户详情

> user-detail.md

#### url

GET {baseUrl}/api/users/{id}

#### 断言

1. assert response.code == 200, ok
`;
  assert.throws(
    () => parseTestFile(text, "/tmp/doc-step.md"),
    (err) => err instanceof TestFileError && /不能再声明「url」/.test(err.message),
  );
});

test("mergeStepWithDoc puts doc assertions and ops before flow ones", () => {
  const step = {
    number: 1,
    name: "查询用户详情",
    docRef: { file: "/tmp/flow.md", line: 10 },
    assertions: [{ number: 1, text: "flow-assert" }],
    preOps: [],
    postOps: [{ number: 1, title: "flow-op" }],
  };
  const doc = {
    file: "/tmp/user-detail.md",
    title: "查询用户详情",
    url: { method: "GET", raw: "/api/users/{id}" },
    headers: [],
    pathParams: [],
    query: [],
    form: [],
    body: [],
    assertions: [{ number: 1, text: "doc-assert" }],
    preOps: [],
    postOps: [{ number: 1, title: "doc-op" }],
  };
  const merged = mergeStepWithDoc(step, doc);
  assert.deepEqual(merged.assertions.map((item) => item.origin), ["doc", "flow"]);
  assert.deepEqual(merged.postOps.map((item) => item.origin), ["doc", "flow"]);
  assert.equal(merged.doc.title, "查询用户详情");
  assert.equal(merged.url.raw, "/api/users/{id}");
  assert.throws(
    () => mergeStepWithDoc({ ...step, assertions: [] }, { ...doc, assertions: [] }),
    /至少写一条断言/,
  );
});

test("parseTestFile 解析条件步骤与所属条件分支", () => {
  const text = conditionFlowText(`### 1. 查询开关

#### url

GET {baseUrl}/api/flags/beta

#### 断言

1. assert response.code == 200, ok

### 2. 判断开关

#### 条件

1. \`steps[1].response.body.data.enabled == true\`
2. \`assert param.token != null, '未登录'\`

### 3. 查询用户

#### 所属条件分支
2:true

#### url

GET {baseUrl}/api/users/1

#### 断言

1. assert response.code == 200, ok`);
  const ast = parseTestFile(text, "/tmp/condition-flow.md");
  assert.equal(ast.steps[1].kind, "condition");
  assert.equal(ast.steps[1].conditions.length, 2);
  assert.equal(ast.steps[1].conditions[0].statement.kind, "expr");
  assert.equal(ast.steps[1].conditions[1].statement.kind, "assert");
  assert.equal(ast.steps[1].conditions[1].statement.message, "未登录");
  assert.equal(ast.steps[2].kind, "interface");
  assert.deepEqual(
    ast.steps[2].branch.map((ref) => [ref.number, ref.expected]),
    [[2, true]],
  );
});

test("条件步骤与条件分支的解析约束", () => {
  const parse = (steps) => parseTestFile(conditionFlowText(steps), "/tmp/condition-flow.md");
  assert.throws(
    () =>
      parse(`### 1. 判断

> user-detail.md

#### 条件

1. \`response.code == 200\``),
    (err) => err instanceof TestFileError && /条件步骤不能引用接口文档/.test(err.message),
  );
  assert.throws(
    () =>
      parse(`### 1. 查询

#### url

GET {baseUrl}/api/x

#### 条件

1. \`response.code == 200\`

#### 断言

1. assert response.code == 200, ok`),
    (err) => err instanceof TestFileError && /接口步骤不能写「条件」/.test(err.message),
  );
  assert.throws(
    () =>
      parse(`### 1. 判断

#### 条件

1. \`response.body.code => param.code\``),
    (err) => err instanceof TestFileError && /不能使用 => 赋值/.test(err.message),
  );
  assert.throws(
    () =>
      parse(`### 1. 查询

#### 所属条件分支
2:true

#### url

GET {baseUrl}/api/x

#### 断言

1. assert response.code == 200, ok

### 2. 判断

#### 条件

1. \`response.code == 200\``),
    (err) => err instanceof TestFileError && /只能引用前面的条件步骤/.test(err.message),
  );
  assert.throws(
    () =>
      parse(`### 1. 查询

#### url

GET {baseUrl}/api/x

#### 断言

1. assert response.code == 200, ok

### 2. 查询二

#### 所属条件分支
1:true

#### url

GET {baseUrl}/api/y

#### 断言

1. assert response.code == 200, ok`),
    (err) => err instanceof TestFileError && /只能引用条件步骤/.test(err.message),
  );
});
