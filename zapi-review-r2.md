# zapi skill 二次审查（改造后）

审查对象：`/home/ziogn/vsprojects/skills-manager-backup/zapi/`（版本 1.5.0，Node v22.22.3）
审查时间：2026-12-15　方法：通读 + 脚本审计（死导出/未用 import/循环依赖）+ 实测 CLI + 全量测试

## 一、结论

上一轮 8 条建议已全部落地（命令签名单源、报告数据同源、大文件拆分、文档同步），75 个用例全绿，行为与改造前一致。

本轮问题性质变了：不再是「同一句话写在四个文件里」，而是「拆分留下的接缝」——模块拆开了，边界没有收紧。表现有三：39 个 export 没有任何外部消费者（barrel 的 `export *` 把内部函数抬成公共 API）、`parser/doc.mjs` 与 `parser/flow.mjs` 互相 import、同一份步骤数据现在有第三处手写映射。

**先做两件事**：① 把这次 5000 行的重构切成 5 个 commit（现在是 26 项未提交改动）；② 把 `run --json` 的步骤映射并到 `buildReportData`（上一轮 A2 的同类问题在新位置复发）。其余 7 条是清理项，可分批做，不做也不影响 75/75。

## 二、优化清单

### P0-1 5000 行重构悬在工作区，未提交

- 文件：仓库工作区（`git status --porcelain`）。
- 现状：10 个已跟踪文件 `+99/−4549`，删除 `zapi/scripts/test/regression.test.mjs`（2077 行）；15 个未跟踪路径（`scripts/commands/`、`lib/parser/`、`lib/runner/`、11 个 test 文件、`references/maintenance.md`）合计 4949 行；`zapi-review.md` 也是 `??`。
- 问题：一次结构重构全部未落库，后续任何改动都无法与重构分开 diff / revert，出了问题不能 `git bisect` 找到「哪一步改了行为」。
- 改法：按边界切 5 个 commit——① 文档单源（SKILL.md / cli.md / scripts/README.md / checklist / troubleshooting）；② `lib/report.mjs` + report 用例；③ `test/` 拆分（含 helpers.mjs，删 regression.test.mjs）；④ `commands/` + `zapi.mjs` 瘦身；⑤ `lib/parser/`、`lib/runner/` + `references/maintenance.md`。纯 `git add -p`，无需改代码。
- 收益：可回滚、可 review、`git log --stat` 能说清每步影响面。　风险：极低。　**P0**

### P0-2 `run --json`、`report --json`、报告内嵌数据是三套字段映射

- 文件：`zapi/scripts/commands/run.mjs:118-163`、`zapi/scripts/lib/report.mjs:75-115`、`zapi/scripts/commands/report.mjs:11-14`。
- 现状：报告侧已收敛成 `buildReportData`（report.mjs:67）一份；但 `run --json` 又手写一遍：多了 `responseCode`、`failedOps`（把 preOps+postOps 的失败项合并），少了 `request`、`response`、`preOps`、`postOps`、`methodInferred`；`report --json` 直出 `loadReport` 的结构，是第三种形状。
- 问题：给 `run --json` 写的 jq 换到 `report --json` 就得重写；新增步骤字段仍要改两处——正是上一轮 A2 修的根因，只是换了位置。
- 改法：把 report.mjs:75 的映射抽成 `export function serializeStep(step, { full = true } = {})`，`run --json` 调 `serializeStep(step, { full: false })` 再补 `responseCode` / `failedOps`；`report --json` 结构不动。加一条测试断言「`run --json` 的 steps 字段集 == 文档清单」。
- 收益：一处定义、三处消费；字段关系有测试兜底。　风险：中低——`--json` 是对外契约，只许补字段、不许改名，并同步 `references/cli.md:74`。　**P0**

### P1-1 拆出了循环依赖：`parser/doc.mjs` ↔ `parser/flow.mjs`

- 文件：`zapi/scripts/lib/parser/doc.mjs:4`（import `parseCodeBlock/parseUrl/parseAssertions/parseOps` from `./flow.mjs`）、`zapi/scripts/lib/parser/flow.mjs:4`（import `parseParamTable` from `./doc.mjs`）。
- 现状：全仓唯一一处模块环（脚本 `/tmp/audit.mjs` 扫描确认）。ESM 靠函数声明提升能跑通。
- 问题：拆分层次被破坏——底层块解析器（url / 断言 / 操作 / codeblock）留在流程解析器里，两层互相指。以后单独改 doc 解析或给 flow 加顶层初始化，就可能踩初始化顺序。
- 改法：抽 `lib/parser/blocks.mjs` 放 `parseUrl/parseAssertions/parseOps/parseCodeBlock`，`flow.mjs` 与 `doc.mjs` 都从它 import；barrel 加一行（`doc-numbers` 用例会校模块表）。
- 收益：无回边，两模块可独立测试。　风险：低（纯移动 + 改 import，75 用例守着）。　**P1**

### P1-2 API 面过宽：39 个 export 无外部消费者 + 201 个 import 从未使用

- 文件：`lib/parser/flow.mjs`（14 个 export，10 个只在本文件用）、`lib/runner/lint.mjs`（10 个里 7 个）、`lib/runner/doc.mjs`（6 个里 4 个）、`lib/runner/http.mjs`（12 个里 2 个）、`commands/scaffold.mjs`（7 个里 4 个）等，共 39 个。
- 现状：`/tmp/dead4.mjs` 全量核对（含 test 目录）→ `parseStep`、`compileExpression`、`buildFormData`、`getApiConfig`、`addWarning`、`CYCLE_MESSAGE` 等 39 个名字在别的文件里一次都没出现；`lib/parser.mjs` 的 `export *` 把它们全抬成公共 API。另一侧 `/tmp/unused2.mjs`：201 个 import 名未使用，7 个测试文件各 25-34 个（`report.test.mjs:8-15` 只用了 `renderReport`），测试 import 头合计 8005 字符。
- 问题：读者分不清哪些是承诺的 API；改内部函数要担心外部依赖；测试文件顶着同一份机械复制的大 import 头。
- 改法：① 去掉 39 个「只在本文件用」的 `export`，`lib/parser.mjs` barrel 改为显式名单（以测试实际 import 的为准）；② 按 unused2 名单删 import。两步都用同一套 75 用例验证。
- 收益：barrel 只暴露真契约；测试减重约 6-8KB。　风险：低-中——仓库外若有人 import 这些内部名会断，但 README 未承诺、可接受。　**P1**

### P1-3 `engines` 声明与测试代码的实际 Node 要求不一致

- 文件：`zapi/scripts/package.json:7-9`（`">=18.17"`）、`test/doc-numbers.test.mjs` 与 `test/doc-errors.test.mjs:23-28`。
- 现状：两条测试用 `fs.readdir(dir, { recursive: true, withFileTypes: true })` 并读 `entry.parentPath` 拼路径；`Dirent.parentPath` 是 Node 20.12 才加的，18.x / 20.0 上没有（旧名 `Dirent.path`）。
- 问题：声明支持 18.17，实际会在那里拿到 `undefined` 拼出坏路径而失败；用户按文档用 Node 18 跑 `npm test` 会看到假红灯。
- 改法：优先在测试里自己 `path.join(parent, name)` 递归（保住 18.17 支持，只动两个测试文件）；或把 `engines.node` 提到 `">=20.12"` 并同步 `SKILL.md` 的 Node 版本说明。
- 收益：声明与实现一致。　风险：低。　**P1**

### P1-4 scaffold 三份同义报错文案，其中一份 CLI 不可达

- 文件：`zapi/scripts/commands/scaffold.mjs:15-18`、`:55-56`、`zapi/scripts/lib/scaffold.mjs:89-92`。
- 现状：同一件事（没给路径也没设 `autoTestPath`）三种措辞：`…例如：new examples/order-flow.md "1. 登录…"；也可以先 set autoTestPath…` / `…new <path> "1. 登录…"；如果只想写流程描述，请先设置默认目录…` / lib 里前 16 字与第一份逐字相同但抛 plain `Error`。CLI 上第三份不可达：`cmdNew` 在 :14 已先抛。
- 问题：提示文案取决于走哪条分支；库层持有 CLI 文案，且普通 `Error` 走 `zapi.mjs:94` 的兜底（不带 USAGE），报错风格不一致。
- 改法：文案只在 `commands/scaffold.mjs` 留一处（用精简版）；`lib/scaffold.mjs:89-92` 改为抛带 code 的 `Error`（如 `NO_TARGET`）或直接不抛；`:55-56` 与 `:15-18` 合并。
- 收益：三种入口一句话；库层不含 CLI 文案。　风险：低（`config.test.mjs`「new 未设置 autoTestPath…」守着，改文案要同步断言与 `references/cli.md:25`）。　**P1**

### P1-5 `new Function` 两处各写一份，语法校验与求值可能漂移

- 文件：`zapi/scripts/lib/dsl.mjs:30-38`、`zapi/scripts/lib/parser/flow.mjs:682-688`。
- 现状：`evaluate` 用 `new Function("response","request","param","steps", …)` 求值并缓存进 `compiled` Map；`compileExpression` 为了做语法校验又构造同样一份。
- 问题：参数名与 `"use strict"; return (expr)` 前缀要手工保持一致。以后 DSL 加一个作用域变量（比如 `pathParams`）只改一边，就会出现「`--check` 通过、run 报 `x is not defined`」。
- 改法：`dsl.mjs` 导出 `buildExpression(expr)`（内部一份 `new Function`），`evaluate` 复用，`parser/flow.mjs` 的 `compileExpression` 调它并把异常包成 `TestFileError`。
- 收益：作用域只定义一处；`--check` 与 run 天然一致。　风险：低。　**P1**

### P2-1 `isFile` / `readMeta` 各两份实现

- 文件：`lib/config.mjs:21-28` 与 `lib/inspect.mjs:60-67`（`isFile` 逐字相同）；`lib/inspect.mjs:70-83`（收 HTML 文本，返回 4 个字段，meta 正则未转义）与 `lib/results.mjs:58-62`（收 `head`+`name`，返回 2 个字段，用了 `escapeRegExp`）。
- 问题：改一处漏一处；两份 `readMeta` 的正则差异（旧报告兼容 vs 列表扫描）没有注释说明。
- 改法：`isFile` 抽 `lib/fs-utils.mjs` 共用；`readMeta` 统一收 HTML 文本、返回对象，`results.mjs` 传 html 而不是自拼正则。　风险：低。　**P2**

### P2-2 选项不按子命令校验，写错的选项被静默忽略

- 文件：`zapi/scripts/commands/args.mjs:1-13`（全局 `BOOLEAN_FLAGS` / `VALUE_FLAGS`）。
- 现状（实测）：`node zapi.mjs new /tmp/x.md "1. 登录 POST /api/auth/login" --json` → EXIT 0，仍输出人类可读文本；`node zapi.mjs results examples/user-flow.md --timeout 500` → EXIT 0，`--timeout` 被吞。
- 问题：用户以为拿到了 JSON；拼错到「另一个合法选项」时静默无效，与「未知选项给候选提示」（`args.mjs:31-33`）的目标相反。
- 改法：每个子命令声明 `allowed` 集合，`parseArgs(args, { allowed })` 对集合外选项抛 `UsageError`（沿用现有文案格式），`--help` 放行。　风险：中低（纠正属预期行为）。　**P2**

### P2-3 `--check --json` 的 `steps` 与文本「接口步骤」是两个口径

- 文件：`zapi/scripts/commands/run.mjs:36`（`steps: preCount + flowCount`）对 `:55-58`（`接口步骤：preCount + flowCount - conditionCount`）。
- 现状（实测）：`node zapi.mjs run ../examples/conditional-flow.md --check --json` → `steps: 7`（含 2 个条件步骤）；同一文件文本输出 → `接口步骤：5 个`。
- 改法：JSON 里改名 `totalSteps`（`flowSteps` / `conditionSteps` 已能还原口径），或至少在 `references/cli.md:72` 写明 `steps` 含条件步骤。优先补文档（改名动契约）。　**P2**

### P2-4 小清理

- `zapi/scripts/zapi.mjs:52-53`、`:76-77` 各有一组连续空行（拆文件遗留）。
- 源码 5 处未使用 import：`commands/run.mjs:3-4`（`VERSION`/`loadReport`/`formatReportText`）、`commands/scaffold.mjs:5`（`setConfigValue`/`CONFIG_KEYS`/`CONFIG_KEY_HINTS`）、`commands/set.mjs:1`（`CONFIG_EXAMPLE`）、`commands/report.mjs:1`（`countAssertions`）。
- `lib/inspect.mjs:70-83` 的 meta 正则未转义，文件名含正则元字符时误匹配（若按 P2-1 合并实现顺手修）。　**P2**

## 三、明确不改

- **不加功能**：重试、鉴权、并发、常驻 mock 仍是 `SKILL.md:20` 的排除项。
- **不引依赖 / 不加 lint 链**：`scripts/package.json` 只有 `test` 一个脚本，保持纯 Node 可跑。
- **不动对外契约**：`{{STEPS}}`/`{{DATA}}`/`{{SIDEBAR}}`、`<script id="zapi-data">`、`--json` 既有字段名、报告 HTML 结构（P0-2 只做并映射 + 补字段，不改名）。
- **不动示例产物**：`zapi/examples/`（含 `response/` 与根 `.gitignore:12`）、8 份历史报告 HTML。
- **DSL 仍用 `new Function`**：不是沙箱是设计选择，`README.md:115`、`SKILL.md:176`、`SKILL.md:437` 三处已写明「只运行可信流程文件」。
- **不做一次性大重构**：P1/P2 全是可分批的机械改动，一条一提交即可。

## 四、验证记录

- `cd zapi/scripts && node --test test/*.test.mjs` → `# tests 75 / # pass 75 / # fail 0`，EXIT 0（v22.22.3）。
- 全量语法：`find . -name '*.mjs' -exec node --check {} \;` → 无报错。
- 死导出：`/tmp/dead4.mjs` 跨文件扫描（含 test）= 39；不含测试消费者 = 42（多出 `renderReport`、`buildReportData`、`apiDocFileName`）。
- 未用 import：`/tmp/unused2.mjs` = 201 个名字；7 个测试文件 import 头合计 8005 字符。
- 循环依赖：`/tmp/audit.mjs` 仅检出 `parser/doc.mjs ↔ parser/flow.mjs` 一处。
- 选项静默：`new … --json`、`results … --timeout 500` 均 EXIT 0 且选项无效。
- 口径不一：`run ../examples/conditional-flow.md --check --json` → `steps: 7`；文本 → `接口步骤：5 个`。
- 工作区：`git status --porcelain zapi/` 26 条；`git diff --stat -- zapi/` → 10 files changed, 99 insertions(+), 4549 deletions(-)；未跟踪 .mjs 4949 行。
- 探针文件 `/tmp/zapi-probe.md`、`/tmp/params.json` 已删除，仓库无新增杂物。

## 五、未验证项

- 未启 mock 服务复跑三份示例 HTML：`run` 的端到端行为沿用上一轮（75 用例覆盖），本轮未做像素级对比。
- P0-2 的字段差异来自静态比对 `commands/run.mjs:118-163` 与 `lib/report.mjs:75-115`，未实际 `run --json | jq` 与 `report --json | jq` 做字段集 diff（需先有新报告）。
- P1-3 未在 Node 18 上复现失败（本机仅 v22.22.3），结论依据 `Dirent.parentPath` 的版本引入记录。
- P2-2 的「按子命令校验选项」未试跑，是设计建议而非已验证改动。