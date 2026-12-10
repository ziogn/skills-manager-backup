# zapi 验证清单

改完脚本、模板或示例后按顺序跑一遍。命令都在 `zapi/` 目录下执行；先起 mock：`node examples/mock-server.mjs`（仅 examples 使用，不连真实系统）。

## 冒烟

- [ ] `node scripts/zapi.mjs run examples/user-flow.md` 退出码 0。
- [ ] `node scripts/zapi.mjs run examples/api-flow.md --check` 退出码 0，输出含「接口文档：4 个引用」「覆盖参数：2 项」。
- [ ] `node scripts/zapi.mjs run examples/api-flow.md` 退出码 0（4 个测试流程步骤全过，含前置流程共 5/5），报告里步骤标题带「文档：<接口描述>」，被覆盖的步骤带「覆盖 N 项」，断言/操作带「文档」「流程」来源徽标。
- [ ] `examples/response/` 下生成 `user-flow-{yyyyMMddHHmmss}.html`。
- [ ] 报告包含流程标题、请求参数、响应头、响应体。
- [ ] 报告左侧侧边栏按「前置流程 / 前置条件 / 测试流程」分组列出全部步骤；点击任一步，右侧只显示该步骤详情，地址栏变为 `#step-N`，当前项高亮。
- [ ] 报告默认选中第一个失败步骤（全部通过时选第 1 步）；侧边栏搜索框能按名称过滤并隐藏空分组；窄屏下侧边栏收成抽屉；打印时隐藏侧边栏并显示全部步骤。
- [ ] `results examples/user-flow.md` 能列出该报告；`results examples/user-flow.md --prune` 只保留最新一份。
- [ ] `report examples/user-flow.md` 输出 5 个步骤与「断言：14/14 通过」，退出码 0。

## 条件步骤

- [ ] `node scripts/zapi.mjs run examples/conditional-flow.md` 退出码 0，输出「6 通过 / 0 失败 / 2 跳过 / 共 8」，第 3、7 步显示跳过原因。
- [ ] `node scripts/zapi.mjs run examples/conditional-flow.md --check` 输出「条件步骤：2 个（条件分支引用 7 处）」。

## 回归与配置

- [ ] `node --test scripts/test/regression.test.mjs` 全部通过。
- [ ] `node scripts/zapi.mjs set autoTestPath "tests/api"` 写入配置；`set` 能列出 `apiPath`、`autoTestPath` 两项。
- [ ] `new-doc "添加用户" --url /api/student/add --method POST` 在 `apiPath` 下生成 `添加用户-api-student-add-post.md`，`url` 段为 `POST {baseUrl}/api/student/add`。
- [ ] 设置 `autoTestPath` 后 `new "1. 登录 POST /api/auth/login"` 在 `tests/api/` 下生成 `登录.md`；未设置时同样命令退出码 2 并提示先 `set autoTestPath`。
- [ ] `run examples/user-flow.md --persist-params` 输出「公共参数已回写」并列出 `token`、`lastOrderId`；验证完把 `examples/params.json` 恢复原样。

## 报错与边界

- [ ] 缺章节、缺接口、未定义变量、序号错误都能给出带行号的明确报错。
- [ ] GET 带请求体的流程：`--check` 退出码 0，真实 run 退出码 1 并给出上述报错文案。
- [ ] 未知选项（如 `--persit-params`）退出码 2 并给出候选；`run --help` 退出码 0。
- [ ] `{N.response...}` 引用越界/前向引用/指向条件步骤时，`--check` 给出「提示：引用了 …」且退出码仍为 0。
