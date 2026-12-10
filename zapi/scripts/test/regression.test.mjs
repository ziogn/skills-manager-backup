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

const CLI = fileURLToPath(new URL("../zapi.mjs", import.meta.url));
const FENCE = "```";
const PARAM_HEADER = "| 参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例 |\n| - | - | - | - | - |";

function apiDocText({ order = null, form = "无", body = "无" } = {}) {
  const sections = {
    url: "GET {baseUrl}/api/users/{id}",
    "请求头参数": `${PARAM_HEADER}\n| token | string | 是 | 令牌 | {token} |`,
    "path 参数": `${PARAM_HEADER}\n| id | integer | 是 | 用户 ID | 1 |`,
    "query 参数": "无",
    "param 参数": form,
    "请求体参数": body,
    "响应体结构": `${PARAM_HEADER}\n| code | integer | 是 | 业务码 | 0 |`,
    "响应体示例": `${FENCE}json\n{ "code": 0 }\n${FENCE}`,
    断言: "1. assert response.code == 200, ok",
    前置操作: "无",
    后置操作: "### 1. 记录业务码\nresponse.body.code => param.code",
  };
  const keys = order || Object.keys(sections);
  const parts = ["# 查询用户详情", ""];
  for (const key of keys) parts.push(`## ${key}`, "", sections[key], "");
  return parts.join("\n");
}

async function makeTempProject() {
  return fs.mkdtemp(path.join(os.tmpdir(), "zapi-"));
}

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

test("--timeout without a value exits 2", () => {
  const result = spawnSync(process.execPath, [CLI, "run", "/tmp/does-not-matter.md", "--timeout"], {
    encoding: "utf8",
  });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /--timeout 需要一个值/);
});

test("{19} is preserved by template resolution", () => {
  const scope = { param: {}, steps: new Map(), pathParams: {} };
  assert.equal(resolveTemplate("{19}", scope), "{19}");
});

test("{n} is treated as an undefined variable", () => {
  const scope = { param: {}, steps: new Map(), pathParams: {} };
  assert.throws(() => resolveTemplate("{n}", scope), /未定义/);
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

function uploadDocText({ contentType = "multipart/form-data", form = null, body = "无" } = {}) {
  const formSection =
    form ??
    `${PARAM_HEADER}\n| bizType | string | 是 | 业务类型 | avatar |\n| avatar | file | 是 | 头像文件 | ./fixture.txt |`;
  return `# 上传头像

## url

POST {baseUrl}/api/upload

## 请求头参数

${PARAM_HEADER}
| Content-Type | string | 是 | 编码 | ${contentType} |

## path 参数

无

## query 参数

无

## param 参数

${formSection}

## 请求体参数

${body}

## 响应体结构

无

## 响应体示例

无

## 断言

1. assert response.body.code == 0, 上传失败

## 前置操作

无

## 后置操作

无
`;
}

function uploadFlowText(docName) {
  return `# upload-flow

## 公共参数声明

> ./params.json

## 前置条件

无

## 测试流程

### 1. 上传

> ${docName}
`;
}

async function makeUploadProject(docText) {
  const root = await makeTempProject();
  await fs.mkdir(path.join(root, ".zapi"), { recursive: true });
  await fs.writeFile(path.join(root, ".zapi", "config.json"), JSON.stringify({ apiPath: "docs" }));
  await fs.mkdir(path.join(root, "docs"), { recursive: true });
  await fs.writeFile(path.join(root, "docs", "upload.md"), docText);
  await fs.writeFile(path.join(root, "docs", "fixture.txt"), "hello");
  await fs.writeFile(path.join(root, "params.json"), JSON.stringify({ baseUrl: "http://127.0.0.1:1" }));
  const flowPath = path.join(root, "upload-flow.md");
  await fs.writeFile(flowPath, uploadFlowText("upload.md"));
  return { root, flowPath };
}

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


function overrideDocText({ headers = "无", form = "无", body = "无" } = {}) {
  return `# 创建订单

## url

POST {baseUrl}/api/orders

## 请求头参数

${headers}

## path 参数

无

## query 参数

无

## param 参数

${form}

## 请求体参数

${body}

## 响应体结构

${PARAM_HEADER}
| code | integer | 是 | 业务码 | 0 |

## 响应体示例

${FENCE}json
{ "code": 0 }
${FENCE}

## 断言

1. assert response.code == 200, ok

## 前置操作

无

## 后置操作

无
`;
}

function overrideFlowText(section) {
  return `# override-flow

## 公共参数声明

> ./params.json

## 前置条件

无

## 测试流程

### 1. 创建订单

> order.md

${section}

#### 断言

1. assert response.code == 200, ok
`;
}

async function makeOverrideProject({ doc, section, params = {} }) {
  const root = await makeTempProject();
  await fs.mkdir(path.join(root, ".zapi"), { recursive: true });
  await fs.writeFile(
    path.join(root, ".zapi", "config.json"),
    JSON.stringify({ apiPath: "docs" }),
  );
  await fs.mkdir(path.join(root, "docs"), { recursive: true });
  await fs.writeFile(path.join(root, "docs", "order.md"), overrideDocText(doc));
  await fs.writeFile(
    path.join(root, "params.json"),
    JSON.stringify({ baseUrl: "http://127.0.0.1:1", ...params }),
  );
  const flowPath = path.join(root, "override-flow.md");
  await fs.writeFile(flowPath, overrideFlowText(section));
  return { root, flowPath };
}

function captureFetch(calls) {
  return async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify({ code: 0 }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
}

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

function conditionFlowText(steps) {
  return `# condition-flow

## 公共参数声明

> ./params.json

## 前置条件

无

## 测试流程

${steps}
`;
}

function flagFetch(calls) {
  return async (url) => {
    const target = String(url);
    calls.push(target);
    let body = { code: 0 };
    if (target.includes("/api/flags/beta")) body = { code: 0, data: { name: "beta", enabled: false } };
    else if (target.includes("/api/flags/stable")) body = { code: 0, data: { name: "stable", enabled: true } };
    else if (target.includes("/api/orders")) body = { code: 0, data: { records: [] } };
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
}

async function makeConditionProject(steps) {
  const root = await makeTempProject();
  await fs.writeFile(path.join(root, "params.json"), JSON.stringify({ baseUrl: "http://127.0.0.1:1" }));
  const flowPath = path.join(root, "condition-flow.md");
  await fs.writeFile(flowPath, conditionFlowText(steps));
  return { root, flowPath };
}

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

test("未知选项直接报错并给出最接近的候选", () => {
  const result = spawnSync(process.execPath, [CLI, "run", "/tmp/does-not-matter.md", "--persit-params"], {
    encoding: "utf8",
  });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /未知选项：--persit-params（是想写 --persist-params 吗？）/);
});

test("开关选项不接受 --key=value", () => {
  const result = spawnSync(process.execPath, [CLI, "run", "/tmp/does-not-matter.md", "--json=1"], {
    encoding: "utf8",
  });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /--json 是开关选项，不接受值/);
});

test("值选项支持 --key=value", () => {
  const result = spawnSync(process.execPath, [CLI, "run", "/tmp/does-not-matter.md", "--timeout=5000"], {
    encoding: "utf8",
  });
  // 文件不存在，但参数解析已经通过，说明 --timeout=5000 被正确识别
  assert.equal(result.status, 2);
  assert.doesNotMatch(result.stderr, /未知选项|需要一个值/);
});

test("子命令 --help 打印用法并退出 0", () => {
  const result = spawnSync(process.execPath, [CLI, "run", "--help"], { encoding: "utf8" });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /用法：/);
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
