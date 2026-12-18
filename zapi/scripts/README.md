# zapi scripts

解析并执行 Markdown 接口测试流程，输出 HTML 响应报告。

## 依赖声明

- 运行时：Node.js ≥ 18.17（使用内置 `fetch`、`AbortController`、`URLSearchParams`）。
- 第三方包：无。`package.json` 的 `dependencies` 为空对象，不需要 `npm install`。
- 操作系统：任意能运行 Node.js 的平台。

## 运行示例

```bash
# 终端 A：启动本地 mock（仅 examples/ 使用，不连接任何真实业务系统）
node examples/mock-server.mjs

# 终端 B：运行示例流程
node scripts/zapi.mjs run examples/user-flow.md

# 条件步骤示例（true/false 分支、跳过）
node scripts/zapi.mjs run examples/conditional-flow.md

# 查看历史结果
node scripts/zapi.mjs results examples/user-flow.md

# 直接读最新报告的断言明细（不必打开 HTML）
node scripts/zapi.mjs report examples/user-flow.md

# 只保留最新一份报告
node scripts/zapi.mjs results examples/user-flow.md --prune
```

预期输出：

```
流程：user-flow
文件：.../examples/user-flow.md
步骤：5 通过 / 0 失败 / 共 5
断言：14/14 通过
耗时：25 ms
  ✓ [前置流程 login-flow.md] 1. 登录获取令牌（断言 3/3）
  ✓ [前置条件] 1. 服务健康检查（断言 2/2）
  ✓ [测试流程] 1. 查询用户详情（断言 3/3）
  ✓ [测试流程] 2. 查询订单列表（断言 3/3）
  ✓ [测试流程] 3. 创建订单（断言 3/3）
报告：.../examples/response/user-flow-20261118161230.html
```

条件步骤示例（`examples/conditional-flow.md`，第 2 步条件不成立、第 5 步条件成立，第 3、7 步被跳过）：

```
步骤：6 通过 / 0 失败 / 2 跳过 / 共 8
断言：9/9 通过
  ✓ [前置流程 login-flow.md] 1. 登录获取令牌（断言 3/3）
  ✓ [测试流程] 1. 查询 beta 开关（断言 2/2）
  ✓ [测试流程] 2. 判断 beta 开关是否开启（条件 false）
      条件 ✗：steps[1].response.body.data.enabled == true — 实际值：false
  - [测试流程] 3. 查询用户详情（beta 开启时） — 跳过：条件步骤 2 结果为 false，本步骤要求 true
  ✓ [测试流程] 4. 查询 stable 开关（beta 关闭时）（断言 2/2）
  ✓ [测试流程] 5. 判断 stable 开关是否开启（条件 true）
  ✓ [测试流程] 6. 查询订单列表（beta 关闭且 stable 开启）（断言 2/2）
  - [测试流程] 7. 服务健康检查（beta 关闭且 stable 关闭） — 跳过：条件步骤 5 结果为 true，本步骤要求 false
```

## 命令

签名与选项以 `node scripts/zapi.mjs --help` 为准（唯一来源），下表只说明各子命令的行为。

| 子命令 | 参数 | 行为 |
| - | - | - |
| `new` | 可选 `path`、可选流程描述、`--force`、`--name` | 用 `templates/test-flow.md` 生成新流程；创建同级 `params.json` 与 `response/`；配置了 `autoTestPath` 时可省略 `path`，文件落到默认目录，文件名取第一个接口步骤名或 `--name` |
| `new-doc` | `path` 或接口描述、可选接口描述、`--url`、`--method`、`--force` | 用 `templates/api-doc.md` 生成单接口文档；只写文件名时落到 `apiPath` 目录；给 `--url` 时按 `[接口描述]-[路径]-[方法].md` 推导文件名并预填 `url` 段 |
| `set` | 可选变量名、可选变量值、`--json` | 读写 `.zapi/config.json` 的 `apiPath`/`autoTestPath`；不带参数列出当前配置，只给变量名查单项，给变量名+值写入（保留其他键） |
| `run` | `path`、`--timeout`、`--check`、`--json`、`--persist-params` | 解析并执行；报告写入同级 `response/`；`--persist-params` 回写 `=> param.xxx` 赋值；文本输出带每步断言数、条件结果、跳过原因与失败断言明细，`--json` 的 `steps[].assertions`/`failedOps`/`responseCode`/`kind`/`branch`/`conditionResult`/`skippedReason` 给结构化明细 |
| `results` | `path`、`--json`、`--prune`、`--keep` | 列出该文件的历史报告；`--prune` 删除旧报告，默认保留最新 1 份，`--keep 0` 清空 |
| `report` | `path`、`--file`、`--assertions`、`--body`、`--full`、`--json` | 读取报告内嵌数据，打印步骤、断言通过数与失败明细；`path` 可为 Markdown（取最新报告）或 `.html`；退出码 0 全过 / 1 有失败 / 2 报告不存在或无法解析 |

退出码：`0` 成功；`1` 有步骤失败；`2` 用法/解析/配置错误。

选项解析：未知选项直接报错（退出码 2）并给出最接近的候选（如 `--persit-params` → 提示 `--persist-params`）；开关选项不接受 `--key=value`；值选项支持 `--key=value` 与 `--key value`；任意子命令加 `--help` 打印用法并退出 0。

## 公共参数回写

- 默认：`=> param.xxx` 只写本次运行的内存，跑完不落盘。
- `--persist-params`：只回写被赋值过的键，文件其余键与顺序不变；成功时输出 `公共参数已回写：<path>（key1、key2）`，`--json` 下对应 `paramsPersisted: { path, keys }`。
- 没有赋值、或赋值表达式报错/求值为 undefined 时输出 `公共参数未回写：…`，此时先看报告里该后置操作的错误，不要先怀疑开关。
- 实现：`lib/runner.mjs` 用 `assigned` 记录赋值目标，`persistParams` 负责合并写回。

## 接口集合

- 配置：项目根目录 `.zapi/config.json`，形如 `{"apiPath": "docs/apiCollects", "autoTestPath": "tests/api"}`；两个键都相对该文件所在目录解析，可只写其中一个。`apiPath` 是接口文档目录，`autoTestPath` 是测试流程默认目录。
- 查找：从 cwd 向上逐级找；找不到再退到测试文件所在目录向上找。没有配置时，不引用接口文档的流程照常运行。
- 文档：一份 Markdown 一个接口，二级标题固定 11 段（`url`、`请求头参数`、`path 参数`、`query 参数`、`param 参数`、`请求体参数`、`响应体结构`、`响应体示例`、`断言`、`前置操作`、`后置操作`）。
- 文件名：`[接口描述]-[接口路径(/→-)]-[接口请求方式].md`，例如 `添加用户-api-student-add-post.md`；`new-doc "添加用户" --url /api/student/add --method POST` 会按规范推导文件名并预填 `url` 段。
- `param 参数` 的编码由 `请求头参数` 的 `Content-Type` 决定：`application/x-www-form-urlencoded`（未声明时的默认）或 `multipart/form-data`；其他类型报错。
- 上传文件：`param 参数` 里参数类型写 `file`（别名 `文件`/`upload`/`binary`），参数示例写文件路径，相对声明该行的 Markdown 文件解析；未声明 `Content-Type` 但含 `file` 参数时自动按 multipart 发送，multipart 时脚本会删掉手写的 `Content-Type` 交给 fetch 生成 boundary。
- `--check` 会校验 `file` 参数指向的文件存在（缺失退出码 2），并输出「上传文件：N 个」；编码冲突属运行期约束，`--check` 不拦。
- 引用：流程步骤写 `> 添加用户-api-student-add-post.md`；`./`、`../` 相对流程文件，其余相对 `apiPath`，绝对路径原样。
- 叠加：接口规格取自文档；断言与前后置操作按「文档在前、流程在后」拼接，报告里带来源徽标。
- 覆盖：引用文档的步骤可写 `请求头参数`、`path 参数`、`query 参数`、`param 参数`、`请求体参数`，按参数名整行替换文档同名行；文档独有行保留，流程新增参数追加，写 `无` 表示不覆盖。覆盖行的 `{变量}` 与 `file` 路径按流程文件解析，`--check` 一并校验并输出「覆盖参数：N 项」。
- 实现：`lib/config.mjs` 负责配置与路径，`lib/parser/doc.mjs` 的 `parseApiDoc` 负责文档解析，`lib/runner/doc.mjs` 的 `mergeStepWithDoc` 负责叠加。

### 配置读写（set）

```bash
node scripts/zapi.mjs set                              # 列出 apiPath / autoTestPath 与解析后的目录
node scripts/zapi.mjs set autoTestPath                 # 查单项
node scripts/zapi.mjs set apiPath "docs/apiCollects"   # 写入，保留其他键
node scripts/zapi.mjs set autoTestPath "tests/api"
node scripts/zapi.mjs set --json                       # { configPath, values, resolved }
```

- 没有配置文件时在当前目录新建 `.zapi/config.json`；写入用 `JSON.stringify(parsed, null, 2)` + 换行。
- 值不能为空；未知配置项退出码 2，并列出 `CONFIG_KEYS`。
- 目标目录不存在只提示 `mkdir -p`，不自动创建。
- 设置 `autoTestPath` 后，`new` 可省略 `path`：第一个参数像描述行（`1.` 开头、`前置:` 开头、含空格）时整串当描述，像路径（`.md`、含 `/`、`./`、绝对路径）时仍按路径处理，裸文件名落到默认目录。

## 条件步骤与条件分支

- 条件步骤不发请求，只对前面步骤的结果求值：三级标题 + 四级标题 `条件`（必填），正文是有序列表，每行 `表达式` 或 `assert 表达式, 消息`；全部为真 → 条件成立，任一为假 → 条件不成立，步骤本身仍算通过。
- 作用域：`response`（上一步响应）、`request`（条件步骤里为 `null`）、`param`、`steps`；`steps[N]` 是同一章节第 N 步的 `{ request, response, status, assertions }`。
- 条件里禁止 `=> param.xxx` 赋值；求值报错 → 条件步骤失败，后续引用它的步骤跳过。
- `所属条件分支`（可选，必须是第一个四级标题）：每行 `N:true` / `N:false`（也接受 `是/否/真/假`），多行 AND；只能引用同一章节内序号更小的条件步骤；写 `无` 表示不限制。
- 执行：`runSteps` 维护 `conditions`（序号 → 布尔）与 `lastResponse`；分支不满足的步骤 `status = "skipped"`，不发请求、不执行断言，`skippedReason` 记录原因；条件步骤通过后才写入 `conditions`。
- 解析：`parseStep` 按是否含 `条件` 段判定 `kind = "condition" | "interface"`；条件步骤禁止 `docRef` 与接口段，接口步骤禁止 `条件`；`validateBranches` 校验引用序号小于当前步、目标存在且是条件步骤。
- 报告：跳过步骤 `step--skipped`，条件步骤显示「条件步骤」与「条件成立/不成立」，带分支的步骤显示「分支 2:true」；汇总单列「跳过 N」。
- 示例：`examples/conditional-flow.md`（1 个前置登录步骤 + 7 个流程步骤 = 共 8 步；其中 2 个条件步骤、2 步跳过）。

## 回归

改完脚本或文档后，先用本地 mock 跑示例，确认 5/5 通过再跑真实流程：

```bash
node examples/mock-server.mjs &
node scripts/zapi.mjs run examples/user-flow.md --persist-params
node scripts/zapi.mjs run examples/api-flow.md
node scripts/zapi.mjs run examples/conditional-flow.md
node scripts/zapi.mjs report examples/user-flow.md
node scripts/zapi.mjs results examples/user-flow.md --prune
node --test scripts/test/*.test.mjs
```

`--persist-params` 会把 `token`、`lastOrderId` 写进 `examples/params.json`，验证完记得恢复原样。`api-flow.md` 覆盖接口文档引用、叠加、参数覆盖与 multipart 上传（5/5 通过）；`conditional-flow.md` 覆盖条件步骤、true/false 分支与跳过（6 通过 / 0 失败 / 2 跳过）。回归用例覆盖文档解析、配置查找与写入、`set` 子命令、`autoTestPath` 下 `new` 省略 path、参数覆盖、`--check` 报错、报告内嵌数据、`report`、`results --prune`、`.size` 告警、条件步骤解析/分支校验/执行跳过、旧报告兼容，以及 19 位大整数在响应体/请求体/模板回传/内嵌数据/`report` 输出中的保精度。

## 模块

| 文件 | 职责 |
| - | - |
| `zapi.mjs` | CLI 入口：`USAGE`、参数校验、子命令分发与统一错误收尾 |
| `commands/args.mjs` | 参数解析与未知选项的候选提示（`parseArgs`、`suggestFlag`） |
| `commands/format.mjs` | 输出格式化：路径、时间、大小、显示宽度、表格 |
| `commands/scaffold.mjs` | `new` / `new-doc` 子命令 |
| `commands/set.mjs` | `set` 子命令（配置读写） |
| `commands/run.mjs` | `run` 子命令：执行、`--check`、写报告与 `--json` 输出 |
| `commands/results.mjs` | `results` 子命令：列历史报告、`--prune` |
| `commands/report.mjs` | `report` 子命令：读回内嵌数据并格式化 |
| `lib/parser.mjs` | 解析入口（barrel）：`parser/` 下的模块统一从这里导出 |
| `lib/parser/flow.mjs` | 流程与步骤解析：章节、编号、条件步骤（`parseConditions`）与条件分支（`parseBranch`/`validateBranches`） |
| `lib/parser/blocks.mjs` | 内容块解析：url、断言、前后置操作、围栏代码块、DSL 语句（`parseStatement`），`flow` 与 `doc` 共用 |
| `lib/parser/doc.mjs` | 接口文档解析：`parseApiDoc`、参数表格、参数类型归一 |
| `lib/parser/text.mjs` | 文本工具：去注释、标题树、表格切分、顶层符号扫描 |
| `lib/parser/sections.mjs` | 章节名与别名常量（`SECTION_NAMES`、`TYPE_ALIASES` 等） |
| `lib/parser/errors.mjs` | `TestFileError`（测试文件格式错误，带文件与行号） |
| `lib/fs-utils.mjs` | 文件系统小工具：`isFile`（`config` 与 `inspect` 共用） |
| `lib/meta.mjs` | 旧版报告 meta 摘要：`escapeRegExp`、`readMeta`（`results` 与 `inspect` 共用） |
| `lib/dsl.mjs` | 表达式求值（作用域含 `response`/`request`/`param`/`steps`）、`{变量}` 替换、`param` 读写 |
| `lib/json.mjs` | 保精度 JSON：`parseJson`/`stringifyJson` 与 `JSON.stringify` 语义一致，超出安全整数范围的整数用 `RawNumber` 原样保留 |
| `lib/runner.mjs` | 执行入口：跑流程与步骤、条件分支判定（`evaluateBranch`）与跳过、统计断言、回写公共参数；`runner/` 的模块统一从这里导出 |
| `lib/runner/http.mjs` | 组请求与发送：URL 与 query 拼接、表单/multipart 编码、上传路径解析、响应头解析 |
| `lib/runner/assert.mjs` | 断言与前后置操作求值 |
| `lib/runner/doc.mjs` | 接口文档引用：加载、叠加（`mergeStepWithDoc`）、覆盖信息（`buildOverridesInfo`） |
| `lib/runner/lint.mjs` | `--check`：`LINT_RULES`、`lintStepRefs`、上传与参数校验 |
| `lib/runner/context.mjs` | 前置条件栈与循环引用守卫文案 |
| `lib/runner/errors.mjs` | `StepError`（步骤级错误，带步骤上下文） |
| `lib/report.mjs` | 渲染 HTML（含条件步骤/分支/跳过）、写入 `response/`、时间戳与重名后缀、生成内嵌结构化数据（大整数原样输出） |
| `lib/inspect.mjs` | `report` 子命令：定位报告、用保精度解析读回内嵌数据、格式化输出；旧报告退回 meta 摘要 |
| `lib/scaffold.mjs` | `new` / `new-doc` 子命令：从模板生成流程与接口文档；`new` 支持 `defaultDir`（autoTestPath）与 `--name` |
| `lib/config.mjs` | 项目配置：查找 `.zapi/config.json`、读取 `apiPath`/`autoTestPath`、`setConfigValue` 写入、校验 `apiPath`、解析文档引用路径 |
| `lib/results.mjs` | `results` 子命令：扫描并读取历史报告、`--prune` 清理旧报告 |

## HTML 模板占位符

`templates/response.html` 必须包含以下占位符，缺一个都会报错；`{{SIDEBAR}}` 是可选占位符，旧自定义模板不写也能正常渲染：

| 占位符 | 内容 |
| - | - |
| `{{FLOW_TITLE}}` | 流程标题（一级标题） |
| `{{SOURCE_FILE}}` | Markdown 文件绝对路径 |
| `{{GENERATED_AT}}` | 生成时间 `yyyy-MM-dd HH:mm:ss`（仅展示用） |
| `{{STATUS}}` | `passed` / `failed`，用于 CSS 类与 meta |
| `{{STATUS_LABEL}}` | `全部通过` / `存在失败` |
| `{{SUMMARY_TEXT}}` | 例如 `5/5 通过` |
| `{{SUMMARY}}` | 统计卡片 HTML |
| `{{SIDEBAR}}` | 可选：左侧步骤侧边栏 HTML（分组、状态、搜索框、`#step-N` 链接）；不写则不渲染侧边栏 |
| `{{STEPS}}` | 每个接口步骤的详情 HTML（`<details class="step">`，由侧边栏选中展示） |
| `{{DATA}}` | 内嵌结构化数据（`<script type="application/json" id="zapi-data">`），供 `report` 读取 |
| `{{VERSION}}` | 脚本版本 |

报告文件名的时间戳固定为 `yyyyMMddHHmmss`，与展示时间格式无关。

## Markdown 模板

模板不是字符串占位符替换，而是先按解析器读出 AST，再按行区间替换：

| 模板 | 用途 | 生成时替换 |
| - | - | - |
| `templates/test-flow.md` | `new` 生成测试流程 | 一级标题 → 文件名；`## 前置条件` 正文 → 前置引用；`## 测试流程` 正文 → 步骤 |
| `templates/api-doc.md` | `new-doc` 生成接口文档 | 一级标题 → 接口描述（省略时用文件名）；`--url` 时预填 `url` 段；11 个二级标题原样保留 |

`api-doc.md` 的 11 个二级标题是解析契约，改模板时不要增删或调序；`new-doc` 生成后会立即用 `parseApiDoc` 自校验。

## 报告里的侧边栏与步骤详情

- `lib/report.mjs` 的 `renderSidebar` 输出 `<aside class="sidebar" data-sidebar>`：按 `section` 分组列出全部步骤，每项是 `<a class="nav-item" href="#step-N" data-step-link data-step-index="N-1">`，带状态圆点、方法、耗时；跳过/条件步骤另有标记；顶部有通过/失败/跳过统计与 `data-step-filter` 搜索框。`renderNavItem` 负责单个条目。
- `renderStep` 仍输出 `<details class="step step--passed|failed|skipped" id="step-N">`，标题行是 `<summary class="step-header">`；失败步骤带 `open`，跳过步骤只显示原因、不渲染请求/响应。
- `templates/response.html` 的内联脚本把报告变成主从布局：只显示 `[data-step-link]` 选中的步骤，切换时写 `#step-N` 并更新 `aria-current`；默认选中第一个 `.step--failed`，没有失败则选第一步；支持搜索过滤、方向键移动、窄屏抽屉与打印展开。
- `{{SIDEBAR}}` 是可选占位符：模板不写它时侧边栏不渲染，仍按旧方式显示全部步骤；`{{STEPS}}` 占位符契约不变。改步骤结构时 `renderStep` 与模板两处同步，`<details>` 与 `<summary>` 必须成对；改侧边栏时 `renderSidebar`/`renderNavItem` 与模板里的 `.sidebar`/`.nav-item` 样式同步。

## 报告内嵌数据与 report

- 每份报告末尾内嵌 `<script type="application/json" id="zapi-data">`，内容是 `buildReportData` 生成、`serializeStep` 逐步骤映射后的 JSON：流程、文件、生成时间、状态、汇总（含断言数与跳过数）与每个步骤的请求/响应/断言/前后置操作结果；条件相关字段为 `kind`（`interface`/`condition`）、`branch`（`[{number,expected}]`）、`conditions`（`[{number,expr,message,source,passed,valueText,error}]`）、`conditionResult`（`true`/`false`/`null`）、`skippedReason`。
- 序列化时把 `<` 转成 `\u003c`，并转义 U+2028/U+2029，避免响应体里的 `</script>` 提前闭合标签。
- 响应体、请求体与内嵌数据统一走 `lib/json.mjs` 的 `stringifyJson`，19 位 Long 等超出 `Number.MAX_SAFE_INTEGER` 的整数原样输出；`report` 用 `parseJson` 读回，不会二次舍入。
- `report` 子命令用 `lib/inspect.mjs` 读取该数据；旧版本报告没有它时退回读 meta 标签，只给状态与汇总，并提示重新 `run`。
- 改步骤字段时只改 `lib/report.mjs` 的 `serializeStep`：报告内嵌数据（`full=true`）与 `run --json`（`full=false`）共用它，再同步 `lib/inspect.mjs` 的 `formatReportText`；`{{DATA}}` 占位符契约不变。

## 静态告警

`--check` 会扫描断言表达式与 `{N.response...}` 模板引用，命中时输出「提示：…（文件:行）」，不阻断运行（退出码仍为 0）：

- `.size`：JSON 响应里没有该属性，断言可能恒真；数组请用 `.length`。
- `{N.response...}`：N 越界、N 不小于当前步骤（前向引用），或 N 是条件步骤（没有响应）——这些只会在运行时才炸，静态阶段先提示。只检查会被 `resolveTemplate` 展开的 url 与五个参数段的示例值；断言/条件/操作按 JS 直接求值，不做模板替换，因此不参与该检查。

告警按「文件:行:表达式」去重，`--json` 下在 `warnings` 数组里。新增断言规则时在 `lib/runner/lint.mjs` 的 `LINT_RULES` 里加 `{ pattern, message }`；引用检查在 `lintStepRefs`。

## 扩展

- 新增参数类型：在 `lib/parser/sections.mjs` 的 `TYPE_ALIASES` 与 `lib/runner/http.mjs` 的 `coerce` 里同步添加。
- 新增 DSL 能力：在 `lib/dsl.mjs` 的 `evaluate` 作用域里注入对象（当前为 `response`/`request`/`param`/`steps`）；解析侧在 `lib/parser/flow.mjs` 的 `parseStatement` 校验语法，条件步骤走 `parseConditionStatement`。
- 改条件步骤：`lib/parser/flow.mjs` 的 `parseBranch`/`parseConditions`/`validateBranches`、`lib/runner.mjs` 的 `evaluateBranch`/`runConditionStep`/`makeSkippedResult`、`lib/report.mjs` 的 `renderConditions` 与 `buildReportData` 同步改。
- 换 HTML 样式：只改 `templates/response.html`，不要改 `lib/report.mjs` 的占位符契约。
