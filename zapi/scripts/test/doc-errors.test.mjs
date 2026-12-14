import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));

/** 只是症状描述、没有固定文案的行，不参与文案比对。 */
const SYMPTOM = /^(用户说|输出「|断言全过|检查 |先 grep|edit 报)/;

/** 源码里带 ${...} 插值的文案，只能按中文字干核对。 */
const cjk = (text) => text.replace(/[^\u4e00-\u9fa5]/g, "");

function cells(line) {
  const parts = line.split("|").map((part) => part.trim());
  return parts.length >= 4 ? [parts[1], parts[2]] : null;
}

test("troubleshooting.md 的每条报错文案都能在源码里找到", async () => {
  const doc = await fs.readFile(path.resolve(ROOT, "references/troubleshooting.md"), "utf8");
  const scriptsDir = path.resolve(ROOT, "scripts");
  const entries = await fs.readdir(scriptsDir, { recursive: true, withFileTypes: true });
  const rels = ["zapi.mjs"].concat(
    entries
      .filter((entry) => entry.isFile() && entry.name.endsWith(".mjs"))
      .map((entry) => path.relative(scriptsDir, path.resolve(entry.parentPath, entry.name))),
  );
  const sources = await Promise.all(rels.map((rel) => fs.readFile(path.join(scriptsDir, rel), "utf8")));
  const haystack = sources.join("\n");
  const missing = [];
  for (const line of doc.split("\n")) {
    const pair = cells(line);
    if (!pair || !line.startsWith("| ") || line.startsWith("| 报错") || line.startsWith("| -")) continue;
    const [raw] = pair;
    if (SYMPTOM.test(raw)) continue;
    const literal = /`([^`]+)`/.exec(raw);
    const quoted = /「([^」]+)」/.exec(raw);
    let needle;
    if (literal) needle = literal[1];
    else if (quoted) needle = quoted[1];
    else needle = raw.split("…")[0].split("：")[0].trim();
    needle = needle.split("…")[0].trim();
    if (!needle) continue;
    if (haystack.includes(needle)) continue;
    const core = cjk(needle);
    if (core.length >= 3 && cjk(haystack).includes(core)) continue;
    missing.push(`${raw} → 找 ${needle}`);
  }
  assert.deepEqual(missing, [], `这些文案已在文档里但源码里找不到：\n${missing.join("\n")}`);
});

test("cli.md 引用的报错样例与实际输出一致", async () => {
  const cli = await fs.readFile(path.resolve(ROOT, "references/cli.md"), "utf8");
  const sample = /错误：未知选项：--[a-z-]+（是想写 --[a-z-]+ 吗？）/.exec(cli);
  assert.ok(sample, "cli.md 应给出未知选项的完整样例");
  const { spawnSync } = await import("node:child_process");
  const result = spawnSync(process.execPath, [path.resolve(ROOT, "scripts/zapi.mjs"), "run", "--persit-params"], { encoding: "utf8" });
  assert.equal(result.status, 2);
  const actual = result.stderr.split("\n").find((line) => line.includes("未知选项"));
  assert.ok(actual, result.stderr);
  assert.equal(actual, sample[0], "cli.md 的样例要逐字等于真实报错");
});
