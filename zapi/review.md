# zapi skill 四轮审查（v1.5.0）

> 只读审查 `zapi/`：本轮未改任何源码与库文档，只覆盖本报告。上一版三轮报告已被本文件替换，原文见 `35cebd2`、`2458eb0` 的历史。

> 修复状态（2026-12-15）：本报告 9 条已全部修复，`node --test test/*.test.mjs` 79/79 通过，版本升到 1.6.0；下文"问题清单"保留审查时的原文与行号。

## 一、结论

还有优化空间，但已经没有 P0：77 个用例全绿，三份示例对 mock 全跑通，上一轮 11 条建议全部落地且有测试兜底。剩下的集中在两类——(1) 上轮修复自身留下的边角：`run` 登记了 `--url`/`--method` 却从不读取（P1），而新增的选项用例只锁「全局选项集合」、没锁「子命令↔选项」的对应（P1），所以没抓住；(2) 文档与注释没跟上 `serializeStep` 的单源改造（2 处），公共导出面仍比真实契约大（2 处）。

建议顺序：P1-1 + P1-2 一起做才闭环（删死选项 + 用例改成按子命令解析 USAGE 行）；P2-1/P2-2 文档 5 分钟可改；P2-3/P2-4 导出面一次收干净；P2-5 版本号与 P2-6 `--name` 随下次发版；P2-7 需要管 mock，单独排。

### 上一轮 11 条状态

| 编号 | 上轮条目 | 状态 | 证据 |
| --- | --- | --- | --- |
| P0-1 | `run --json` 第三套字段映射 | 已解决 | `lib/report.mjs:59` 的 `serializeStep`；`commands/run.mjs:118` 传 `full: false`；`cli-docs.test.mjs:99-119` 断言字段集一致 |
| P1-1 | `parser/flow.mjs` ↔ `doc.mjs` 模块环 | 已解决 | 新增 `lib/parser/blocks.mjs`；本轮扫描 0 环（脚本见第四节） |
| P1-2 | 39 个死导出 / 192 个未用 import | 已解决 | 本轮复扫 0 / 0 |
| P1-3 | engines 18.17 与 `Dirent.parentPath` 不符 | 已解决 | `test/helpers.mjs:264` 自写 `walkFiles`；全仓 `parentPath` 只剩这句注释 |
| P1-4 | scaffold 三份同义报错 | 已解决 | `commands/scaffold.mjs:9` 的 `NEW_NEEDS_TARGET` 单常量；`lib/scaffold.mjs:88` 只抛短句 + code |
| P1-5 | `new Function` 两处各写一份 | 已解决 | 全仓仅 `lib/dsl.mjs:33` 一处；`blocks.mjs` 复用 `buildExpression` |
| P2-1 | `isFile` / `readMeta` 重复 | 已解决 | `lib/fs-utils.mjs`、`lib/meta.mjs` 各一份，inspect/results 共用 |
| P2-2 | 选项不按子命令校验 | 已解决 | `commands/args.mjs:14` 的 `COMMAND_FLAGS`；实测 `new x --json` EXIT 2 |
| P2-3 | `--check` 的 `steps` 与「接口步骤」两个口径 | 已解决 | `references/cli.md:78` 写明两者口径不同 |
| P2-4 | 连续空行与未用 import | 已解决 | 复扫 0 未用 import；`zapi.mjs` 无连续空行 |
| P2-5 | USAGE 选项表无一致性测试 | 部分解决 | `cli-docs.test.mjs:120` 已对齐全局集合；子命令级对应仍未锁 → 本轮 P1-2 |

## 二、问题清单

### P1-1 `run` 认领了 `--url`/`--method`，却从不读取
- 文件：`zapi/scripts/commands/args.mjs:20`；消费方 `zapi/scripts/commands/run.mjs:10`。
- 原文：`run: ["check", "json", "timeout", "persist-params", "url", "method", "help"],`
- 问题：`cmdRun` 只读 check/json/timeout/persist-params，`--url`/`--method` 被 parseArgs 收下后没有下文；USAGE 的 run 行也没列这两项，等于「不可发现、却静默接受」。实测 `run ../examples/user-flow.md --check --url /nope --method PATCH` EXIT 0，输出与不带参数逐字相同——正是上轮 P2-2 要消灭的那类静默吞掉。
- 改法：从 run 的 `COMMAND_FLAGS` 删掉 url/method；补一条 `run --url` 应报「选项 --url 不能用于 run 子命令」并退出 2 的断言。
- 收益：选项表 = 真实行为。风险：极低，USAGE 与文档本来就没承诺这两项。P1

### P1-2 选项测试只锁全局集合，没锁「子命令↔选项」
- 文件：`zapi/scripts/test/cli-docs.test.mjs:120-137`（用例「每个子命令只接受自己文档里列出的选项」）。
- 原文：`for (const flag of ALL_FLAGS) { assert.ok(known.has(flag), …); assert.ok(help.includes(\`--${flag}\`), …); }`
- 问题：判据是「每个全局选项至少被某个子命令认领、且在 USAGE 任意位置出现过一次」。`url`/`method` 因为 new-doc 行里有，run 多认领也不会红，P1-1 就是这样漏过去的。
- 改法：解析 USAGE「用法：」每行（`node scripts/zapi.mjs <cmd> …`）里的 `--x` 集合，与 `COMMAND_FLAGS[cmd]` 逐一 deepEqual；再单独断言 `-v/--version` 不属于任何子命令。
- 收益：选项与文档任何一侧漂移都会红。风险：低，解析要兼容 `[--keep <n>]` 这类带值写法。P1

### P2-1 `report.mjs` 注释还停在旧单源
- 文件：`zapi/scripts/lib/report.mjs:27`。
- 原文：`// 只序列化一次：侧边栏、步骤区与内嵌 JSON 都读同一份 data，加字段只改 buildReportData。`
- 问题：现在加字段改的是 `serializeStep`（:59），`buildReportData` 只是外壳；照注释改会漏掉 `run --json`。
- 改法：改成「加字段只改 serializeStep」一句。收益：注释与 P0-1 的结论一致。风险：无。P2

### P2-2 `maintenance.md` 条件步骤一行仍指向 `buildReportData`
- 文件：`zapi/references/maintenance.md:21`。
- 原文：``…`scripts/lib/report.mjs` 的 `renderConditions` 与 `buildReportData` 的 `kind`/`branch`/`conditionResult`/`skippedReason`…``
- 问题：这四个字段现在由 `serializeStep` 产出（report.mjs:64-85），维护表把人指到旧函数；同表 :20 已改成 serializeStep，前后自相矛盾。
- 改法：把这一行的 `buildReportData` 换成 `serializeStep`。收益：同步点表重新自洽。风险：无。P2

### P2-3 `flow.mjs` 末尾重复 re-export blocks 的 7 个符号
- 文件：`zapi/scripts/lib/parser/flow.mjs:490`。
- 原文：`export { parseCodeBlock, parseUrl, parseAssertions, parseOps, collectStatements, parseStatement, compileExpression };`
- 问题：这 7 个名字已由 `blocks.mjs` 导出，`parser.mjs:10` 的 `export *` 又会透传，同一符号两条公共出口；全仓实测没有从 flow/parser 导入它们的消费者（doc.mjs 直接用 blocks）。
- 改法：删掉该行（顶部 import 保留），跑 77 用例。收益：出口唯一。风险：极低，仓库外无承诺。P2

### P2-4 barrel 的 `export *` 把内部工具抬成公共 API
- 文件：`zapi/scripts/lib/parser.mjs:7-8`。
- 原文：`export * from "./parser/sections.mjs";` / `export * from "./parser/text.mjs";`
- 问题：仓库内实际只 import `parseTestFile`、`parseApiDoc`、`TestFileError` 三个名字，但 barrel 顺带导出了 `findTopLevel`、`buildTree`、`stripComments`、`SECTION_NAMES`、`parseCodeBlock` 等 20+ 个内部符号，对外契约虚胖。
- 改法：barrel 改显式名单，只导出三个真名字；配合 P2-3 删除 flow 尾部 re-export 后自然收敛。收益：公共 API = 真契约。风险：仓库外若有深引会断（README 未承诺）。P2

### P2-5 行为已变，版本仍是 1.5.0
- 文件：`zapi/scripts/package.json:3`。
- 原文：`"version": "1.5.0",`
- 问题：上轮改造引入了新的用法错误（跨子命令选项 EXIT 2）、字段统一与文案收敛，属于可感知的对外变化；版本不动会让报告里的 `{{VERSION}}`、skill 更新与回滚无法区分「哪一版行为」。
- 改法：升 `1.6.0`，不改任何契约字段。收益：报告与安装侧可追溯。风险：极低（仅版本字符串）。P2

### P2-6 `new --name` 在给了 path 时被静默忽略
- 文件：`zapi/scripts/commands/scaffold.mjs:25`、`zapi/scripts/lib/scaffold.mjs:81`。
- 原文：`if (explicit) { … return { absPath: path.resolve(withExt), usedDefaultDir: false }; }`（`resolveFlowTarget` 在 target 存在时提前返回，`name` 不再参与）
- 问题：`new /tmp/x.md "1. 登录 POST /api/auth/login" --name 别的名字` 实测 EXIT 0，文件名仍是 `/tmp/x.md`，参数无提示地被丢弃；与 P2-2/P1-1 同类的「选项无作用」。
- 改法：给了 target 又给 `--name` 时报用法错误；或文档写明 `--name` 只对省略 path 生效，并补一条用例。收益：参数不骗人。风险：低（文档只承诺省略 path 场景）。P2

### P2-7 文档断言数只做文档互证，没跟实跑核对
- 文件：`zapi/scripts/test/doc-numbers.test.mjs:56-63`。
- 原文：`const hits = docs.filter((text) => text.includes("断言：14/14 通过")).length; assert.equal(hits, 3, …)`
- 问题：三份文档互相比对，但没跑一次真实 user-flow 确认 14/14；示例断言一改，三份文档会一起错且测试全绿（本轮实跑确认当前确实是 14/14，风险未爆）。
- 改法：该用例里起 `examples/mock-server.mjs`（随机端口）再 `run`，断言「断言：14/14 通过」；或把 `--check` 的断言总数与文档对齐。收益：预期数字有执行证据。风险：中（要管 mock 生命周期与端口）。P2

## 三、明确不改

- 不加功能、不引依赖：重试、鉴权、压测、常驻 mock 仍是 `SKILL.md:20` 的排除项；`scripts/package.json` 只有 `test` 一个脚本。
- 不动契约与产物：`{{STEPS}}`/`{{DATA}}`/`{{SIDEBAR}}`、`<script id="zapi-data">`、`--json` 既有字段名、报告 HTML 结构；`examples/`、8 份历史报告与 `.gitignore:12` 保持原样。
- DSL 继续用 `new Function`：只跑可信流程文件（`README.md:115`、`SKILL.md:176`、`SKILL.md:437`），不是沙箱。
- 不拆 `report.mjs`（555 行）：本轮只做单源与注释修正，真要拆按 data/render 两半单独排期。

## 四、验证记录

- `cd zapi/scripts && node --test test/*.test.mjs` → `# tests 77 / # pass 77 / # fail 0`，EXIT 0（v22.22.3）。
- `node zapi.mjs --help` EXIT 0；`node zapi.mjs --version` → `1.5.0`，EXIT 0。
- `run ../examples/user-flow.md --check` → 接口步骤 4 个（测试流程 3，前置条件 1），EXIT 0；`conditional-flow --check` → 接口 5、条件 2、分支 7 处，EXIT 0。
- 起 `examples/mock-server.mjs`（127.0.0.1:8787）跑 `/tmp/zapi-review4` 副本：user-flow EXIT 0（步骤 5 通过 / 0 失败 / 共 5，断言 14/14）、conditional-flow EXIT 0（6 通过 / 2 跳过 / 共 8，断言 9/9）、api-flow EXIT 0（5 通过 / 0 失败 / 共 5，断言 19/19）。
- `results /tmp/zapi-review4/user-flow.md` 列出 1 份；`report` 读新报告 `--json` → `legacy:false`、`passed`、5 步；读旧报告 `examples/response/user-flow-20261212172144.html` → 流程/生成/5-5 通过/14-14 断言，EXIT 0。
- 复扫脚本（/tmp，未入库）：死导出 0、未用 import 0、模块环 0；`new Function` 全仓仅 `dsl.mjs:33`；`parentPath` 仅 `test/helpers.mjs:264` 注释。
- 实测 P1-1：`run ../examples/user-flow.md --check --url /nope --method PATCH` → EXIT 0，输出无变化。
- 实测 P2-6：`new /tmp/zapi4-probe.md "1. 登录 POST /api/auth/login" --name 别的名字` → EXIT 0，仍是 `/tmp/zapi4-probe.md`。
- 行数：SKILL.md 457、README.md 127、cli.md 97、maintenance.md 30、scripts/README.md 241；report.mjs 555、flow.mjs 490、runner.mjs 457、zapi.mjs 94。
- `git status --porcelain zapi/` → 仅 ` M zapi/review.md`（本报告），源码与库文档零改动；`git diff --stat -- zapi/` 也只有 review.md。

## 五、未验证项

- P1-2 的 USAGE 行解析器只是设计，未写；`[--keep <n>]` 这类带值写法要实测。
- P2-7 需要管 mock 进程与端口，本轮未实做；现有用例仍是文档互证。
- 未做 HTML 逐字节对比（本轮只比文本摘要与退出码）；报告视觉未在浏览器复查。
- Node 18.17 未实跑，P1-3 的结论依据「`test/helpers.mjs` 已不依赖 parentPath」的静态检查。
