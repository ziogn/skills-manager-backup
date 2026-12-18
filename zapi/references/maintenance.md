# 维护本 skill

改动脚本、模板或文档时，先确认「同一事实只写一处」：能指向单一来源的，就不复抄第二份。

## 改动前

- 先 read 目标文件再改；是否报 `file has not been read` 取决于所用编辑工具。
- 从本文的同步点表找对应行，一次性改完整条链路，别只改一半。

## 同步点

| 改什么 | 唯一来源 / 必须一起改的 | 契约与注意 |
| --- | --- | --- |
| 命令签名、选项 | `scripts/zapi.mjs` 的 `USAGE` + `scripts/commands/args.mjs` 的 `COMMAND_FLAGS`（每个子命令认识哪些选项） | `SKILL.md`、`references/cli.md`、`scripts/README.md` 只写指针，不复抄命令行；`test/cli-docs.test.mjs` 会比对 `--help` 的子命令集合与 `references/cli.md` 的章节、`COMMAND_FLAGS` 与子命令、每个子命令用法行里的选项与 `COMMAND_FLAGS` 逐一一致 |
| 配置项（`apiPath`/`autoTestPath`） | `scripts/lib/config.mjs` 的 `CONFIG_KEYS`、`CONFIG_KEY_HINTS` + `scripts/commands/set.mjs` 的 `cmdSet` | 补回归用例 |
| 接口文档命名规范 | `scripts/lib/scaffold.mjs` 的 `apiDocFileName` + `scripts/commands/scaffold.mjs` 的 `--url`/`--method` | 补回归用例 |
| 报告样式（`.sidebar`、`.nav-item`、`.step`、`.step-header` 与末尾脚本） | `templates/response.html` | 只改模板，不碰渲染逻辑 |
| 报告步骤结构 | `templates/response.html` + `scripts/lib/report.mjs` 的 `renderStep` | `<details>`/`<summary>` 必须成对；`{{STEPS}}` 占位符契约不变 |
| 报告侧边栏 | `renderSidebar`/`renderNavItem` | `{{SIDEBAR}}` 是可选占位符，旧自定义模板不写也能渲染 |
| 报告数据字段 | `scripts/lib/report.mjs` 的 `serializeStep`（唯一步骤字段映射，报告内嵌数据与 `run --json` 共用） + `scripts/lib/inspect.mjs` 的 `formatReportText` | `{{DATA}}` 契约不变；旧报告没有它时 `report` 退回读 meta 标签并提示重新 run；HTML 与内嵌 JSON 必须同源 |
| 条件步骤 | `scripts/lib/parser/flow.mjs` 的 `parseBranch`/`parseConditions`/`validateBranches`、`scripts/lib/runner.mjs` 的 `evaluateBranch`/`runConditionStep`、`scripts/lib/report.mjs` 的 `renderConditions` 与 `serializeStep` 的 `kind`/`branch`/`conditionResult`/`skippedReason` | `examples/conditional-flow.md` 与回归用例覆盖 true/false/跳过 |
| 静态告警 | `scripts/lib/runner/lint.mjs` 的 `LINT_RULES`（断言写法）与 `lintStepRefs`（`{N.response...}` 引用） | 同步 `references/troubleshooting.md` 的对应行，两边的报错原文要逐字一致 |
| 脚本文件新增或移动 | `scripts/` 的真实目录 | 同步 `SKILL.md` 的目录结构与 `scripts/README.md` 的模块表；`lib/parser.mjs`、`lib/runner.mjs` 是 barrel，深路径只写在维护文档里 |
| 报错文案或退出码 | 抛出处的 `throw new ...Error(...)` + `references/troubleshooting.md` | 文案改动要同时改 `references/cli.md` 中引用该文案的例子，并补回归用例断言原文；CLI 用法文案收敛成常量（如 `commands/scaffold.mjs` 的 `NEW_NEEDS_TARGET`），库层只抛短句 + `code`，不复述 CLI 用法 |

## 自检

1. `node scripts/zapi.mjs run examples/user-flow.md`：应「步骤 5 通过 / 0 失败」，报告左侧列出 5 个步骤。
2. `node --test scripts/test/*.test.mjs`：全绿（含文档一致性、CLI 与文档同步、覆盖信息同源用例）。
3. `references/checklist.md` 全清单：冒烟 / 条件步骤 / 回归与配置 / 报错与边界。
