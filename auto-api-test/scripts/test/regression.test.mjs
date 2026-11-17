import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseTestFile, TestFileError } from "../lib/parser.mjs";
import { resolveTemplate } from "../lib/dsl.mjs";

const CLI = fileURLToPath(new URL("../auto-api-test.mjs", import.meta.url));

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
