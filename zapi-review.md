# zapi skill 审查（v1.5.0）

> 只读审查：本轮未修改 zapi/ 下任何文件（见第四节 git status）。

## 一、结论

还有优化空间，但不在功能，在「同一事实写多份」：命令签名抄了四份（且 `--version` 已漂移）、一个报告字段要过「HTML 渲染」与「内嵌 JSON」两套映射、维护规则在 SKILL.md 里重复两遍。先做 A1/A2（合计 < 30 行代码 + 2 条测试），就能把「改一个选项 / 加一个字段」从 4 处、2 处降到 1 处；大文件拆分（A3）排在 A2 之后，避免边拆边改映射。

## 二、优化清单

**A1 · P0 · 命令签名四处手写，`--version` 已经漂移**
- 位置：`zapi/scripts/zapi.mjs:17-24`（USAGE 用法段）、`zapi/SKILL.md:411-418`、`zapi/references/cli.md:6-13`、`zapi/scripts/README.md:68-75`；实现见 `zapi/scripts/zapi.mjs:77`。
- 原文：`node scripts/zapi.mjs run <path> [--timeout <ms>] [--json] [--persist-params]`（四份逐字相同）。
- 问题：`--version`/`-v` 在 zapi.mjs:77 已实现，USAGE 与三份文档都没列（全仓 grep `--version` 只命中实现行）；cli.md:3 自己写着「改命令行为时同步本文件与 SKILL.md 的命令速查表」，一致性靠人肉。
- 改法：① USAGE 在 `:51` 的 `-h, --help` 下补一行 `-v, --version`，cli.md 选项段同步；② 签名只留 USAGE 一份——SKILL.md:411-418 换成一行「子命令：new / new-doc / set / run / results / report，签名以 `node scripts/zapi.mjs --help` 为准」，删掉 cli.md:6-13、scripts/README.md:68-75 的 bash 块（各自保留语义说明）；③ regression.test.mjs 加用例：`execFile(zapi.mjs, ['--help'])` 解析出的子命令集合 == cli.md 表格的子命令集合。
- 收益：改一个选项 4 处 → 1 处，且有断言兜底。风险：读者要多跑一次 `--help`（只读、毫秒级）。优先级：P0。

**A2 · P0 · 一个字段两套映射：renderReport 在同一函数里序列化两次**
- 位置：`zapi/scripts/lib/report.mjs:45-46`（STEPS 用原始 steps，DATA 用 buildReportData）；渲染端 `:257` renderStep，序列化端 `:56` buildReportData。
- 原文：`:45 STEPS: steps.map((step, index) => renderStep(step, index)).join("\n"),` 与 `:46 DATA: serializeData(buildReportData({ flow, steps, summary, generatedAt })),`。
- 问题：renderStep 读 runner 原始 step 字段，buildReportData 把同一批字段再映射一遍（:64-104）。新增字段必须两处都改，否则 HTML 看得到、报告 JSON 里没有，`inspect.mjs:86` 的 formatReportText 也读不到；SKILL.md:461-462 把这条耦合写成人工规则。
- 改法：renderReport 里先 `const data = buildReportData(...)`，再 `STEPS: data.steps.map(...)`、`DATA: serializeData(data)`（3 行）。前提是核对 renderStep 用到的字段都在 data.steps 里：request/response 已原样透传（:93-94），branch/conditions 已映射为等价结构，需要补的只有 `doc.path/title` 与 `overrides.replaced/added` 这类展示字段。配一个 golden 用例：同一份流程改动前后 HTML 逐字节相同。
- 收益：报告字段从 2 处桥接降为 1 处，inspect 自动跟随。风险：内嵌 JSON 略增大（request/response 本就是大头）；漏字段由 golden 兜。优先级：P0。

**A3 · P1 · 四个大文件无边界，按依赖顺序拆**
- 位置：`zapi/scripts/lib/parser.mjs` 1143 行、`lib/runner.mjs` 1065 行、`zapi/scripts/zapi.mjs` 721 行、`zapi/scripts/test/regression.test.mjs` 2077 行（实测，与文档一致）。
- 问题：zapi.mjs:304-525 的 cmdRun 单函数 221 行；parser.mjs 29 个函数混正文解析、表格、表达式编译；runner.mjs 把 HTTP 组装、断言求值、lint、配置读取塞一起；regression.test.mjs 62 个 test()、0 个 describe、36 处 spawn。
- 改法（每步可单独验证）：① 先拆测试、不动 lib——test/parser.test.mjs（44-368、1096-1227、1531-1644）、runner.test.mjs（369-565、1228-1370、1645-1875）、report.test.mjs（676-880、1371-1530）、scaffold-config.test.mjs（883-1095）、cli.test.mjs（77-94、1876-2077），fixture 移到 test/helpers.mjs；② 拆 parser 为 lib/parser/{step,doc,expr,heading}.mjs（parseStep:413-617、parseApiDoc:274-368、compileExpression:943-951、buildTree:1034-1058），parser.mjs 保留为 barrel 重新导出，zapi.mjs 与测试的 import 不变；③ 拆 runner 为 lib/runner/{http,assert,lint,config,check}.mjs（sendRequest:491-631、runAssertions/runOps:637-688、lintSteps/lintStepRefs:859-933、getApiConfig/loadApiDoc:689-732、checkTestFile/checkTestText:944-1007），runner.mjs 留 runTestFile 编排，ctx 显式传参；④ CLI 只留 main/parseArgs（612-655）与 dispatch，cmdRun:304-525 → commands/run.mjs、cmdSet:174-261 → commands/set.mjs。
- 收益：单文件回到 300-400 行，改报告不必读整个 runner。风险：barrel 漏导出会运行时 undefined（靠 62 个用例兜）；拆分期间 git blame 断层。优先级：P1。

**A4 · P1 · SKILL.md 内部重复，维护规则与实现细节挤占正文**
- 位置：`zapi/SKILL.md:404-405` 与 `:461-462` 逐条同义；`:458` 又把「同步哪几份文件」写第三遍。
- 原文：`:405 改报告字段时同步 scripts/lib/report.mjs 的 buildReportData 与 scripts/lib/inspect.mjs` 与 `:462 改报告数据字段：... buildReportData 与 ... formatReportText 同步改`。
- 问题：同一维护规则在同一文件写两遍，改一处忘一处会自相矛盾；`:455-465`「维护本 skill」是改代码的人才需要的细节，agent 执行任务时白读。
- 改法：新建 `references/maintenance.md`，把 :455-465 整体搬过去并合并 :404-405 的同步说明；SKILL.md 留 3 行指针；目录结构 `:75-78` 补一行 maintenance.md；`:81` 的 lib 清单补 `json.mjs`（现有 8 个名字，实际 9 个文件）。
- 收益：SKILL.md 约减 20 行、少一处矛盾源。风险：多一个按需读的文件（`:26` 已声明 references 按需读）。优先级：P1。

**A5 · P1 · 循环引用守卫整段复制在 runFlow 与 checkTestText**
- 位置：`zapi/scripts/lib/runner.mjs:41-48` 与 `:954-961`。
- 原文：`前置条件循环引用：${[...ctx.stack, absPath].map((item) => path.basename(item)).join(" → ")}`（两处逐字相同，含报错文案）。
- 问题：同一段 7 行守卫 + 同一句文案写两遍，改文案或改路径展示必须两处同步；references/troubleshooting.md:11 的对应行只能对上其中一种写法。
- 改法：抽 `enterFlow(absPath, ctx)` 返回 release（或 `withFlowStack`），两处改 try/finally；文案提为 `CYCLE_MESSAGE` 常量。
- 收益：文案与栈维护单点。风险：极低，条件/前置用例（1228-1370）已覆盖。优先级：P1。

**A6 · P2 · 多余导出（导出面大于真实契约）**
- 位置：`zapi/scripts/lib/parser.mjs:1090` normalizeParamType、`:1095` normalizeRequired、`zapi/scripts/lib/runner.mjs:954` checkTestText。
- 原文：`export function normalizeParamType(value) {`
- 问题：前两个只被同文件 :1102/:1113 调用，checkTestText 没有任何外部 import（grep 只命中定义与同文件调用）；读代码会误以为是对外 API，重构时不敢动。
- 改法：去掉两处 export；checkTestText 若要承担「写盘前预检」，就接到 cmdNew/cmdNewDoc 调用点，否则一并去掉 export。
- 收益：导出面 = 真实契约。风险：本 skill 自包含、无第三方 import，无破坏面。优先级：P2。

**A7 · P2 · 文档里的预期数字没有自动核对，且两处口径不一**
- 位置：`zapi/README.md:23-40`、`zapi/references/checklist.md:15` 与 `:19`、`zapi/scripts/README.md:136` 与 `:52`。
- 原文：`示例：examples/conditional-flow.md（7 步，2 个条件步骤，2 步跳过）`。
- 问题：同一份示例的报告规模两处口径不同（7 个 ### 步骤 vs 共 8 = 7 流程 + 1 前置登录），读者要自己对账；这些期望值没有任何测试固定，改示例或改输出格式时文档静默过期。
- 改法：统一成「共 8 步（1 前置 + 7 流程，其中 2 个条件步骤）」；在 regression.test.mjs 对 run 的文本输出加断言（含「共 8」「6 通过 / 0 失败 / 2 跳过」），以后文档数字以该断言为准。
- 收益：文档数字可被 CI 抓住。风险：示例若合法变更，测试与文档要一起改（这正是目的）。优先级：P2。

**A8 · P2 · 报错文案与 troubleshooting 表双写，无法互相校验**
- 位置：`zapi/references/troubleshooting.md:10-11`、`:36` 与 `zapi/scripts/lib/runner.mjs:44`、`:957` 及其它模板字符串。
- 原文：`| 前置条件循环引用 | 检查 > ./x.md 的引用链 |`。
- 问题：文档按「报错文案 → 处理」组织，文案却散在 runner/parser 十几处模板字符串里，改一个字文档就失配；没有测试断言「文档里的文案都能在代码里找到」。
- 改法：文案集中到 `lib/errors.mjs`（导出常量或 `message(code, params)`），runner/parser 引用它；troubleshooting 首列改错误码；加测试：表格错误码集合 ⊆ errors.mjs 导出集合。
- 收益：文案单点、文档可校验。风险：中文化改动会撞上用例里的断言文本，需一次性对齐（约 20 处）。优先级：P2。

## 三、明确不改

- 不加功能：重试、鉴权、并发压测、常驻 mock 都不做（SKILL.md:20 已排除）；本轮不动 DSL 语义、不动 HTML 视觉与交互。
- 不引第三方依赖：`package.json` 无依赖是刻意设计（Node ≥ 18.17 内置 fetch），拆分只加文件不加包。
- 不删 `examples/response/` 下 8 份 HTML、不动 `.gitignore:12`（`zapi/examples/response/`）；这些产物本就不入库，不构成改动。
- 不重命名 `examples/*.md`、`templates/*.md`：文档引用点多，收益不抵风险。
- 不动占位符契约（`{{STEPS}}`/`{{DATA}}`/`{{SIDEBAR}}`）与 `<script id="zapi-data">` 的读取格式，旧报告兼容回退逻辑保留。
- 不做一次性大重构：A3 的四步各自可独立合并、独立回滚。

## 四、验证记录（cwd 均为 zapi/scripts）

- `node --version` → v22.22.3，EXIT 0。
- `node zapi.mjs --help` → 打印用法/子命令/选项，EXIT 0；用法段无 `--version`。
- `node zapi.mjs --version` → `1.5.0`，EXIT 0（与 package.json:3 一致）。
- `node zapi.mjs run ../examples/user-flow.md --persit-params` → `错误：未知选项：--persit-params（是想写 --persist-params 吗？）` + 完整 USAGE，EXIT 2。
- `node zapi.mjs run ../examples/user-flow.md --check` → 校验通过，接口步骤 4 个（测试流程 3、前置条件 1），EXIT 0。
- `node zapi.mjs run ../examples/conditional-flow.md --check` → 校验通过，接口步骤 5 个、条件步骤 2 个，EXIT 0（与「7 步 = 5 + 2」一致）。
- `node --test test/regression.test.mjs` → 62 tests / 24 pass / 38 fail，EXIT 1；失败全为 `EROFS: read-only file system, mkdtemp '/tmp/zapi-*'`，归入第五节。
- `git status --porcelain zapi/` → 空输出，EXIT 0（收尾复核仍为空）。

## 五、未验证项

1. 回归全绿：本会话只读，/tmp 与工作区都不可写，38 个用例在 mkdtemp 处 EROFS 失败；需要写 `response/` 的端到端断言同样没跑。影响：A2 的 golden、A3 的「每步 62 通过」只有设计，没有执行证据。补验：可写环境跑 `node --test test/regression.test.mjs`，应为 62/62。
2. 报告视觉与逐字节一致性：未在浏览器打开 `examples/response/*.html` 对照，A2 的「HTML 不变」只是设计口径。
3. 内嵌 JSON 膨胀幅度：未实测（A2 的风险项），需要一份含 multipart 上传与完整响应体的流程来量。
4. 文档行数与函数跨度均为本轮实测（SKILL.md 473、parser 1143、runner 1065、zapi.mjs 721、report 520、regression 2077），未与历史版本比对，未发现与文档声明不一致之处。
