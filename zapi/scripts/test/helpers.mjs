import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";

export const CLI = fileURLToPath(new URL("../zapi.mjs", import.meta.url));
const FENCE = "```";
export const PARAM_HEADER = "| 参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例 |\n| - | - | - | - | - |";

export function apiDocText({ order = null, form = "无", body = "无" } = {}) {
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

export async function makeTempProject() {
  return fs.mkdtemp(path.join(os.tmpdir(), "zapi-"));
}

export function uploadDocText({ contentType = "multipart/form-data", form = null, body = "无" } = {}) {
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

export async function makeUploadProject(docText) {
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

export async function makeOverrideProject({ doc, section, params = {} }) {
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

export function captureFetch(calls) {
  return async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify({ code: 0 }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
}

export function conditionFlowText(steps) {
  return `# condition-flow

## 公共参数声明

> ./params.json

## 前置条件

无

## 测试流程

${steps}
`;
}

export function flagFetch(calls) {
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

export async function makeConditionProject(steps) {
  const root = await makeTempProject();
  await fs.writeFile(path.join(root, "params.json"), JSON.stringify({ baseUrl: "http://127.0.0.1:1" }));
  const flowPath = path.join(root, "condition-flow.md");
  await fs.writeFile(flowPath, conditionFlowText(steps));
  return { root, flowPath };
}

/** 递归列出目录下的所有文件绝对路径（自己走目录，不依赖 fs.readdir 的 recursive 与 Dirent.parentPath，Node 18 也能跑）。 */
export async function walkFiles(root) {
  const out = [];
  for (const entry of await fs.readdir(root, { withFileTypes: true })) {
    const full = path.join(root, entry.name);
    if (entry.isDirectory()) out.push(...(await walkFiles(full)));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}
