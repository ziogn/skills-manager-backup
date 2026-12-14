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

test("--check reports doc references and fails without config.json", async () => {
  const root = await makeTempProject();
  await fs.writeFile(path.join(root, "params.json"), "{}");
  const flow = `# check-flow

## 公共参数声明

> ./params.json

## 前置条件

无

## 测试流程

### 1. 查询用户详情

> user-detail.md

#### 断言

1. assert response.code == 200, ok
`;
  const flowPath = path.join(root, "check-flow.md");
  await fs.writeFile(flowPath, flow);

  const missing = spawnSync(process.execPath, [CLI, "run", flowPath, "--check"], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /未找到 \.zapi\/config\.json/);

  await fs.mkdir(path.join(root, ".zapi"), { recursive: true });
  await fs.writeFile(
    path.join(root, ".zapi", "config.json"),
    JSON.stringify({ apiPath: "docs/apiCollects" }),
  );
  const noDir = spawnSync(process.execPath, [CLI, "run", flowPath, "--check"], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(noDir.status, 2);
  assert.match(noDir.stderr, /接口集合目录不存在/);

  await fs.mkdir(path.join(root, "docs", "apiCollects"), { recursive: true });
  await fs.writeFile(path.join(root, "docs", "apiCollects", "user-detail.md"), apiDocText());
  const ok = spawnSync(process.execPath, [CLI, "run", flowPath, "--check"], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(ok.status, 0);
  assert.match(ok.stdout, /接口文档：1 个引用/);

  await fs.rm(root, { recursive: true, force: true });
});

test("--check 校验 file 类型参数指向的文件是否存在", async () => {
  const { root, flowPath } = await makeUploadProject(uploadDocText());
  const ok = spawnSync(process.execPath, [CLI, "run", flowPath, "--check"], { cwd: root, encoding: "utf8" });
  assert.equal(ok.status, 0);
  assert.match(ok.stdout, /上传文件：1 个/);

  await fs.rm(path.join(root, "docs", "fixture.txt"));
  const missing = spawnSync(process.execPath, [CLI, "run", flowPath, "--check"], { cwd: root, encoding: "utf8" });
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /param 参数「avatar」的文件不存在/);
  await fs.rm(root, { recursive: true, force: true });
});

test("--check 校验覆盖段的 file 路径，缺失时退出 2", async () => {
  const doc = {
    headers: `${PARAM_HEADER}
| Content-Type | string | 是 | 编码 | multipart/form-data |`,
    form: `${PARAM_HEADER}
| avatar | file | 是 | 头像 | ./doc-fixture.txt |`,
  };
  const section = `#### param 参数

${PARAM_HEADER}
| avatar | file | 是 | 头像 | ./missing.txt |`;
  const { root, flowPath } = await makeOverrideProject({ doc, section });
  await fs.writeFile(path.join(root, "docs", "doc-fixture.txt"), "doc");
  const result = spawnSync(process.execPath, [CLI, "run", flowPath, "--check"], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /param 参数「avatar」的文件不存在/);
  await fs.rm(root, { recursive: true, force: true });
});

test("--check 提示 .size 断言可能恒真", async () => {
  const root = await makeTempProject();
  const flowPath = path.join(root, "size-flow.md");
  await fs.writeFile(
    flowPath,
    `# size-flow

## 公共参数声明

> ./params.json

## 前置条件

无

## 测试流程

### 1. 列表

#### url

GET {baseUrl}/api/list

#### 断言

1. assert response.body.data.size == 3, 数量
`,
  );
  await fs.writeFile(path.join(root, "params.json"), '{"baseUrl":"http://127.0.0.1:1"}\n');
  const json = spawnSync(process.execPath, [CLI, "run", flowPath, "--check", "--json"], { encoding: "utf8" });
  assert.equal(json.status, 0);
  const parsed = JSON.parse(json.stdout);
  assert.equal(parsed.warnings.length, 1);
  assert.match(parsed.warnings[0].message, /\.size/);
  const text = spawnSync(process.execPath, [CLI, "run", flowPath, "--check"], { encoding: "utf8" });
  assert.match(text.stdout, /提示：断言「response\.body\.data\.size == 3」/);
  await fs.rm(root, { recursive: true, force: true });
});

test("--check 统计条件步骤与条件分支引用", async () => {
  const steps = `### 1. 查询开关

#### url

GET {baseUrl}/api/flags/beta

#### 断言

1. assert response.code == 200, ok

### 2. 判断开关

#### 条件

1. \`steps[1].response.body.data.enabled == true\`

### 3. 查询用户

#### 所属条件分支
2:true

#### url

GET {baseUrl}/api/users/1

#### 断言

1. assert response.code == 200, ok`;
  const { root, flowPath } = await makeConditionProject(steps);
  const result = spawnSync(process.execPath, [CLI, "run", flowPath, "--check"], { cwd: root, encoding: "utf8" });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /条件步骤：1 个（条件分支引用 1 处）/);
  await fs.rm(root, { recursive: true, force: true });
});

test("--check 提示 {N.response...} 引用越界、前向引用与条件步骤", async () => {
  const root = await makeTempProject();
  await fs.writeFile(path.join(root, "params.json"), JSON.stringify({ baseUrl: "http://127.0.0.1:1" }));
  const flowPath = path.join(root, "ref-flow.md");
  await fs.writeFile(
    flowPath,
    `# ref-flow

## 公共参数声明

> ./params.json

## 前置条件

无

## 测试流程

### 1. 判断是否登录

#### 条件

1. response.code == 200

### 2. 前向引用

#### url

GET {baseUrl}/api/users/{3.response.body.data.id}

#### 断言

1. assert response.code == 200, ok

### 3. 引用条件步骤

#### url

GET {baseUrl}/api/users/{1.response.body.data.id}

#### 断言

1. assert response.code == 200, ok
`,
  );
  const json = spawnSync(process.execPath, [CLI, "run", flowPath, "--check", "--json"], { encoding: "utf8" });
  assert.equal(json.status, 0);
  const parsed = JSON.parse(json.stdout);
  assert.equal(parsed.warnings.length, 2);
  assert.match(parsed.warnings[0].message, /第 3 步还没执行/);
  assert.match(parsed.warnings[1].message, /第 1 步是条件步骤/);
  const text = spawnSync(process.execPath, [CLI, "run", flowPath, "--check"], { encoding: "utf8" });
  assert.match(text.stdout, /提示：引用了 \{3\.response\.body\.data\.id\}/);
  await fs.rm(root, { recursive: true, force: true });
});

test("--check 的文档来源断言告警指向接口文档文件", async () => {
  const root = await makeTempProject();
  await fs.writeFile(path.join(root, "params.json"), JSON.stringify({ baseUrl: "http://127.0.0.1:1" }));
  await fs.mkdir(path.join(root, ".zapi"), { recursive: true });
  await fs.writeFile(
    path.join(root, ".zapi", "config.json"),
    JSON.stringify({ apiPath: "docs/apiCollects" }),
  );
  await fs.mkdir(path.join(root, "docs", "apiCollects"), { recursive: true });
  await fs.writeFile(
    path.join(root, "docs", "apiCollects", "user-detail.md"),
    apiDocText()
      .replace("GET {baseUrl}/api/users/{id}", "GET {baseUrl}/api/users/{9.response.body.data.id}")
      .replace("1. assert response.code == 200, ok", "1. assert response.body.data.size == 3, 数量"),
  );
  const flowPath = path.join(root, "doc-flow.md");
  await fs.writeFile(
    flowPath,
    `# doc-flow

## 公共参数声明

> ./params.json

## 前置条件

无

## 测试流程

### 1. 查询用户

> user-detail.md

#### 断言

1. assert response.code == 200, ok
`,
  );
  const json = spawnSync(process.execPath, [CLI, "run", flowPath, "--check", "--json"], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(json.status, 0);
  const parsed = JSON.parse(json.stdout);
  assert.equal(parsed.warnings.length, 2);
  for (const warning of parsed.warnings) {
    assert.match(warning.file, /docs[\\/]apiCollects[\\/]user-detail\.md$/);
    assert.doesNotMatch(warning.file, /doc-flow\.md$/);
  }
  assert.match(parsed.warnings[0].message, /\.size/);
  assert.match(parsed.warnings[1].message, /第 9 步还没执行/);
  await fs.rm(root, { recursive: true, force: true });
});
