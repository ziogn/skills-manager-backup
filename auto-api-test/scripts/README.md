# auto-api-test scripts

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
node scripts/auto-api-test.mjs run examples/user-flow.md

# 查看历史结果
node scripts/auto-api-test.mjs results examples/user-flow.md

# 直接读最新报告的断言明细（不必打开 HTML）
node scripts/auto-api-test.mjs report examples/user-flow.md

# 只保留最新一份报告
node scripts/auto-api-test.mjs results examples/user-flow.md --prune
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

## 命令

```bash
node scripts/auto-api-test.mjs new [path] [流程描述] [--force] [--name <名称>]
node scripts/auto-api-test.mjs new-doc <path> [接口描述] [--force]
node scripts/auto-api-test.mjs set [变量名] [变量值] [--json]
node scripts/auto-api-test.mjs run <path> [--timeout <ms>] [--json] [--persist-params]
node scripts/auto-api-test.mjs run <path> --check
node scripts/auto-api-test.mjs results <path> [--json]
node scripts/auto-api-test.mjs results <path> --prune [--keep <n>]
node scripts/auto-api-test.mjs report <path> [--file <报告>] [--assertions] [--body] [--full] [--json]
```

| 子命令 | 参数 | 行为 |
| - | - | - |
| `new` | 可选 `path`、可选流程描述、`--force`、`--name` | 用 `templates/test-flow.md` 生成新流程；创建同级 `params.json` 与 `response/`；配置了 `autoTestPath` 时可省略 `path`，文件落到默认目录，文件名取第一个接口步骤名或 `--name` |
| `new-doc` | `path`、可选接口描述、`--force` | 用 `templates/api-doc.md` 生成单接口文档；只写文件名时落到 `apiPath` 目录 |
| `set` | 可选变量名、可选变量值、`--json` | 读写 `.auto-api-test/config.json` 的 `apiPath`/`autoTestPath`；不带参数列出当前配置，只给变量名查单项，给变量名+值写入（保留其他键） |
| `run` | `path`、`--timeout`、`--check`、`--json`、`--persist-params` | 解析并执行；报告写入同级 `response/`；`--persist-params` 回写 `=> param.xxx` 赋值；文本输出带每步断言数与失败断言明细，`--json` 的 `steps[].assertions`/`failedOps`/`responseCode` 给结构化明细 |
| `results` | `path`、`--json`、`--prune`、`--keep` | 列出该文件的历史报告；`--prune` 删除旧报告，默认保留最新 1 份，`--keep 0` 清空 |
| `report` | `path`、`--file`、`--assertions`、`--body`、`--full`、`--json` | 读取报告内嵌数据，打印步骤、断言通过数与失败明细；`path` 可为 Markdown（取最新报告）或 `.html`；退出码 0 全过 / 1 有失败 / 2 报告不存在或无法解析 |

退出码：`0` 成功；`1` 有步骤失败；`2` 用法/解析/配置错误。

## 公共参数回写

- 默认：`=> param.xxx` 只写本次运行的内存，跑完不落盘。
- `--persist-params`：只回写被赋值过的键，文件其余键与顺序不变；成功时输出 `公共参数已回写：<path>（key1、key2）`，`--json` 下对应 `paramsPersisted: { path, keys }`。
- 没有赋值、或赋值表达式报错/求值为 undefined 时输出 `公共参数未回写：…`，此时先看报告里该后置操作的错误，不要先怀疑开关。
- 实现：`lib/runner.mjs` 用 `assigned` 记录赋值目标，`persistParams` 负责合并写回。

## 接口集合

- 配置：项目根目录 `.auto-api-test/config.json`，形如 `{"apiPath": "docs/apiCollects", "autoTestPath": "tests/api"}`；两个键都相对该文件所在目录解析，可只写其中一个。`apiPath` 是接口文档目录，`autoTestPath` 是测试流程默认目录。
- 查找：从 cwd 向上逐级找；找不到再退到测试文件所在目录向上找。没有配置时，不引用接口文档的流程照常运行。
- 文档：一份 Markdown 一个接口，二级标题固定 11 段（`url`、`请求头参数`、`path 参数`、`query 参数`、`param 参数`、`请求体参数`、`响应体结构`、`响应体示例`、`断言`、`前置操作`、`后置操作`）。
- `param 参数` 的编码由 `请求头参数` 的 `Content-Type` 决定：`application/x-www-form-urlencoded`（未声明时的默认）或 `multipart/form-data`；其他类型报错。
- 上传文件：`param 参数` 里参数类型写 `file`（别名 `文件`/`upload`/`binary`），参数示例写文件路径，相对声明该行的 Markdown 文件解析；未声明 `Content-Type` 但含 `file` 参数时自动按 multipart 发送，multipart 时脚本会删掉手写的 `Content-Type` 交给 fetch 生成 boundary。
- `--check` 会校验 `file` 参数指向的文件存在（缺失退出码 2），并输出「上传文件：N 个」；编码冲突属运行期约束，`--check` 不拦。
- 引用：流程步骤写 `> user-detail.md`；`./`、`../` 相对流程文件，其余相对 `apiPath`，绝对路径原样。
- 叠加：接口规格取自文档；断言与前后置操作按「文档在前、流程在后」拼接，报告里带来源徽标。
- 覆盖：引用文档的步骤可写 `请求头参数`、`path 参数`、`query 参数`、`param 参数`、`请求体参数`，按参数名整行替换文档同名行；文档独有行保留，流程新增参数追加，写 `无` 表示不覆盖。覆盖行的 `{变量}` 与 `file` 路径按流程文件解析，`--check` 一并校验并输出「覆盖参数：N 项」。
- 实现：`lib/config.mjs` 负责配置与路径，`lib/parser.mjs` 的 `parseApiDoc` 负责文档解析，`lib/runner.mjs` 的 `mergeStepWithDoc` 负责叠加。

### 配置读写（set）

```bash
node scripts/auto-api-test.mjs set                              # 列出 apiPath / autoTestPath 与解析后的目录
node scripts/auto-api-test.mjs set autoTestPath                 # 查单项
node scripts/auto-api-test.mjs set apiPath "docs/apiCollects"   # 写入，保留其他键
node scripts/auto-api-test.mjs set autoTestPath "tests/api"
node scripts/auto-api-test.mjs set --json                       # { configPath, values, resolved }
```

- 没有配置文件时在当前目录新建 `.auto-api-test/config.json`；写入用 `JSON.stringify(parsed, null, 2)` + 换行。
- 值不能为空；未知配置项退出码 2，并列出 `CONFIG_KEYS`。
- 目标目录不存在只提示 `mkdir -p`，不自动创建。
- 设置 `autoTestPath` 后，`new` 可省略 `path`：第一个参数像描述行（`1.` 开头、`前置:` 开头、含空格）时整串当描述，像路径（`.md`、含 `/`、`./`、绝对路径）时仍按路径处理，裸文件名落到默认目录。

## 回归

改完脚本或文档后，先用本地 mock 跑示例，确认 5/5 通过再跑真实流程：

```bash
node examples/mock-server.mjs &
node scripts/auto-api-test.mjs run examples/user-flow.md --persist-params
node scripts/auto-api-test.mjs run examples/api-flow.md
node scripts/auto-api-test.mjs report examples/user-flow.md
node scripts/auto-api-test.mjs results examples/user-flow.md --prune
node --test scripts/test/regression.test.mjs
```

`--persist-params` 会把 `token`、`lastOrderId` 写进 `examples/params.json`，验证完记得恢复原样。`api-flow.md` 覆盖接口文档引用、叠加、参数覆盖与 multipart 上传（5/5 通过），回归用例覆盖文档解析、配置查找与写入、`set` 子命令、`autoTestPath` 下 `new` 省略 path、参数覆盖、`--check` 报错、报告内嵌数据、`report`、`results --prune`、`.size` 告警与旧报告兼容。

## 模块

| 文件 | 职责 |
| - | - |
| `auto-api-test.mjs` | CLI 入口，参数解析与输出 |
| `lib/parser.mjs` | 章节、编号、表格、DSL 语句的解析与校验 |
| `lib/dsl.mjs` | 表达式求值、`{变量}` 替换、`param` 读写 |
| `lib/runner.mjs` | 合并公共参数、执行前置条件与测试步骤、发请求、统计断言、`--check` 的断言写法告警 |
| `lib/report.mjs` | 渲染 HTML、写入 `response/`、时间戳与重名后缀、生成内嵌结构化数据 |
| `lib/inspect.mjs` | `report` 子命令：定位报告、解析内嵌数据、格式化输出；旧报告退回 meta 摘要 |
| `lib/scaffold.mjs` | `new` / `new-doc` 子命令：从模板生成流程与接口文档；`new` 支持 `defaultDir`（autoTestPath）与 `--name` |
| `lib/config.mjs` | 项目配置：查找 `.auto-api-test/config.json`、读取 `apiPath`/`autoTestPath`、`setConfigValue` 写入、校验 `apiPath`、解析文档引用路径 |
| `lib/results.mjs` | `results` 子命令：扫描并读取历史报告、`--prune` 清理旧报告 |

## HTML 模板占位符

`templates/response.html` 必须包含以下占位符，缺一个都会报错：

| 占位符 | 内容 |
| - | - |
| `{{FLOW_TITLE}}` | 流程标题（一级标题） |
| `{{SOURCE_FILE}}` | Markdown 文件绝对路径 |
| `{{GENERATED_AT}}` | 生成时间 `yyyy-MM-dd HH:mm:ss`（仅展示用） |
| `{{STATUS}}` | `passed` / `failed`，用于 CSS 类与 meta |
| `{{STATUS_LABEL}}` | `全部通过` / `存在失败` |
| `{{SUMMARY_TEXT}}` | 例如 `5/5 通过` |
| `{{SUMMARY}}` | 统计卡片 HTML |
| `{{STEPS}}` | 每个接口步骤的 HTML（`<details class="step">`，可折叠） |
| `{{DATA}}` | 内嵌结构化数据（`<script type="application/json" id="auto-api-test-data">`），供 `report` 读取 |
| `{{VERSION}}` | 脚本版本 |

报告文件名的时间戳固定为 `yyyyMMddHHmmss`，与展示时间格式无关。

## Markdown 模板

模板不是字符串占位符替换，而是先按解析器读出 AST，再按行区间替换：

| 模板 | 用途 | 生成时替换 |
| - | - | - |
| `templates/test-flow.md` | `new` 生成测试流程 | 一级标题 → 文件名；`## 前置条件` 正文 → 前置引用；`## 测试流程` 正文 → 步骤 |
| `templates/api-doc.md` | `new-doc` 生成接口文档 | 一级标题 → 接口描述（省略时用文件名）；11 个二级标题原样保留 |

`api-doc.md` 的 11 个二级标题是解析契约，改模板时不要增删或调序；`new-doc` 生成后会立即用 `parseApiDoc` 自校验。

## 报告里的步骤折叠

- `lib/report.mjs` 的 `renderStep` 输出 `<details class="step step--passed|failed" id="step-N">`，标题行是 `<summary class="step-header">`；失败步骤带 `open` 默认展开，通过步骤默认收起。
- `templates/response.html` 提供「全部展开 / 全部收起」按钮、折叠箭头样式与打印前自动展开；改步骤结构时两处要同步，`<details>` 与 `<summary>` 必须成对，`{{STEPS}}` 占位符契约不变。

## 报告内嵌数据与 report

- 每份报告末尾内嵌 `<script type="application/json" id="auto-api-test-data">`，内容是 `buildReportData` 生成的 JSON：流程、文件、生成时间、状态、汇总（含断言数）与每个步骤的请求/响应/断言/前后置操作结果。
- 序列化时把 `<` 转成 `\u003c`，并转义 U+2028/U+2029，避免响应体里的 `</script>` 提前闭合标签。
- `report` 子命令用 `lib/inspect.mjs` 读取该数据；旧版本报告没有它时退回读 meta 标签，只给状态与汇总，并提示重新 `run`。
- 改数据字段时同步 `lib/report.mjs` 的 `buildReportData` 与 `lib/inspect.mjs` 的 `formatReportText`；`{{DATA}}` 占位符契约不变。

## 断言写法告警

`--check` 会扫描断言表达式，命中 `LINT_RULES` 时输出「提示：…（文件:行）」，不阻断运行：

- `.size`：JSON 响应里没有该属性，断言可能恒真；数组请用 `.length`。

告警按「文件:行:表达式」去重，`--json` 下在 `warnings` 数组里。新增规则时在 `lib/runner.mjs` 的 `LINT_RULES` 里加 `{ pattern, message }`。

## 扩展

- 新增参数类型：在 `lib/parser.mjs` 的 `TYPE_ALIASES` 与 `lib/runner.mjs` 的 `coerce` 里同步添加。
- 新增 DSL 能力：在 `lib/dsl.mjs` 的 `evaluate` 作用域里注入对象；解析侧在 `lib/parser.mjs` 的 `parseStatement` 校验语法。
- 换 HTML 样式：只改 `templates/response.html`，不要改 `lib/report.mjs` 的占位符契约。
