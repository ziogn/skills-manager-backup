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
```

预期输出：

```
流程：user-flow
文件：.../examples/user-flow.md
步骤：5 通过 / 0 失败 / 共 5
耗时：25 ms
  ✓ [前置流程 login-flow.md] 1. 登录获取令牌
  ✓ [前置条件] 1. 服务健康检查
  ✓ [测试流程] 1. 查询用户详情
  ✓ [测试流程] 2. 查询订单列表
  ✓ [测试流程] 3. 创建订单
报告：.../examples/response/user-flow-20261109033212.html
```

## 命令

```bash
node scripts/auto-api-test.mjs new <path> [流程描述] [--force]
node scripts/auto-api-test.mjs run <path> [--timeout <ms>] [--json] [--persist-params]
node scripts/auto-api-test.mjs run <path> --check
node scripts/auto-api-test.mjs results <path> [--json]
```

| 子命令 | 参数 | 行为 |
| - | - | - |
| `new` | `path`、可选流程描述、`--force` | 用 `templates/test-flow.md` 生成新流程；创建同级 `params.json` 与 `response/` |
| `run` | `path`、`--timeout`、`--check`、`--json`、`--persist-params` | 解析并执行；报告写入同级 `response/`；`--persist-params` 回写 `=> param.xxx` 赋值 |
| `results` | `path`、`--json` | 列出该文件的历史报告 |

退出码：`0` 成功；`1` 有步骤失败；`2` 用法/解析/配置错误。

## 公共参数回写

- 默认：`=> param.xxx` 只写本次运行的内存，跑完不落盘。
- `--persist-params`：只回写被赋值过的键，文件其余键与顺序不变；成功时输出 `公共参数已回写：<path>（key1、key2）`，`--json` 下对应 `paramsPersisted: { path, keys }`。
- 没有赋值、或赋值表达式报错/求值为 undefined 时输出 `公共参数未回写：…`，此时先看报告里该后置操作的错误，不要先怀疑开关。
- 实现：`lib/runner.mjs` 用 `assigned` 记录赋值目标，`persistParams` 负责合并写回。

## 回归

改完脚本或文档后，先用本地 mock 跑示例，确认 5/5 通过再跑真实流程：

```bash
node examples/mock-server.mjs &
node scripts/auto-api-test.mjs run examples/user-flow.md --persist-params
```

`--persist-params` 会把 `token`、`lastOrderId` 写进 `examples/params.json`，验证完记得恢复原样。

## 模块

| 文件 | 职责 |
| - | - |
| `auto-api-test.mjs` | CLI 入口，参数解析与输出 |
| `lib/parser.mjs` | 章节、编号、表格、DSL 语句的解析与校验 |
| `lib/dsl.mjs` | 表达式求值、`{变量}` 替换、`param` 读写 |
| `lib/runner.mjs` | 合并公共参数、执行前置条件与测试步骤、发请求 |
| `lib/report.mjs` | 渲染 HTML、写入 `response/`、时间戳与重名后缀 |
| `lib/scaffold.mjs` | `new` 子命令：从模板生成流程文件 |
| `lib/results.mjs` | `results` 子命令：扫描并读取历史报告 |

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
| `{{VERSION}}` | 脚本版本 |

报告文件名的时间戳固定为 `yyyyMMddHHmmss`，与展示时间格式无关。

## 报告里的步骤折叠

- `lib/report.mjs` 的 `renderStep` 输出 `<details class="step step--passed|failed" id="step-N">`，标题行是 `<summary class="step-header">`；失败步骤带 `open` 默认展开，通过步骤默认收起。
- `templates/response.html` 提供「全部展开 / 全部收起」按钮、折叠箭头样式与打印前自动展开；改步骤结构时两处要同步，`<details>` 与 `<summary>` 必须成对，`{{STEPS}}` 占位符契约不变。

## 扩展

- 新增参数类型：在 `lib/parser.mjs` 的 `TYPE_ALIASES` 与 `lib/runner.mjs` 的 `coerce` 里同步添加。
- 新增 DSL 能力：在 `lib/dsl.mjs` 的 `evaluate` 作用域里注入对象；解析侧在 `lib/parser.mjs` 的 `parseStatement` 校验语法。
- 换 HTML 样式：只改 `templates/response.html`，不要改 `lib/report.mjs` 的占位符契约。
