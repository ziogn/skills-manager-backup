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
