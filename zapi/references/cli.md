# zapi 命令详解

SKILL.md 只保留命令速查；这里是每个子命令的完整行为、边界与退出码。改命令行为时同步本文件与 `SKILL.md` 的命令速查表。

```bash
node scripts/zapi.mjs new [path] [流程描述] [--force] [--name <名称>]
node scripts/zapi.mjs new-doc <path|接口描述> [接口描述] [--url <路径>] [--method <方法>] [--force]
node scripts/zapi.mjs set [变量名] [变量值] [--json]
node scripts/zapi.mjs run <path> [--timeout <ms>] [--json] [--persist-params]
node scripts/zapi.mjs run <path> --check
node scripts/zapi.mjs results <path> [--json]
node scripts/zapi.mjs results <path> --prune [--keep <n>]
node scripts/zapi.mjs report <path> [--file <报告>] [--assertions] [--body] [--full] [--json]
```

未知选项直接报错（退出码 2）并给出最接近的候选，例如 `--persit-params` → `未知选项：--persit-params（是想写 --persist-params 吗？）`；开关选项不接受 `--key=value`；值选项支持 `--key=value` 与 `--key value` 两种写法。任意子命令加 `--help` 打印用法并退出 0。

## new [path] [流程描述]

新增测试流程。`path` 不以 `.md` 结尾时自动补全；已存在时报错，`--force` 覆盖。

只适合「1. 名称 方法 路径」这种极简列表；用户给出完整接口规格（请求头、请求体、断言、后置操作）时必须按 `templates/test-flow.md` 手写，`new` 生成的「待补充接口」占位步骤不能交付。

**省略 path**：项目配置了 `autoTestPath` 时，可以只写流程描述，文件落到 `autoTestPath` 目录：

```bash
node scripts/zapi.mjs set autoTestPath "tests/api"
node scripts/zapi.mjs new "1. 登录 POST /api/auth/login"              # → tests/api/登录.md
node scripts/zapi.mjs new login-flow "1. 登录 POST /api/auth/login"   # → tests/api/login-flow.md
node scripts/zapi.mjs new "1. 查询 GET /api/users" --name query-users # → tests/api/query-users.md
node scripts/zapi.mjs new ./explicit.md "1. 登录 POST /api/auth/login" # 显式路径不受影响
```

- 文件名默认取流程描述里第一个接口步骤名（如「登录」），可用 `--name` 指定。
- 第一个参数像路径（`.md` 结尾、含 `/` 或 `\`、`./`/`~` 开头、绝对路径）时仍按路径处理；像描述行（`1.` 开头、`前置:` 开头、含空格）时整串当描述。
- 未设置 `autoTestPath` 又只写描述行时，报错并提示先 `set autoTestPath`。
- 裸文件名（如 `login-flow`）在设置了 `autoTestPath` 时落到默认目录；带目录的路径按给定位置创建。

流程描述按行声明接口与前置条件：

```
1. 登录 POST /api/auth/login
2. 查询订单 GET /api/orders
前置: ./login-flow.md
```

- 每行 `序号. 名称 方法 路径`；省略方法时按 GET 生成。
- 只写 `方法 /路径`（如 `1. POST /api/x`）时，方法识别为该动词（如 POST），名称自动生成「步骤 N」。
- 路径以 `/` 开头时自动补 `{baseUrl}` 前缀。
- `前置: ./x.md` 生成前置条件引用。
- 无法识别的行会被忽略并提示；没有可识别接口时生成一个「待补充接口」占位步骤。
- 同时创建同级 `params.json`（不存在时，内容为 `{}`）与 `response/` 目录。

## new-doc [path|接口描述] [接口描述]

新增接口文档。`path` 不以 `.md` 结尾时自动补全；已存在时报错，`--force` 覆盖。

- 只写文件名（如 `添加用户-api-student-add-post`）且项目有 `.zapi/config.json` 时，落到 `apiPath` 目录；带目录的路径按给定位置创建。
- 给 `--url` 时位置参数全部当接口描述，文件名按「文件命名规范」推导，并预填 `url` 段：`new-doc "添加用户" --url /api/student/add --method POST` → `添加用户-api-student-add-post.md`；`--method` 省略时按 `GET`。
- 一级标题取接口描述，省略时用文件名。
- 生成后立即用 `parseApiDoc` 自校验，模板见 `templates/api-doc.md`。
- 没有 `.zapi/config.json` 时仍可创建，但会提示先声明 `apiPath`，否则流程引用不到；配置存在但缺 `apiPath` 时报错退出码 2。

## set [变量名] [变量值]

读写 `.zapi/config.json` 的配置项，支持 `apiPath`、`autoTestPath`。

```bash
node scripts/zapi.mjs set                              # 列出当前配置与解析后的目录
node scripts/zapi.mjs set autoTestPath                 # 只查这一项
node scripts/zapi.mjs set apiPath "docs/apiCollects"   # 写入（保留其他键）
node scripts/zapi.mjs set autoTestPath "tests/api"
node scripts/zapi.mjs set --json                       # 机器可读
```

- 写入时保留文件里其他键；没有配置文件时在当前目录新建 `.zapi/config.json`。
- 值不能为空；未知配置项退出码 2，并列出支持的键。
- 目标目录不存在时只提示 `mkdir -p`，不会自动创建。
- 设置 `autoTestPath` 后，`new` 可以省略 path（见上一节）。

## run [path]

解析并执行，结果写入同级 `response/`。`--timeout` 默认 30000 ms；`--check` 只做静态校验不发请求；`--json` 输出机器可读摘要（`--check` 也可与 `--json` 组合，输出 `{ok, file, steps, ...}`）；`--persist-params` 把本次 `=> param.xxx` 赋值回写到公共参数 JSON 文件（默认不回写，`param` 只存在于内存）。

文本输出每步带「（断言 p/t）」，失败断言与失败操作各占一行，末尾汇总「断言：p/t 通过」；`--json` 的 `summary.assertions` 给总数，`steps[].assertions`、`steps[].failedOps`、`steps[].responseCode` 给明细。`--check` 的 `warnings` 列出静态告警（`.size` 恒真、`{N.response...}` 引用越界/前向引用/指向条件步骤），文本输出以「提示：」开头，不阻断运行。

`--check` 只解析章节、表格、DSL 与公共参数文件，不检查方法/请求体冲突；`GET`/`HEAD` 带请求体在真实 run 时才会报 `GET 请求不能带请求体参数，请在 url 段首显式声明方法`，退出码 1。 用户说「`--check` 报了这个错」时，先按用户命令跑一遍确认；`--check` 通过就再 run 一次拿真实报错与退出码，不要编造 `--check` 的输出。

退出码：`0` 全部通过；`1` 有步骤失败；`2` 用法/解析/配置错误。

## results [path]

列出该 Markdown 文件在 `response/` 下的全部 HTML 报告（按时间倒序），显示文件名、生成时间、状态、断言通过数、大小。`--json` 输出机器可读列表。

`--prune` 删除旧报告，默认只保留最新 1 份；`--keep <n>` 指定保留份数（`0` 清空）。只删该流程同名前缀的报告，不动其他文件；`--keep` 必须与 `--prune` 同用，否则退出码 2。

## report [path]

读取 HTML 报告里内嵌的结构化数据，打印流程、生成时间、结果、断言通过数与每个步骤的断言明细，不必打开 HTML。`path` 可以是 Markdown 文件（读同级 `response/` 下最新报告）、`.html` 报告路径，或配合 `--file <文件名|路径>` 指定某一份。

- 默认只展开失败断言、失败操作与失败步骤的响应体；`--assertions` 展开全部断言，`--body` 展开全部响应体，`--full` 不截断响应体（默认 600 字符）。
- `--json` 输出报告内嵌的完整数据（`flow`、`summary`、`steps[].assertions` 等）。
- 退出码：报告全部通过为 `0`，存在失败步骤为 `1`，报告不存在/无法解析为 `2`。
- 旧版本生成的报告没有内嵌数据，会退回读 meta 标签并提示重新 run。
