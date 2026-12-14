# zapi skill 三轮审查（v1.5.0）

> 只读审查：本轮未改 `zapi/` 下任何源码与文档（见第四节验证记录）。本报告已合并前两轮结论，旧的 `zapi-review.md`、`zapi-review-r2.md` 已删除。

## 一、结论

还有优化空间，全部集中在「拆分后的接缝」，没有功能缺口。75 个用例仍全绿。上一轮 11 条建议里只有 P0-1（重构未提交）落地了：`4b24e8a`（重构，41 文件）+ `1d20f35`（报告），已推到 `origin/goal-prompt-review`；实际切成 2 个提交而非建议的 5 个，因为代码、测试、文档互相校验，拆开提交中间的提交会测试失败。

本轮新发现 1 条：USAGE 的选项表没有任何测试对齐（`cli-docs` 只锁子命令集合），上轮 A1 只解决了一半。另把上轮 P1-3 收窄：`doc-errors.test.mjs:27` 对 `entry.parentPath` 没有任何兜底，Node 18 上是直接 TypeError，不是断言失败。

建议顺序：先做 `run --json` 并映射（P0-1），再拆 parser 模块环（P1-1），再收紧导出面（P1-2）；其余 8 条可分批，不做也不影响 75/75。

### 前两轮问题状态（提示词写 17 条，实际 8 + 11 = 19 条，按实际核对）

| 编号 | 上轮条目 | 状态 | 证据 |
| --- | --- | --- | --- |
| A1 | 命令签名四处复抄 | 已解决 | `zapi.mjs:33-49` 含 `-v/--version`；SKILL.md 改为指针；`cli-docs.test.mjs:36-43` 锁版本 |
| A2 | 报告字段两套映射 | 部分解决 | 报告侧单源（`report.mjs:67`），但 `run --json` 仍是第三份 → 本轮 P0-1 |
| A3 | 大文件无边界 | 已解决 | 最大脚本 `parser/flow.mjs` 689 行，`zapi.mjs` 96 行，测试拆 8 个文件 75 用例 |
| A4 | SKILL.md 维护段重复 | 已解决 | 新增 `references/maintenance.md` 30 行，SKILL.md 473 → 457 行 |
| A5 | 循环引用守卫复制 | 已解决 | `runner/context.mjs:5` 单一定义，全仓 grep 无第二处 |
| A6 | 多余导出 | 部分解决 | 原 3 个已收敛，但拆分后新增 39 个死导出 → 本轮 P1-2 |
| A7 | 文档预期数字无测试 | 已解决 | `doc-numbers.test.mjs` 5 个用例锁步骤总数、断言数、模块表 |
| A8 | 报错文案与文档双写 | 部分解决 | `doc-errors.test.mjs:20` 校验 troubleshooting 文案能在源码找到；文案仍散落，无 `errors.mjs` |
| P0-1 | 重构未提交 | 已解决 | `4b24e8a` + `1d20f35` 已推送（2 个提交，非建议的 5 个） |
| P0-2 | 三套步骤字段映射 | 仍存在 | 本轮 P0-1 |
| P1-1 | parser 模块环 | 仍存在 | 本轮 P1-1，扫描仍只此一处 |
| P1-2 | 死导出 + 未用 import | 仍存在 | 本轮实测 39 / 192（上轮 39 / 201，口径差异见第四节） |
| P1-3 | engines 与 parentPath 不符 | 仍存在 | 本轮 P1-3，doc-errors 无兜底，问题比上轮判断更重 |
| P1-4 | scaffold 三份文案 | 仍存在 | 本轮 P1-4 |
| P1-5 | new Function 两处 | 仍存在 | 本轮 P1-5 |
| P2-1 | isFile / readMeta 重复 | 仍存在 | 本轮 P2-1 |
| P2-2 | 选项不按子命令校验 | 仍存在 | 本轮实测复现 |
| P2-3 | steps 与接口步骤口径 | 仍存在 | 本轮实测复现（7 vs 5） |
| P2-4 | 空行与未用 import | 仍存在 | 本轮 P2-4 |

### 合并说明
- 丢弃的重复：上轮 A6 与 P1-2（多余导出）同根因，只留本轮 P1-2；A2 与 P0-2（多套字段映射）合并成 P0-1。
- 不单列的：P2-4 的「未用 import」已计入 P1-2 的 192；上轮 P0-1（重构未提交）已落地，只进状态表。

## 二、问题清单

### P0-1 `run --json` 仍手写第三套步骤字段映射
- 文件：`zapi/scripts/commands/run.mjs:118-163`、`zapi/scripts/lib/report.mjs:75-115`、`zapi/scripts/commands/report.mjs:11-14`。
- 原文：`steps: steps.map((step) => ({ section: step.section,`（run.mjs:118，同处到 :165 手写 18 个顶层字段）。
- 问题：报告侧已收敛到 `buildReportData`（report.mjs:67），`run --json` 又写一遍：多 `responseCode`、`failedOps`，少 `methodInferred`、`request`、`response`、`preOps`、`postOps`；`report --json` 直出 `loadReport` 结构，是第三种形状。加字段仍要改两处。
- 改法：把 report.mjs:75 的映射抽成 `serializeStep(step, { full = true })`；`run --json` 用 `full: false` 再补 `responseCode`/`failedOps`；`report --json` 不动。加测试断言 `run --json` 字段集 == `references/cli.md:74` 的清单。
- 收益：一处定义、三处消费。风险：`--json` 是对外契约，只补字段、不改名。P0

### P1-1 拆出了模块环：`parser/flow.mjs` ↔ `parser/doc.mjs`
- 文件：`zapi/scripts/lib/parser/flow.mjs:4`、`zapi/scripts/lib/parser/doc.mjs:4`。
- 原文：`import { parseParamTable } from "./doc.mjs";`（flow.mjs:4；doc.mjs:4 反向 import parseCodeBlock/parseUrl/parseAssertions/parseOps）。
- 问题：全仓唯一一处环（/tmp/audit3.mjs 扫描）。底层块解析器留在流程解析器里，两层互指；以后给 flow 加顶层初始化就可能踩顺序。
- 改法：抽 `lib/parser/blocks.mjs` 放 `parseUrl`/`parseAssertions`/`parseOps`/`parseCodeBlock`，两边都从它 import；barrel 与 `scripts/README.md` 模块表同步（`doc-numbers` 会校）。
- 收益：无回边，两模块可独立测。风险：纯移动，75 用例守着。P1

### P1-2 导出面过宽：39 个 export 无外部消费者，192 个 import 名未使用
- 文件：`lib/parser/flow.mjs`（14 个 export 里 10 个只在本文件用）、`lib/runner/lint.mjs`（10 里 7）、`commands/scaffold.mjs`（7 里 4）等，实测共 39 个。
- 原文：`export function compileExpression(expr) {`（flow.mjs:682，全仓仅本文件调用）。
- 问题：`lib/parser.mjs` 的 `export *` 把内部函数抬成公共 API；另一侧 192 个 import 名未使用，7 个测试文件各 24-31 个（`report.test.mjs` 只用到 `renderReport`），测试 import 头是机械复制。
- 改法：① 去掉 39 个「只在本文件用」的 `export`，barrel 改显式名单（以测试实际 import 为准）；② 按扫描名单删 import。每步跑同一套 75 用例。
- 收益：API 面 = 真契约，测试头减重约 6KB。风险：仓库外若有 import 会断（README 未承诺）。P1

### P1-3 `engines` 声明 18.17，测试代码却要 Node 20.12
- 文件：`zapi/scripts/package.json:8`（`"node": ">=18.17"`）、`zapi/scripts/test/doc-errors.test.mjs:27`、`zapi/scripts/test/doc-numbers.test.mjs:84`。
- 原文：`path.relative(scriptsDir, path.resolve(entry.parentPath, entry.name))`（doc-errors:27，无兜底）。
- 问题：`Dirent.parentPath` 是 Node 20.12 才加的。18.x 上 doc-errors 直接 `TypeError`（path.resolve(undefined)）；doc-numbers 的 `?? scripts` 兜底又会把嵌套文件当顶层，报成「README 模块表漏了 scripts/run.mjs」这样的误导信息。
- 改法：测试里自己 `path.join(parent, name)` 递归（保住 18.17）；或把 engines 提到 `>=20.12` 并同步 `SKILL.md` 的 Node 说明。二选一，不要混着。
- 收益：声明与实现一致。风险：低。P1

### P1-4 scaffold 三份同义报错文案，其中一份 CLI 不可达
- 文件：`zapi/scripts/commands/scaffold.mjs:17`、`:56`、`zapi/scripts/lib/scaffold.mjs:91`。
- 原文：`'也可以先 set autoTestPath，再只写流程描述：new "1. 登录 POST /api/auth/login"'`（:17 与 lib:91 前 16 字逐字相同）。
- 问题：同一件事三种措辞；lib 层持有 CLI 文案且抛 plain `Error`（不带 USAGE）；CLI 上 lib:91 不可达，`commands/scaffold.mjs:14-18` 已先抛。
- 改法：文案只留 `commands/scaffold.mjs` 一处；lib:91 改抛带 code 的 `Error` 或不抛；`:56` 与 `:17` 合并。
- 收益：一句话一个来源。风险：`config.test` 的断言与 `cli.md:25` 要同步。P1

### P1-5 `new Function` 两处各写一份，语法校验与求值可能漂移
- 文件：`zapi/scripts/lib/dsl.mjs:30`、`zapi/scripts/lib/parser/flow.mjs:685`。
- 原文：``new Function("response", "request", "param", "steps", `"use strict"; return (${expr});`);``
- 问题：参数名与前缀要手工保持一致；DSL 加作用域变量只改一边，就会「--check 通过、run 报 x is not defined」。
- 改法：dsl.mjs 导出 `buildExpression(expr)`，`evaluate` 复用，flow.mjs 调它并把异常包成 `TestFileError`。
- 收益：作用域定义一处。风险：低。P1

### P2-1 `isFile` / `readMeta` 各两份实现
- 文件：`lib/config.mjs:21` 与 `lib/inspect.mjs:60`（`isFile` 逐字重复）；`lib/inspect.mjs:70` 与 `lib/results.mjs:58`（`readMeta` 两份）。
- 原文：`async function isFile(target) {`
- 问题：isFile 两份同实现；readMeta 一份收 HTML 返 4 字段、正则未转义，一份收 `head`+`name` 返 2 字段、用了 `escapeRegExp`。
- 改法：isFile 抽 `lib/fs-utils.mjs`；readMeta 统一收 HTML 文本返回对象，results 传 html。
- 收益：一处实现。风险：低。P2

### P2-2 选项不按子命令校验，写错的选项被静默忽略
- 文件：`zapi/scripts/commands/args.mjs:1-13`（全局 `ALL_FLAGS`）。
- 原文：`const ALL_FLAGS = new Set([...BOOLEAN_FLAGS, ...VALUE_FLAGS]);`
- 问题：本轮实测 `new /tmp/x.md … --json` EXIT 0 仍输出人类文本；`results … --timeout 500` EXIT 0 且选项被吞。与「未知选项给候选」的目标相反。
- 改法：每个子命令声明 `allowed` 集合，`parseArgs` 对集合外选项抛 `UsageError`（沿用现有文案），`--help` 放行。
- 收益：拼错不再静默。风险：中低（纠正属预期行为）。P2

### P2-3 `--check --json` 的 `steps` 与文本「接口步骤」是两个口径
- 文件：`zapi/scripts/commands/run.mjs:36` 与 `:56`。
- 原文：`steps: preCount + flowCount,`
- 问题：JSON 的 `steps` 含条件步骤，文本「接口步骤」不含。本轮实测 conditional-flow：`steps: 7`、`conditionSteps: 2`，文本「接口步骤：5 个」。
- 改法：JSON 改名 `totalSteps`（`flowSteps`/`conditionSteps` 已能还原口径），或至少在 `cli.md:72` 写明 `steps` 含条件步骤。
- 收益：读 JSON 不误解。风险：改名动契约，优先补文档。P2

### P2-4 小清理：连续空行与 5 处未使用 import
- 文件：`zapi/scripts/zapi.mjs:52-53`、`:76-77`；`commands/run.mjs:3-4`、`commands/scaffold.mjs:5`、`commands/set.mjs:1`、`commands/report.mjs:1`。
- 原文：`import { VERSION, loadReport, formatReportText } from "../lib/report.mjs";`（run.mjs:3，三个名字都没用到）。
- 问题与改法：拆文件留下的连续空行；5 处未使用 import（与 P1-2 的 192 同源）。删空行、删 5 处 import，跑 75 用例。
- 收益：读得干净。风险：极低。P2

### P2-5 新增：USAGE 选项表没有一致性测试
- 文件：`zapi/scripts/test/cli-docs.test.mjs:30-34`、`zapi/scripts/zapi.mjs:33-49`、`zapi/scripts/commands/args.mjs:1-13`。
- 原文：`assert.deepEqual(usageCommands(usage()), documented);`（只比了子命令集合）。
- 问题：USAGE 的 16 个选项与 `ALL_FLAGS` 没有断言对齐，改选项时文档仍可静默过期；上轮 A1 只解决了「签名复抄」，没锁选项。本轮实测两者当前一致（16 个：ALL_FLAGS 15 个 + `--version`）。
- 改法：解析 USAGE「选项：」段的 `--x` 集合，与 `ALL_FLAGS ∪ {version}` 比对，再断言 `cli.md` 提到每个 `--x`。
- 收益：选项漂移有兜底。风险：极低。P2

## 三、明确不改

- 不加功能、不引第三方依赖：重试、鉴权、并发压测、常驻 mock 仍是 `SKILL.md:20` 的排除项；`scripts/package.json` 只有 `test` 一个脚本。
- 不动对外契约与示例：`{{STEPS}}`/`{{DATA}}`/`{{SIDEBAR}}`、`<script id="zapi-data">`、`--json` 既有字段名、报告 HTML 结构；`examples/`、8 份历史报告与 `.gitignore:12` 保持原样。
- DSL 继续用 `new Function`：`README.md:115`、`SKILL.md:176`、`SKILL.md:437` 已写明只跑可信流程文件，不是沙箱。

## 四、验证记录

- `node --test test/*.test.mjs` → `# tests 75 / # pass 75 / # fail 0`，EXIT 0（v22.22.3）。
- `node zapi.mjs --version` → `1.5.0`，EXIT 0；`--help` 第 39 行是 `-v, --version`。
- `node zapi.mjs new /tmp/zapi3-probe.md "1. 登录 POST /api/auth/login" --json` → EXIT 0，输出「已创建…接口步骤：1 个」（P2-2）。
- `node zapi.mjs results ../examples/user-flow.md --timeout 500` → EXIT 0，选项被吞（P2-2）。
- `node zapi.mjs run ../examples/conditional-flow.md --check --json` → `steps: 7`、`flowSteps: 7`、`conditionSteps: 2`，EXIT 0（P2-3）。
- `node /tmp/audit3.mjs`（临时扫描脚本，未入库；跨文件扫描）→ 死导出 39、未用 import 192（正则口径，与上轮 201 的差异来自匹配方式）、模块环 1 处。
- 行数实测：SKILL.md 457、cli.md 93、checklist 35、troubleshooting 37、maintenance 30、scripts/README 238、`parser/flow.mjs` 689。
- `git status --porcelain zapi/` → 仅 `?? zapi/review.md`（本报告），已跟踪文件零改动：`git status --porcelain zapi/ | grep -v '^??'` 输出 0 行，`git diff --stat -- zapi/` 为空。

## 五、未验证项

- 未启 mock 复跑 3 份示例报告：run 的端到端沿用上一轮 75 用例，本轮未做 HTML 逐字节比对。
- P0-1 的字段差异是静态比对，未实际 `run --json | jq` 与 `report --json | jq` 做字段集 diff（需先有新报告）。
- P1-3 未在 Node 18 实跑（本机只有 v22.22.3），依据 `Dirent.parentPath` 的版本引入记录；P2-2 的按子命令校验是设计建议，未试跑。
