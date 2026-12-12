# zapi

把用 Markdown 写的接口测试流程解析成真实 HTTP 请求，按顺序执行，并把每一步的请求、响应、断言结果渲染成可归档的 HTML 响应报告。

[`SKILL.md`](SKILL.md) 是给 Agent 读的执行说明；这份 README 面向使用这个 skill 的人：怎么装、怎么跑、流程文件怎么写、出问题怎么查。

## 它能做什么

- **Markdown → 真实请求**：每个步骤声明 URL、请求头、path/query/param/请求体参数与断言，`run` 按序号依次发送。
- **断言 + 变量回写**：断言是 JS 表达式；`表达式 => param.xxx` 可把 token、订单号写入公共参数，后续步骤用 `{xxx}` 引用。
- **前置流程复用**：`> ./login-flow.md` 先跑登录，后续步骤直接拿到登录态。
- **条件步骤**：用 DSL 判断前序结果，走 `true` / `false` 分支；不满足的步骤标记「跳过」，不计入失败。
- **接口集合**：一个接口一份 11 段文档，多个流程引用同一份定义，再按需叠加断言、覆盖参数；接口变更只改一处。
- **HTML 报告**：左侧步骤列表 + 右侧详情，默认选中第一个失败步骤；每份报告内嵌 JSON，`report` 命令不开浏览器也能核对断言。
- **零第三方依赖**：Node.js ≥ 18.17，使用内置 `fetch`，不需要 `npm install`。

适合：按业务流程做接口回归、把一次调用的响应留档、把接口规格沉淀成可复用文档、让 Agent 按 Markdown 执行接口测试。

不适合：压测、并发编排、UI 测试，以及需要内置鉴权或自动重试策略的场景——token、Cookie、签名都由测试文件自己声明。

## 环境要求

| 项 | 要求 |
| - | - |
| Node.js | ≥ 18.17（使用内置 `fetch`、`AbortController`、`URLSearchParams`） |
| 第三方依赖 | 无。`scripts/package.json` 的 `dependencies` 是空对象 |
| 网络 | 能访问流程里 `baseUrl` 指向的服务 |
| 操作系统 | 任意能运行 Node.js 的平台 |

## 安装

这个目录本身就是 skill，不需要构建。

**装给 Agent**：把整个 `zapi/` 放进 Agent 的技能目录，目录名保持 `zapi`，并确认里面直接有 `SKILL.md`（不要多套一层目录）。

```bash
cp -r zapi ~/.claude/skills/zapi          # Claude Code（用户级）
cp -r zapi your-repo/.claude/skills/zapi  # 只给某个项目使用
```

其他 Agent 的技能目录不同（Codex、Copilot、DSH 等以各自文档为准）。装好后新开一个会话，问一句「你有哪些 skills」即可确认是否加载。

如果技能由 Skills Manager 统一管理，也可以用它把 `zapi` 部署到各 Agent（用法见 `manage-skills` skill）。

**当普通命令行工具用**：直接执行 `node <path>/zapi/scripts/zapi.mjs <子命令>`，无需安装；脚本零依赖，拷走就能跑。

> 下文命令统一写成 `node scripts/zapi.mjs`，表示在 `zapi/` 目录内执行。在你的项目里，把它换成 skill 的实际路径，例如 `node ~/skills/zapi/scripts/zapi.mjs`。

## 三分钟跑通

自带示例只连本地 mock（`127.0.0.1:8787`），不碰任何真实系统。以下命令都在 `zapi/` 目录执行。

```bash
# 终端 A：启动 mock
node examples/mock-server.mjs

# 终端 B：跑示例流程
node scripts/zapi.mjs run examples/user-flow.md
# 步骤：5 通过 / 0 失败 / 共 5
# 断言：14/14 通过

# 看最新报告的断言明细（不必打开 HTML）
node scripts/zapi.mjs report examples/user-flow.md

# 列出历史报告；只保留最新一份
node scripts/zapi.mjs results examples/user-flow.md
node scripts/zapi.mjs results examples/user-flow.md --prune

# 条件步骤示例：6 通过 / 0 失败 / 2 跳过
node scripts/zapi.mjs run examples/conditional-flow.md
```

报告落在 `examples/response/`（已 gitignore），文件名形如 `user-flow-20261212171814.html`，用浏览器打开即可。侧边栏按「前置流程 / 前置条件 / 测试流程」分组，点击步骤切换右侧详情，地址栏同步为 `#step-N`。

想验证脚本本身：`node --test scripts/test/regression.test.mjs`（62 个用例）。

## 写第一份流程

在项目里建两个文件：流程 `demo-flow.md` 与公共参数 `params.json`，放在同一目录。下面的 `baseUrl` 指向上文的本地 mock，换成你自己的服务地址即可。

1. `params.json` 至少放 `baseUrl`：

```json
{
  "baseUrl": "http://127.0.0.1:8787"
}
```

2. `demo-flow.md`：

```markdown
# demo-flow

## 公共参数声明

> ./params.json

## 前置条件

无

## 测试流程

### 1. 健康检查

#### url
GET {baseUrl}/api/health

#### 断言

1. `assert response.code == 200, HTTP 状态码异常`
2. `assert response.body.data.status == 'UP', 服务未就绪`
```

3. 先静态校验，再真实运行：

```bash
# 在项目根目录；ZAPI 换成 zapi skill 的实际路径
ZAPI=~/skills/zapi/scripts/zapi.mjs

node $ZAPI run demo-flow.md --check   # 只解析，不发请求
node $ZAPI run demo-flow.md           # → response/demo-flow-<时间戳>.html
node $ZAPI report demo-flow.md        # 读断言明细
```

预期输出：

```text
步骤：1 通过 / 0 失败 / 共 1
断言：2/2 通过
  ✓ [测试流程] 1. 健康检查（断言 2/2）
```

> 一级标题必须与文件名同名（`demo-flow.md` → `# demo-flow`）；三个二级标题固定；步骤标题带序号。`--check` 只做静态校验，通过不代表一定能跑通（见「注意事项」）。

改完流程不要反复 `run`：每次运行都会新增一份 HTML，核对完用 `results --prune` 清理。

## 流程文件规范（速查）

完整规范见 [`SKILL.md`](SKILL.md)，这里只列写流程时最常用的约束。

### 章节骨架

```markdown
# flow-name                ← 一级标题 = 文件名

## 公共参数声明            ← 只允许一个 > path.json
> ./params.json

## 前置条件                ← 可写「无」
> ./login-flow.md        ← 写法 1：引用其他流程
### 1. 健康检查            ← 写法 2：内联接口步骤

## 测试流程                ← 至少一个接口步骤
### 1. 查询用户
```

- 三个二级标题必须齐全，顺序固定：公共参数声明、前置条件、测试流程。
- 前置条件 / 测试流程下的三级标题必须带序号，从 1 连续递增。
- 前置条件可以写「无」；测试流程不能为空。
- 测试流程里可以混排接口步骤与条件步骤。

### 接口步骤

四级标题顺序固定：`url`、`请求头参数`、`path 参数`、`query 参数`、`param 参数`、`请求体参数`、`断言`、`前置操作`、`后置操作`。

- `url` 与 `断言` 必填，其余可省略；出现时必须按上述顺序。
- `url` 段首可写方法：`POST {baseUrl}/api/auth/login`。不写时按「有请求体 → POST，否则 GET」推断，报告里会标注「推断」。
- 参数表固定五列：

```markdown
| 参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例 |
| - | - | - | - | - |
| token | string | 是 | 登录令牌 | {token} |
```

- 类型：`string`、`number`、`integer`、`boolean`、`object`、`array`、`null`（也接受中文名）；上传文件用 `file`。
- 必填但值为空 → 该步骤失败；选填且值为空 → 不发送该参数。
- 请求体参数名支持点号嵌套：`user.name` → `{"user":{"name":…}}`。
- 19 位雪花 ID 等大整数不会被舍入，按原始字面量发送与展示。

### 断言 DSL

断言是有序列表，每行一条：

```markdown
1. `assert response.code == 200, 响应异常`
2. `assert response.body.code == 0, 业务码异常`
3. `assert response.body.data.records.length == 2, 订单条数异常`
```

可用对象：

| 对象 | 含义 |
| - | - |
| `response.code` | HTTP 状态码 |
| `response.body` | 响应体（JSON 自动解析，否则为文本） |
| `response.rawBody` | 原始响应文本（需要正则兜底时用） |
| `response.headers` | 响应头（键名小写） |
| `request` | 本次请求：`method`、`url`、`headers`、`path`、`query`、`body` |
| `param` | 公共参数（可读写） |

- `assert 布尔表达式, 错误消息`：表达式按 JS 求值，必要时用 `()` 澄清。
- `表达式 => param.xxx`：把表达式结果写入公共参数，供后续步骤引用。
- 数组用 `.length`，不要用 `.size`——JSON 数组没有 `.size`，断言会恒真。

### 变量与公共参数

- `{baseUrl}` / `{token}` 取公共参数；`{2.response.body.data.name}` 取本流程第 2 步的响应。
- 序号引用只在同一章节内有效（前置条件、测试流程各自编号）；跨章节请用后置操作写入 `param`。
- 引用不存在的变量 → 该步骤失败，错误以「未定义」开头，不会静默传空值。
- `param` 默认只存在本次运行的内存里；要让 `=> param.xxx` 落盘，加 `--persist-params`。

### 复用登录态

在 `login-flow.md` 的登录步骤里写后置操作，把 token 写入公共参数：

```markdown
#### 后置操作

##### 1. 写入访问令牌
`response.body.data.token => param.token`
```

后续流程引用它，并用 `{token}` 占位：

```markdown
## 前置条件

> ./login-flow.md

## 测试流程

### 1. 查询用户详情

#### url
GET {baseUrl}/api/users/{userId}

#### 请求头参数

| 参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例 |
| - | - | - | - | - |
| token | string | 是 | 登录令牌 | {token} |

#### 断言

1. `assert response.code == 200, 响应异常`
```

不要把真实 token 明文写进请求头；运行时会用前置流程写入的公共参数替换 `{token}`。

### 前置操作 / 后置操作

其下每个五级标题是一个操作，正文是 DSL：

```markdown
#### 前置操作

##### 1. 请求头 token 参数有值
`assert request.headers.token != null, '无 token'`

#### 后置操作

##### 1. 写入令牌
`response.body.data.token => param.token`
```

执行顺序：组装请求 → 前置操作 → 发请求 → 断言 → 后置操作。前置操作失败则终止该步骤、不发送请求；断言失败后后置操作仍会执行。

### 条件步骤与分支

条件步骤不发请求，只对前面步骤的结果求值，决定后续步骤走哪条分支：

```markdown
### 2. 判断 beta 开关是否开启

#### 条件

1. `steps[1].response.body.data.enabled == true`

### 3. 查询用户详情（beta 开启时）

#### 所属条件分支
2:true

#### url
GET {baseUrl}/api/users/{userId}
```

- `条件` 是有序列表：全部为真 → 条件成立；任一为假 → 不成立，条件步骤本身仍算通过；求值报错则条件步骤失败。
- 可用 `response`（上一步响应）、`request`（条件步骤里为 `null`）、`param`、`steps[N]`（同一章节第 N 步）。
- `所属条件分支` 每行 `N:true` / `N:false`，只能引用同一章节里序号更小的条件步骤；多行表示同时满足（AND）。
- 不满足的步骤状态为「跳过」：不发请求、不执行断言、不算失败，汇总里单列「跳过 N」。被跳过的条件步骤不产生条件结果，引用它的后续步骤会因「未执行」而跳过。
- `所属条件分支` 必须是步骤的第一个四级标题；条件里不能写 `=> param.xxx`。
- 条件步骤不发请求，不能写 `url` / 参数表 / 断言，也不能引用接口文档；接口步骤则不能写 `条件`。

示例见 [`examples/conditional-flow.md`](examples/conditional-flow.md)。

## 接口集合（复用同一份接口定义）

同一接口会被多个流程复用时，把规格沉淀成独立文档，流程只引用、只叠加断言与前后置操作。

### 1. 声明目录

在项目根目录建 `.zapi/config.json`：

```json
{
  "apiPath": "docs/apiCollects",
  "autoTestPath": "tests/api"
}
```

- `apiPath`：接口文档目录，`new-doc` 只写文件名时的落点，`> xxx.md` 的解析基准。
- `autoTestPath`：测试流程默认目录，`new` 省略 path 时的落点。
- 两个键都相对 `config.json` 所在目录解析；查找时从当前目录向上逐级找，找不到再退到测试文件所在目录向上找。
- 也可以用 `set` 写入（在项目根目录执行，`$ZAPI` 同前）：`node $ZAPI set apiPath "docs/apiCollects"`。

### 2. 生成接口文档

```bash
# 在项目根目录执行，$ZAPI 同前
node $ZAPI new-doc "添加用户" --url /api/student/add --method POST
# → docs/apiCollects/添加用户-api-student-add-post.md
```

文件名规范：`[接口描述]-[接口路径(/→-)]-[请求方式小写].md`。文档固定 11 个二级标题，`new-doc` 按模板生成后会用解析器自校验；填完再在流程里引用。

### 3. 在流程里引用并叠加

```markdown
### 1. 查询用户详情

> 查询用户详情-api-users-{id}-get.md

#### 断言

1. `assert response.body.data.email != null, 邮箱为空`
```

- `./x.md`、`../x.md` 相对流程文件；其余相对 `apiPath` 目录；绝对路径原样使用。
- 引用文档的步骤不能再写 `url`——url 只能来自文档。
- 参数段可按参数名整行覆盖文档同名行，文档独有行保留，新参数追加到末尾；写「无」表示不覆盖。
- 断言与前后置操作按「文档在前、流程在后」全部执行，报告里带「文档」「流程」来源徽标。
- `param 参数` 按 `Content-Type` 走 urlencoded 或 multipart；`file` 类型读本地文件，路径相对声明该行的 Markdown 解析。

## 常用命令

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

| 子命令 | 用途 | 常用参数 |
| - | - | - |
| `new` | 生成流程骨架 | `--name`、`--force`；配置 `autoTestPath` 后可省略 path |
| `new-doc` | 生成接口文档骨架 | `--url`、`--method`（默认 GET） |
| `set` | 读写 `.zapi/config.json` | 不带参数列出配置；`--json` |
| `run` | 执行流程并生成报告 | `--check` 只校验；`--persist-params` 回写参数；`--timeout` 默认 30000 ms |
| `results` | 列出 / 清理历史报告 | `--prune`、`--keep N`（`0` 清空） |
| `report` | 直接读报告断言明细 | `--assertions`、`--body`、`--full`、`--file`、`--json` |

- 退出码：`run` 0 全部通过 / 1 有步骤失败 / 2 用法、解析或配置错误；`report` 0 全部通过 / 1 存在失败 / 2 报告不存在或无法解析。
- 任意子命令加 `--help`；未知选项直接报错并给出最接近的候选。
- `new` 只适合「1. 名称 方法 路径」这种极简列表；完整接口规格请按 `templates/test-flow.md` 手写。
- `--check` 不检查运行期约束（如 GET 带请求体、表单编码冲突），通过不代表能跑通。

每个子命令的完整行为、边界与退出码见 [`references/cli.md`](references/cli.md)。

## 报告

- 位置：流程 Markdown 同级 `response/`，文件名 `{流程名}-{yyyyMMddHHmmss}.html`。
- 布局：左侧按「前置流程 / 前置条件 / 测试流程」分组列出步骤，右侧显示选中步骤的请求参数、响应头、响应体、断言与前后置操作；默认选中第一个失败步骤，地址栏带 `#step-N`。
- 窄屏（≤860px）侧边栏收成抽屉；打印时隐藏侧边栏并展开全部步骤。
- 每份报告末尾内嵌 `<script type="application/json" id="zapi-data">`，`report` 直接读它，无需打开浏览器。
- `report <path>` 默认只展开失败断言/操作与失败步骤的响应体；`--assertions` 展开全部断言，`--body` 展开全部响应体，`--full` 不截断（默认 600 字符）。
- 每次 `run` 新增一份，同一秒内重名会追加 `-2`、`-3`，不覆盖历史。跑完用 `results --prune` 清理，`--keep N` 保留多份。

## 用 Agent 跑流程

装好 skill 后，可以直接用自然语言交代，例如：

- 「按 `tests/api/user-flow.md` 跑一遍接口回归：先 `--check`，再真实 `run` 一次，用 `report` 核对断言，最后 `results --prune` 清理旧报告。」
- 「把 `docs/openapi.md` 里的下单接口整理成 zapi 接口文档，再写一个从登录到下单的测试流程。」
- 「这个用例断言全过但结果不对，帮我查是不是 `.size` 或大整数精度的问题。」

Agent 会按 [`SKILL.md`](SKILL.md) 的步骤执行：核对端点、写完整流程、静态校验、只跑一次、核对断言、清理报告。

## 注意事项

- **断言不是沙箱**：DSL 按 JS 求值，可触达 Node 全局（`process`、`console` 等）。只运行可信的 Markdown 流程，不要执行来源不明的文件。
- **`.size` 恒真**：JSON 数组没有 `.size`，`xxx.size != 0` 永远通过。用 `.length`；`--check` 会给出提示。
- **大整数保精度**：超出 `Number.MAX_SAFE_INTEGER` 的整数在请求体、响应体、`{...}` 回传与报告中原样保留；比较用 `String(...) === "..."`，不要直接比数字字面量。
- **正则会误伤**：`{19}` 这类纯数字量词会保留，`{n}` 会被当成变量；用 `\d+` 或写死数字。
- **默认不回写**：`=> param.xxx` 只在内存；需要落盘加 `--persist-params`，且只回写被赋值过的键。
- **默认超时 30 秒、不重试**；某步失败后继续执行后续步骤，便于一次看到全部问题。
- **别提交真实凭据**：`params.json` 里 token 先写占位值；自带示例只连本地 mock。
- **multipart 不要手写 boundary**：声明 `Content-Type: multipart/form-data` 即可，脚本会删掉手写值交给 `fetch` 生成。

## 排错

| 现象 / 报错 | 处理 |
| - | - |
| `二级标题必须依次为…` / `三级标题必须带序号` | 按骨架补齐三个二级标题；三级标题改成 `### 1. 名称` 并连续编号 |
| `表头必须是…` | 参数表固定五列，不要改表头 |
| `未定义：{x}` | 在 `params.json` 或前序步骤的后置操作里补上 `x` |
| `未找到 .zapi/config.json` | 在项目根目录建 `.zapi/config.json` 并写 `apiPath`，或用 `set apiPath` |
| `接口文档不存在` | `./x.md` 相对流程文件；其余相对 `apiPath`；检查文件名与目录 |
| `引用接口文档的步骤不能再声明「url」` | url 只能来自文档；参数可覆盖，断言/操作可叠加 |
| `GET 请求不能带请求体参数/param 参数…` | 运行期错误（退出码 1）：在 url 段首显式声明 POST/PUT/PATCH，或删掉请求体 |
| `param 参数` 与 `请求体参数` 同时使用 | 表单接口只写 `param 参数`，JSON 接口只写 `请求体参数` |
| 断言全过但结果明显不对 | 查 `.size`、19 位整数精度、正则 `{n}` 量词 |
| `公共参数未回写` | 后置赋值表达式报错或求值为 `undefined`；先看报告里该操作的错误 |
| `报告不存在：…（可用：…）` | 先 `run`，或 `--file` 指定 `response/` 下的报告文件名 |
| 旧报告读不出明细 | 旧版本报告没有内嵌数据，重新 `run` 一份 |

更多报错文案与处理见 [`references/troubleshooting.md`](references/troubleshooting.md)。

## 目录结构

```text
zapi/
├── SKILL.md                  # Agent 执行说明（完整规范与工作流）
├── README.md                 # 本文档
├── .zapi/config.json         # 示例项目的 apiPath 配置
├── scripts/
│   ├── zapi.mjs              # CLI 入口
│   ├── lib/                  # 解析、DSL、执行、报告、配置等模块
│   ├── test/                 # 回归测试（62 个用例）
│   └── README.md             # 脚本细节、模板占位符、扩展说明
├── templates/                # 流程 / 接口文档 / HTML 报告模板
├── references/               # cli.md、troubleshooting.md、checklist.md
└── examples/                 # mock server、示例流程、接口集合、历史报告
```

## 更多文档

- [`SKILL.md`](SKILL.md)：完整流程规范、DSL、接口集合、报告结构与维护约定。
- [`references/cli.md`](references/cli.md)：每个子命令的完整行为、边界与退出码。
- [`references/troubleshooting.md`](references/troubleshooting.md)：报错文案 → 处理办法。
- [`references/checklist.md`](references/checklist.md)：改完脚本 / 模板后的验证清单。
- [`scripts/README.md`](scripts/README.md)：模块职责、模板占位符、如何扩展。
- `templates/test-flow.md`、`templates/api-doc.md`：可直接复制的骨架。

## 许可

本 skill 随所在仓库分发，未附独立 LICENSE；转载、二次分发或商用请先联系仓库作者。
