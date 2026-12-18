# zapi skill 第五轮审查（v1.6.0）

> 只读审查 `zapi/`，基准提交 `1bd8fc6`。本轮未改源码与库文档，唯一变动是覆盖本报告（见第四节）；上一版四轮报告与三轮报告已删，原文见 `1bd8fc6`、`2458eb0` 的历史。

## 一、结论

还有优化空间，但没有 P0。79 个用例全绿；43 个 `.mjs` 静态扫描：`export *` 0、死导出 0、未用 import 2。问题集中在「上轮收窄 barrel + 目录拆分」留下的接缝：三处文档仍按拆分前的全量导出描述、目录树漏掉两个新模块、行为级文案仍是三处各写一份而测试只锁命令集合、端到端只跑了三份示例中的一份。共 9 条：P1 2 条、P2 7 条，都不需要回滚设计。

建议顺序：P1-1（行为文案收一处）与 P1-2（e2e 扩到三份示例）先做，它们决定后面文档改动是否还会漂；P2-1/P2-2/P2-3 是半小时内的文档与测试口径修正；P2-4..P2-7 随手清。

### 上一轮 9 条状态

| 编号 | 上轮条目 | 状态 | 证据 |
| --- | --- | --- | --- |
| P1-1 | `run` 认领 `--url`/`--method` 却不读 | 已修复 | `commands/args.mjs:20` 已删；`cli-docs.test.mjs` 断言 `run --url` EXIT 2 |
| P1-2 | 选项测试没锁「子命令↔选项」 | 已修复 | `cli-docs.test.mjs` 的 `usageCommandFlags` 与 `COMMAND_FLAGS` 逐子命令比对 |
| P2-1 | 报告注释没提 `serializeStep` | 已修复 | `lib/report.mjs:27` 注释已改 |
| P2-2 | `maintenance.md` 引用旧函数名 | 已修复 | `references/maintenance.md:21` 已改 `serializeStep` |
| P2-3 | `parser/flow.mjs` 末尾重复 re-export | 已修复 | 该行已删 |
| P2-4 | parser barrel 导出面过宽 | 已收窄 | `lib/parser.mjs` 仅剩 3 个导出 → 留下本轮 P2-1 |
| P2-5 | 版本没跟进 | 已修复 | `scripts/package.json:3` 为 1.6.0 |
| P2-6 | `--name` 与目标路径同时给不报错 | 已修复 | `commands/scaffold.mjs:20` 抛用法错误，实测 EXIT 2 |
| P2-7 | 文档数字没有实跑证据 | 部分修复 | user-flow 已 e2e；conditional/api 仍缺 → 本轮 P1-2 |

## 二、问题清单

### P1-1 行为文案仍是三处复写，测试只锁命令集合与选项
- 文件：`zapi/SKILL.md:412-420`、`zapi/scripts/README.md:71-87`、`zapi/references/cli.md:7` 与 `:70-82`。
- 原文：`SKILL.md:420`「未知选项直接报错（退出码 2）并给出最接近的候选；任意子命令加 `--help` 打印用法。」`scripts/README.md:80` 逐字同句，`cli.md:7` 同义。
- 问题：命令签名已收成 USAGE 一处，但行为句（默认 30000 ms、未知选项退出码 2、GET 不能带请求体、`--keep` 必须与 `--prune` 同用）仍三份；`cli-docs.test.mjs` 只比对子命令集合与选项集，任何一句改动都不会变红——上一轮修掉的「签名四处复抄」换了个粒度又回来了。
- 改法：`SKILL.md` 的 6 条 bullet 压成一句指针（下文已有「完整行为见 `references/cli.md`」）；`scripts/README.md` 的「行为」列改成章节指针；`cli-docs.test.mjs` 加 3 条关键句断言（`默认 30000`、`退出码 2`、`--keep` 必须与 `--prune` 同用），只锁 `cli.md`。
- 收益：行为描述回到一处。风险：极低，两处仍能看出「去哪查」。P1

### P1-2 e2e 只跑 user-flow，conditional/api 的数字仍靠文档互证
- 文件：`zapi/scripts/test/doc-numbers.test.mjs:35-70`（字符串互证）、`:117-190`（唯一 mock 实跑用例）。
- 原文：第二步只断言 `readme.includes("步骤：5 通过 / 0 失败 / 共 5")`，条件流程则要求 `checklist.md` 与 `scripts/README.md` 含 `6 通过 / 0 失败 / 2 跳过 / 共 8`。
- 问题：三份示例只有 user-flow 真跑；conditional-flow 的跳过数与 api-flow 的 `19/19` 只要文档不动，代码改了测试也全绿。条件分支与「文档断言叠加」恰是回归价值最高的两处，上一轮 P2-7 只补了三分之一。
- 改法：把 mock 用例的 helper 泛化成 `runFlow(name)`（cp examples → 改 `params.json` 的 baseUrl → spawn `run` → 断言文本），循环跑三份示例，期望值从 `checklist.md` 读；`finally` 里 kill mock + `rm -rf`。
- 收益：文档数字升级为运行事实。风险：mock 串行跑，约 +2s。P1

### P2-1 barrel 收窄后三处文档仍按「全量导出」描述，版本只升 minor
- 文件：`zapi/scripts/lib/parser.mjs:2-4`、`zapi/scripts/README.md:157`、`zapi/references/maintenance.md:23`。
- 原文：`parser.mjs:4`「文本与标题工具在 parser/text.mjs；对外 API 与拆分前一致。」；`README.md:157`「| `lib/parser.mjs` | 解析入口（barrel）：`parser/` 下的模块统一从这里导出 |」。
- 问题：上一轮 P2-4 把 barrel 收到 3 个导出，注释仍说「与拆分前一致」、模块表仍说「统一从这里导出」；`package.json` 只升到 1.6.0（minor），按自述这是破坏性变更。
- 改法：注释改为「只导出 parseTestFile / parseApiDoc / TestFileError，`parser/` 深路径供本仓内部使用」；README 表同口径；`maintenance.md:23` 把「是 barrel」改成「是入口文件」。版本保持 1.6.0 可接受（无外部消费者），但在提交信息里点明导出面收窄。
- 收益：文档与真实导出面一致。风险：无。P2

### P2-2 目录树漏两个模块，测试名承诺文件级一致却只验目录
- 文件：`zapi/SKILL.md:83`；`zapi/scripts/test/doc-numbers.test.mjs:110-116`（用例「模块表、目录树与真实脚本文件一致」）。
- 原文：`SKILL.md:83``│   ├── lib/  # parser/（解析）、runner/（执行），以及 dsl / json / report / inspect / scaffold / results / config`——漏 `fs-utils.mjs`、`meta.mjs`。
- 问题：上一轮新增的两个 lib 文件只进了 README 模块表；树用例只断言 `commands/`、`lib/`、`test/` 三个目录存在，用例名承诺的「文件一致」没实现，所以漂移进不来测试。
- 改法：树注释补 `fs-utils`、`meta`；用例改为从 README 模块表的每个叶子名断言出现在 `SKILL.md` 目录树里（或反向比对）。
- 收益：目录树与真实文件同源。风险：无。P2

### P2-3 编辑工具贴士混进 zapi 文档三处，测试专门豁免它
- 文件：`zapi/SKILL.md:451`、`zapi/references/maintenance.md:7`、`zapi/references/troubleshooting.md:37`；豁免在 `zapi/scripts/test/doc-errors.test.mjs:14`。
- 原文：`troubleshooting.md:37`「| edit 报 file has not been read | 先 read 该文件再改；该报错取决于编辑工具，不是通用规则；改完同步命令表 |」
- 问题：这是 agent 编辑工具的报错，不是 zapi 报错，却进了「按报错文案查处理办法」的表；`doc-errors` 的 `SYMPTOM` 正则里专门有 `edit 报` 分支把它排除，所以测试一直绿。同一句在 SKILL 与维护文档各一份，正违反本 skill 的「同一事实只写一处」。
- 改法：删 `troubleshooting.md:37` 整行与 `SYMPTOM` 的 `edit 报` 分支；`SKILL.md:451`、`maintenance.md:7` 删掉工具相关半句，只留「改动前先读目标文件与同步点表」。
- 收益：文档只讲 zapi，测试不再放水。风险：无。P2

### P2-4 `--check` 分支跳过选项校验：`--timeout` / `--persist-params` 静默接受
- 文件：`zapi/scripts/commands/run.mjs:15`（check 分支）、`:90-96`（校验写在 check 之后）。
- 原文：`run.mjs:90`「if (flags.timeout !== undefined && typeof flags.timeout !== "string") {」
- 问题：实测 `run ../examples/user-flow.md --check --timeout abc` EXIT 0、`--check --persist-params` EXIT 0，都被静默吞掉；`:90` 的 `typeof` 守卫恒假——`parseArgs` 只产出字符串，真正拦住 `abc` 的是 `:94`。
- 改法：把超时解析与校验提到 `if (flags.check)` 之前；`--check` 与 `--persist-params` 同给时抛 `UsageError`（或在 `cli.md` 明写「check 忽略」）；删 `:90` 惰性守卫，补两条断言。
- 收益：同类「认领但不生效」选项清零。风险：极低。P2

### P2-5 scaffold 自备 `fileExists`，与 `fs-utils.isFile` 重复
- 文件：`zapi/scripts/lib/scaffold.mjs:297-304`；`zapi/scripts/lib/fs-utils.mjs:5-12`；调用点 `scaffold.mjs:20`、`:61`、`:175`。
- 原文：`async function fileExists(file) { try { await fs.access(file); return true; } catch { return false; } }`
- 问题：上一轮已把 `isFile` 抽到 `fs-utils` 给 config/inspect 共用，scaffold 仍留一份；语义还差一处：目录也返回 true，而 `isFile` 返回 false。
- 改法：删本地函数改 import `isFile`；若确需区分目录，在调用点补「目标已存在且是目录」文案。补一条「同名目录」用例。
- 收益：文件系统小工具名副其实。风险：同名目录的报错文案会变，用例兜住即可。P2

### P2-6 `parser/flow.mjs` 残留 2 个未用 import
- 文件：`zapi/scripts/lib/parser/flow.mjs:4`。
- 原文：`import { parseCodeBlock, parseUrl, parseAssertions, parseOps, collectStatements, parseStatement, compileExpression } from "./blocks.mjs";`
- 问题：上一轮删掉末尾 re-export 后，`parseCodeBlock` 与 `collectStatements` 在 flow 内已无使用（真消费者是 `doc.mjs`）；静态扫描 2 条未用 import 全是它。
- 改法：从 import 列表删这两个名字。收益：读者不再误以为 flow 解析代码块。风险：无。P2

### P2-7 拼错子命令再配 `--help` 会静默成功
- 文件：`zapi/scripts/zapi.mjs:53-58`（首参 help 处理）、`:62-66`（子命令后 `--help` 处理）。
- 原文：`zapi.mjs:55`「if (!command || command === "-h" || command === "--help" || command === "help") {」
- 问题：`node zapi.mjs bogus --help` EXIT 0 直接打印 USAGE，不报「未知子命令」，拼错时看不出错；USAGE 第 48 行还写着「子命令后同样可用」，让这个短路看起来像特性。
- 改法：先校验 `command` 属于 `COMMAND_FLAGS`（或为 help），再处理 `-h`/`--help`；拼错时统一报「未知子命令：bogus（是想写 new 吗？）」。
- 收益：拼错不静默。风险：低，需改一条现有 help 用例的预期并同步 `cli.md`。P2

## 三、明确不改

- 不加功能：重试、鉴权、并发编排、常驻 mock 仍按 `SKILL.md:20` 排除，本轮只补文档与测试口径。
- 不改契约：`{{STEPS}}` / `{{DATA}}` / `{{SIDEBAR}}` 与 `<script type="application/json" id="zapi-data">`；不碰 `templates/`。
- 不动 `examples/` 与根 `.gitignore:12`，不删 `examples/response/` 下的 HTML。
- 不引第三方依赖，不重排目录。
- DSL 用 `new Function` 是设计（只跑可信文件，README/SKILL 已写明），不改成沙箱。
- `--check --json` 的 `steps` 是数字、`run --json` 的 `steps` 是数组：`cli.md:78` 已写明两口径，重命名属破坏性变更，收益低，不改。

## 四、验证记录

| 命令 | 结果 |
| --- | --- |
| `node --test test/*.test.mjs`（cwd `zapi/scripts`） | 79 tests / 79 pass，EXIT 0（v22.22.3） |
| `node zapi.mjs --version` | `1.6.0`，EXIT 0 |
| `node zapi.mjs run ../examples/user-flow.md --check` | EXIT 0，「接口步骤：4 个（测试流程 3，前置条件 1）」「断言：14/14 通过」 |
| `... --check --timeout abc` | EXIT 0，静默接受（P2-4） |
| `... --check --persist-params` | EXIT 0，静默忽略（P2-4） |
| `node zapi.mjs bogus --help` | EXIT 0，打印 USAGE，不报未知子命令（P2-7） |
| `node zapi.mjs new /tmp/n.md "1. 登录 POST /api/auth/login" --name ''` | EXIT 2，文案正常（上一轮 P2-6 未回归） |
| `/tmp/audit5.mjs` 静态扫描 | FILES 43、STAR 0、DEAD_EXPORTS 0、UNUSED_IMPORTS 2（flow.mjs 的 `parseCodeBlock`、`collectStatements`）、EXPORT_COUNT 103 |
| `git status --porcelain zapi/` | ` M zapi/review.md`（唯一变动） |
| `git diff --stat -- zapi/ ':!zapi/review.md'` | 空：源码、模板、references 零改动 |

## 五、未验证项

- 未启动 mock 重跑三份示例报告：P1-2 说的「conditional/api 数字无实跑」正因本轮也未跑，只做了静态与 `--check`。
- 报告 HTML 的视觉与交互（侧边栏切换、搜索、`#step-N` 定位、窄屏抽屉）未在浏览器复核。
- Node 18 未实测：`package.json` 声明 `>=18.17`，本次全部命令在 v22.22.3 下跑。
- P2-7 若新增「未知子命令」文案，需再确认 `cli.md` 与 `troubleshooting.md` 的落点，本轮未预先改。
