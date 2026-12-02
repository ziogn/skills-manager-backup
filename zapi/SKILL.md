---
name: zapi
description: 把 Markdown 写的接口测试流程解析并执行成可归档的 HTML 响应报告：支持接口集合（一份文档一个接口，流程引用并叠加断言）、条件步骤（用 DSL 判断前序步骤结果，按 true/false 走不同分支，未命中的步骤跳过）、set 读写 apiPath/autoTestPath 配置、new 按 autoTestPath 落盘、run --check 静态校验、run 真实发请求、results 查看/清理历史报告、report 直接读报告断言明细；当用户要求「按 Markdown 跑接口测试」「生成接口响应报告」「回归接口流程」「沉淀接口文档」时使用。
---

# zapi：Markdown 接口测试 → HTML 响应报告

把一份按固定章节写的 Markdown 测试流程解析成真实 HTTP 请求，按顺序跑完前置条件与测试步骤，把每一步的请求参数、响应头、响应体、断言结果渲染成可直接归档的 HTML；报告里的每个步骤可展开/收起，失败步骤默认展开，便于快速定位。

## 何时使用

- 用户给出一份 Markdown 接口测试流程，要求「跑一下」「回归」「生成响应报告」。
- 用户要求新增或维护接口测试流程，并希望后续能重复执行。
- 需要把一次业务流程（登录 → 查询 → 下单）的响应留档成 HTML。
- 用户要求把登录 token 等后置赋值写进 `param.json`，供下次运行或其他工具复用。
- 用户要求把接口规格沉淀成可复用的接口文档，让多个测试流程引用同一份接口定义。
- 用户要求按前一步的结果走不同分支（如开关开启才查详情），或要求某些步骤「不满足条件就跳过」。
- 用户要求改 HTML 报告模板，让步骤可折叠、快速浏览定位。

不适用：压测、并发编排、UI 测试、需要内置鉴权或重试策略的场景。

## 步骤

1. **判断输入形态**：用户逐条给出完整接口规格（请求头、请求体、断言、后置操作）时，不要用 `new` 简写——`new` 只生成「待补充接口」骨架，必须按 `templates/test-flow.md` 手写完整流程。只有「1. 名称 方法 路径」这种极简列表才用 `new`；项目设置了 `autoTestPath` 时可以直接 `new "1. 登录 POST /api/auth/login"`，文件落到默认目录。`params.json`（也支持 `param.json`）里会被后置赋值覆盖的键（如 `token`）先写占位值，不要提交真实凭据。
2. **先核对端点真实方法**：写断言前，用 `grep` 找路由定义（如 Spring 的 `@GetMapping`/`@PostMapping`）与 DTO 字段，再用 `curl` 对同一份 body 试真实方法，确认 HTTP 状态码与业务 `code`。规格写的方法/字段与实现冲突时，按真实端点落地，把偏差写进流程文件顶部 HTML 注释，并在交付说明里给出证据（状态码 + 业务 code + 代码位置）；不要为了迁就规格删掉请求体或改成 query。
3. **只读模板与脚本说明**：编写阶段读 `templates/test-flow.md` 与 `scripts/README.md` 就够；DSL 可用对象与求值作用域以本文「断言 DSL」为准（含 `response.rawBody`），不要为了确认能力去通读 `scripts/lib/`。`parser.mjs`、`runner.mjs`、`dsl.mjs` 只在排查解析/断言报错或扩展能力时定点读。
4. **写公共参数文件**：文件名可自定义（`param.json`、`params.json` 都行），放在流程 Markdown 同级目录，用 `> ./param.json` 引用。后置操作会写入的键（如 `token`）先放占位值，不要提交真实凭据。
5. **手写流程 Markdown**：一级标题与文件名同名；三个二级标题固定；接口步骤的四级标题按 `url`、`请求头参数`、`path 参数`、`query 参数`、`param 参数`、`请求体参数`、`断言`、`前置操作`、`后置操作` 顺序。复用登录态时，`## 前置条件` 写 `> ./owner-login.md`，后续步骤用 `{cashierToken}` 引用前置流程写入的公共参数，不要内联重复登录步骤，也不要把 token 明文写进请求头。需要按前序结果分支时，写条件步骤（只含 `所属条件分支`、`条件` 两段），后续步骤用 `所属条件分支` 声明 `2:true` / `2:false`，见「条件步骤与条件分支」。
6. **接口规格复用（接口集合）**：同一接口会在多个流程里出现时，先把它沉淀成接口文档——项目根目录 `.zapi/config.json` 用 `apiPath` 声明文档目录、用 `autoTestPath` 声明测试流程默认目录（`set` 子命令写入），`node scripts/zapi.mjs new-doc "添加用户" --url /api/student/add --method POST` 按命名规范生成 `添加用户-api-student-add-post.md` 与 11 段骨架，按 `templates/api-doc.md` 填完。流程步骤只写 `> 添加用户-api-student-add-post.md` 引用，再按需叠加 `#### 断言`/`#### 前置操作`/`#### 后置操作`；参数段可按参数名覆盖文档里的同名行（见「接口集合」）。引用文档的步骤不能再写 `url`。接口变更只改文档一处。
7. **静态校验**：`node scripts/zapi.mjs run <path> --check`，退出码 0 再发真实请求。注意 `--check` 只做解析与公共参数读取，不检查「GET 带请求体」这类运行期约束——它通过不代表能跑通。输出里的「提示：」是断言写法告警（如 `.size` 恒真），不阻断运行，但应改掉再跑。
8. **只跑一次真实请求**：`node scripts/zapi.mjs run <path>`；需要把 `=> param.xxx` 落盘时加 `--persist-params`（默认不加，避免真实 token 落盘）。每次 run 都会新增一份 HTML，不要为了看结果重复跑。
9. **核对结果**：用 `report <path>` 直接读最新报告，输出步骤、断言通过数与失败断言/响应体，不必打开 HTML；`report <path> --json` 拿结构化数据，`--assertions`/`--body`/`--full` 展开全部断言/响应体/不截断。断言条数要与流程里写的一致，防止 `.size` 这类空过。
10. **清理旧报告**：删公共参数、改流程、复跑验证都会新增 HTML；跑完用 `results <path> --prune` 只留最新一份（`--keep N` 指定份数，`--keep 0` 清空）。
11. **交付说明**：给出报告路径、通过数；有偏差时给出实测证据与代码依据；不要静默改写用户给的方法/字段。

## 交付前自检

- [ ] 流程文件不是 `new` 生成的「待补充接口」骨架，请求头/请求体/断言/后置操作四段齐全。
- [ ] 新建流程交付时，`param.json` 的 `token` 是占位值，不是真实 JWT（用户要求回写时除外）。
- [ ] 只真实 run 了一次，`response/` 只新增一份报告；交付前用 `results <path> --prune` 清掉旧报告。
- [ ] 用 `report <path>` 核对过断言通过数（不是只看步骤状态）。
- [ ] 报告路径、通过数、偏差证据都写进回复。

## 快速开始

```bash
# 1. 启动示例用的本地 mock（仅 examples/ 使用，不连真实系统）
node examples/mock-server.mjs

# 2. 运行示例流程
node scripts/zapi.mjs run examples/user-flow.md

# 3. 查看历史结果
node scripts/zapi.mjs results examples/user-flow.md

# 4. 直接读最新报告的断言明细（不必打开 HTML）
node scripts/zapi.mjs report examples/user-flow.md

# 5. 只保留最新一份报告
node scripts/zapi.mjs results examples/user-flow.md --prune

# 6. 条件步骤示例（true/false 分支、跳过）
node scripts/zapi.mjs run examples/conditional-flow.md
```

脚本零第三方依赖，Node.js ≥ 18.17（内置 fetch）。依赖声明见 `scripts/package.json`。

## 目录结构

```
zapi/
├── SKILL.md
├── .zapi/
│   └── config.json            # 项目配置：apiPath 指向接口文档目录，autoTestPath 指向测试流程默认目录
├── scripts/
│   ├── zapi.mjs               # CLI：new / new-doc / set / run / results / report
│   ├── lib/                   # parser / dsl / runner / report / inspect / scaffold / results / config
│   ├── package.json           # 依赖声明（无第三方依赖）
│   └── README.md              # 脚本细节、模板占位符、扩展说明
├── templates/
│   ├── response.html          # HTML 响应报告模板（步骤折叠样式与工具栏）
│   ├── test-flow.md           # Markdown 测试流程模板
│   └── api-doc.md             # 单接口文档模板（11 段）
└── examples/
    ├── mock-server.mjs        # 本地 mock（明确标注，不连真实系统）
    ├── params.json
    ├── login-flow.md
    ├── user-flow.md
    ├── api-flow.md            # 引用接口文档并叠加断言的示例流程
    ├── conditional-flow.md    # 条件步骤与条件分支示例（true/false 分支、跳过）
    ├── apiCollects/           # 接口文档集合（config.json 的 apiPath 指向这里）
    │   ├── 查询用户详情-api-users-{id}-get.md
    │   ├── 创建订单-api-orders-post.md
    │   ├── 表单回显-api-form-echo-post.md
    │   └── 上传头像-api-upload-post.md
    └── response/              # 运行后生成的 HTML 报告
```

## Markdown 测试文件规范

### 章节骨架

```markdown
# user-flow                      ← 一级标题 = 流程名称，必须与文件名同名

## 公共参数声明                  ← 只引用一个 JSON 文件
> ./params.json

## 前置条件                      ← 两种写法，可同时使用
> ./login-flow.md               ← 写法 1：引用其他 Markdown 测试文件
### 1. 健康检查                  ← 写法 2：像测试流程一样声明接口步骤

## 测试流程                      ← 至少一个接口步骤
### 1. 查询用户详情
```

- 三个二级标题必须齐全、顺序固定；缺章节、缺接口都会报错并给出行号。
- 前置条件与测试流程下的三级标题必须带序号，从 1 连续递增：`### 1. 登录`。
- 前置条件可以写 `无`；测试流程不能为空。
- 测试流程里可以混排接口步骤与条件步骤；条件步骤只写 `所属条件分支`、`条件` 两段，不发请求。

### 接口步骤的九个四级标题

顺序固定：`url`、`请求头参数`、`path 参数`、`query 参数`、`param 参数`、`请求体参数`、`断言`、`前置操作`、`后置操作`。

- `url` 与 `断言` 必填；其余可省略，出现时必须按上述顺序。
- `url` 段首可写 HTTP 方法：`POST {baseUrl}/api/auth/login`。省略时按「有请求体参数 → POST，否则 GET」推断，报告里会标注。
- 规格写 GET 但端点实际是 POST 时，按真实端点写 POST，并在流程文件顶部 HTML 注释与交付说明里给出证据（例如 GET 带 body 返回 HTTP 200 + `{"code":500,"msg":"不支持的请求"}`，而 Controller 是 `@PostMapping` + `@RequestBody`）。
- 五个参数段用表格，表头固定：

```markdown
| 参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例 |
| - | - | - | - | - |
| token | string | 是 | 登录令牌 | {token} |
```

- 参数类型：`string`、`number`、`integer`、`boolean`、`object`、`array`、`null`（也接受 字符串/数字/整数/布尔/对象/数组）。`integer`/`number` 的整数值超出 `Number.MAX_SAFE_INTEGER`（如 19 位雪花 ID）时按原始字面量发送，不会被舍入。
- 是否必填：`是` / `否`。必填且值为空 → 该步骤失败；选填且值为空 → 不发送该参数。
- 请求体参数名支持点号嵌套：`user.name` → `{"user":{"name":...}}`。
- 接口规格已沉淀成接口文档时，步骤可以只写 `> 文档名.md` 引用，再叠加断言与前后置操作，或按参数名覆盖参数段，见「接口集合」。

### 断言 DSL

断言是有序列表，每行一条：

```markdown
1. `assert response.code == 200, 响应异常`
2. `assert response.body.code == 0, 业务码异常`
3. `assert response.body.data.records.map(m=>m.value).reduce((a,b)=>a+b,0) == 30, 金额合计异常`
```

可用对象：

| 对象 | 含义 |
| - | - |
| `response` | 本次响应 |
| `response.code` | HTTP 状态码 |
| `response.body` | 响应体（JSON 自动解析，否则为文本；超出安全整数范围的整数保留原样） |
| `response.rawBody` | 原始响应文本（未经解析，需要正则兜底时用） |
| `response.headers` | 响应头（键名小写） |
| `request` | 本次请求：`method`、`url`、`headers`、`path`、`query`、`body` |
| `param` | 公共参数（可读写） |

语法：

- `assert 布尔表达式, 错误消息` —— 表达式按 JS 求值，必要时用 `()` 澄清。
- `表达式 => param.xxx` —— 把表达式结果写入公共参数，后续步骤可用 `{xxx}` 引用。
- 消息可加引号也可不加；断言条目可写成行内代码（反引号）或裸文本。
- 求值作用域提供 `response`、`request`、`param` 三个变量；表达式按 JS 求值，仍可触达 Node 全局（如 `process`、`console`），不是沙箱。只运行可信的测试文件。

#### 断言空过与精度

- 数组没有 `.size`：`response.body.data.records.size != 0` 恒为 `undefined != 0` → true，断言永远通过。改成 `.length != 0` 保留原意，不要为了通过删掉「数据非空」断言；并在流程文件顶部 HTML 注释或交付说明里写清原表达式为什么失效。
- 19 位 Long 等大整数不会被舍入：`response.body` 用内置解析器读取，超出 `Number.MAX_SAFE_INTEGER` 的整数原样保留，报告 HTML 与内嵌数据也原样输出。比较用 `String(response.body.data.staffId) === "2118170102206758914"`；不要用 `===` 直接比数字字面量（字面量本身会被舍入），`==` 也会因字面量舍入而失真。`{1.response.body.data.staffId}` 回传不带引号，可直接拼进 URL 或请求体。`response.rawBody` 仍可用于正则兜底。
- 正则量词 `{n}` 这类字母开头的花括号会被当成变量（如 `{n}` 报「未定义」）；纯数字量词 `{19}` 会原样保留，不会被替换。用 `\d+` 或写死数字。
- 断言写完后用 `report <path>` 核对断言条数与通过数；`run --json` 的 `steps[].assertions` 与 `summary.assertions` 也带明细，不必打开 HTML。

### 条件步骤与条件分支

条件步骤不发请求，只对前面步骤的结果求值，用来决定后续步骤走哪条分支。它只写两个四级标题：`所属条件分支`（可选）与 `条件`（必填）。

```markdown
### 2. 判断 beta 开关是否开启

#### 条件

1. `steps[1].response.body.data.enabled == true`
2. `assert param.token != null, '未登录'`

### 3. 查询用户详情（beta 开启时）

#### 所属条件分支
2:true

#### url
GET {baseUrl}/api/users/{userId}
```

- `条件` 是有序列表，每行一条：`表达式` 或 `assert 表达式, 消息`；全部为真 → 条件成立（`true`），任一为假 → 条件不成立（`false`），条件步骤本身仍算通过。
- 条件表达式可用 `response`（上一步响应）、`request`（条件步骤里为 `null`）、`param`、`steps`；`steps[N]` 是同一章节第 N 步的 `{ request, response, status, assertions }`，例如 `steps[1].response.body.data.enabled == false`。
- 条件里不能写 `=> param.xxx` 赋值；求值报错（如引用不存在的步骤）→ 条件步骤失败，后续引用它的分支步骤全部跳过。
- `所属条件分支` 每行 `条件步骤序号:true` 或 `条件步骤序号:false`（也接受 `是/否/真/假`），多行表示同时满足（AND）；只能引用**同一章节内序号更小**的条件步骤。写 `无` 表示不限制。
- 分支不满足的步骤状态是「跳过」：不发请求、不执行断言，报告里显示跳过原因；跳过不计入失败，但汇总里单列「跳过 N」。
- 条件步骤也可以写 `所属条件分支`，即「只有满足某分支时才判断」；被跳过的条件步骤不会产生条件结果，引用它的后续步骤会因「条件步骤 N 未执行」而跳过。
- 条件步骤不能引用接口文档，也不能写 `url`/参数表/断言/前后置操作；接口步骤不能写 `条件`。`所属条件分支` 必须排在步骤的第一个四级标题。
- 示例：`examples/conditional-flow.md`（beta 关闭 → 第 3 步跳过、第 4/6 步执行、第 7 步跳过）。

### 前置操作 / 后置操作

其下每个五级标题是一个操作步骤，标题带序号，正文是 DSL；`=> param.xxx` 赋值只影响后续步骤，不会改变当前步骤已组装的请求：

```markdown
#### 前置操作

##### 1. 请求头 token 参数有值
`assert request.headers.token != null, '无 token'`

#### 后置操作

##### 1. 请求正常
`assert response.code == 200, 响应异常`

##### 2. 设置全局公共参数
`response.body.data.token => param.token`
```

执行顺序：组装请求 → 前置操作 → 发送请求 → 断言 → 后置操作。前置操作失败时终止该步骤，不发送请求；前置操作里的赋值对当前步骤的 URL/请求体不生效，只影响后续步骤。

### 公共参数与变量

- `## 公共参数声明` 只允许一个 `> path.json`，路径相对 Markdown 文件解析；文件名可自定义（`param.json` / `params.json` 均可）。
- `{baseUrl}` / `{param.baseUrl}` 取公共参数；`{2.response.body.data.name}` 取本流程第 2 步的响应。
- 序号引用只在同一章节内有效（前置条件、测试流程各自编号）；跨章节请用后置操作写入 `param`。
- 引用不存在的变量 → 该步骤失败，错误信息以「未定义」开头，不会静默传空值。
- `param` 默认只在本次运行的内存里生效；要让 `=> param.xxx` 的结果落盘供下次运行或其他工具复用，加 `--persist-params`（只回写被赋值过的键，文件其余键与顺序不动）。
- 回写成功时输出 `公共参数已回写：<path>（key1、key2）`；`--json` 下对应 `paramsPersisted: { path, keys }`。

#### 排查：xxx 没写入 param.json

按顺序判断，不要先改流程：

1. 运行命令是否带 `--persist-params`？不带时 `param` 只在内存，跑完文件不变——这是默认行为，不是流程写错。
2. 流程里是否有对应的后置操作 `response.body.data.token => param.xxx`？目标键名要与用户说的键名一致。
3. 该步骤是否通过？后置赋值失败时输出是「公共参数未回写」，报告里能看到该后置操作的错误。
4. 以上都成立仍没写入，才怀疑脚本：读 `scripts/lib/runner.mjs` 的 `persistParams` 与 `assigned` 记录，改完先跑 examples 回归再跑真实流程。

#### 删除或改名公共参数

1. 先找引用：`grep -rn "token" examples/`，三种写法都要看：`{token}`、`param.token`、`=> param.token`。
2. 删 `param.json` 里的键。
3. 同步改流程文件：请求头/请求体示例里的 `{token}`、断言里的 `param.token`、后置赋值 `=> param.token` 都要删或改。只删 `param.json` 会让流程运行时报「未定义」；留着 `=> param.token` 时 `--persist-params` 会把键写回来。
4. 重跑一次，确认通过并给出报告路径；清理重复报告。
5. 响应字段断言（如 `response.body.data.token != null`）不是公共参数引用，不用删。

### 前置条件的两种写法

1. 引用文件：`> ./login-flow.md`，先完整执行被引用流程；被引用流程的公共参数只补充当前流程没有的键，当前流程同名键优先；循环引用会报错。
2. 内联步骤：像测试流程一样写 `### 1. ...`，按序号顺序执行。

两种写法同时存在时：先按顺序执行引用的文件，再执行内联步骤。

引用文件时 run 输出里会出现 `✓ [前置流程 owner-login.md] 1. ...`；被引用流程的后置赋值（如 `=> param.cashierToken`）对当前流程后续步骤可见，后续步骤用 `{cashierToken}` 引用即可。

## 接口集合（一份文档一个接口）

同一接口被多个流程复用时，把接口规格沉淀成独立文档，流程只引用、只叠加断言与前后置操作；接口变更只改文档一处。

### 声明存放位置

项目根目录 `.zapi/config.json`：

```json
{
  "apiPath": "docs/apiCollects",
  "autoTestPath": "tests/api"
}
```

- `apiPath`：接口文档目录，`new-doc` 只写文件名时的落点，流程里 `> xxx.md` 的解析基准。
- `autoTestPath`：测试流程默认目录，`new` 省略 path（只写流程描述或裸文件名）时的落点。
- 两个键都相对 `config.json` 所在目录解析，不同项目可以指向不同目录；只写其中一个也能工作。
- 查找方式：从 cwd 向上逐级找 `.zapi/config.json`；找不到再退到测试文件所在目录向上找。
- 没有配置文件时，不引用接口文档的流程照常运行；一旦有步骤写了 `> xxx.md`，就报错并提示创建方法。

### 单接口文档规范

#### 文件命名规范

接口文档文件名固定为 `[接口描述]-[接口路径(/→-)]-[接口请求方式].md`：

| 片段 | 取值 | 示例 |
| - | - | - |
| 接口描述 | 与一级标题一致 | `添加用户` |
| 接口路径 | 去掉开头的 `/`，其余 `/` 全部换成 `-`；路径参数原样保留 | `/api/student/add` → `api-student-add` |
| 接口请求方式 | 小写 HTTP 方法 | `POST` → `post` |

- 三段用 `-` 连接，扩展名 `.md`；示例：`添加用户` + `POST /api/student/add` → `添加用户-api-student-add-post.md`。
- 用 `new-doc` 生成时直接按规范推导文件名：`node scripts/zapi.mjs new-doc "添加用户" --url /api/student/add --method POST`，文件落到 `apiPath` 目录，`url` 段预填 `POST {baseUrl}/api/student/add`。
- 显式给出路径时以显式路径为准（不强制改名），但同一目录内应保持该规范，便于按「描述 / 路径 / 方法」检索。
- 流程引用时写完整文件名：`> 添加用户-api-student-add-post.md`。

一级标题是接口描述（文件名以它开头，但不必与文件名完全相同）；二级标题固定 11 段且顺序固定：

| 二级标题 | 参与执行 | 说明 |
| - | - | - |
| `url` | 是 | 一行，可带方法前缀：`GET {baseUrl}/api/users/{id}` |
| `请求头参数` | 是 | 五列表格，同测试流程 |
| `path 参数` | 是 | 同上 |
| `query 参数` | 是 | 同上 |
| `param 参数` | 是 | 表单参数；编码由 `请求头参数` 的 `Content-Type` 决定（urlencoded / multipart），`file` 类型读本地文件上传 |
| `请求体参数` | 是 | JSON 请求体；与 `param 参数` 互斥 |
| `响应体结构` | 否 | 仅作文档，五列表格 |
| `响应体示例` | 否 | 仅作文档，围栏代码块 |
| `断言` | 是 | 有序列表，会被引用它的步骤继承 |
| `前置操作` | 是 | 三级标题 `### 1. 名称` + DSL |
| `后置操作` | 是 | 同上 |

- 参数段写 `无` 表示空；`响应体示例` 写 `无` 表示不提供示例。
- 文档里的前置/后置操作用**三级**标题（测试流程里是五级），因为文档的二级标题已被 11 段占用。
- `param 参数` 与 `请求体参数` 同时非空会报错：前者按表单发送，后者按 JSON 发送，不能混用。
- `param 参数` 的编码方式、`file` 类型与上传文件路径见下一节。
- 骨架用 `node scripts/zapi.mjs new-doc <名称> [接口描述]` 生成，模板见 `templates/api-doc.md`。

### 表单与文件上传（param 参数）

`param 参数` 的编码方式由 `请求头参数` 里的 `Content-Type` 决定，不靠额外开关：

| Content-Type | 编码 | 说明 |
| - | - | - |
| `application/x-www-form-urlencoded` | urlencoded | 未声明 Content-Type 时的默认值 |
| `multipart/form-data` | multipart | 需要传文件时用；boundary 由脚本生成 |
| 其他（如 `application/json`） | 报错 | `param 参数只能配 application/x-www-form-urlencoded 或 multipart/form-data` |

- 未声明 `Content-Type` 但含 `file` 类型参数时，自动按 multipart 发送。
- `file` 类型：`参数类型` 写 `file`（也接受 `文件`、`upload`、`binary`），`参数示例` 写文件路径。
- 文件路径相对**声明该参数行的 Markdown 文件**解析（文档里的行相对文档，流程里的行相对流程），绝对路径原样使用；支持 `{param.xxx}` 模板。
- multipart 时脚本会删掉手写的 `Content-Type` 请求头，交给 fetch 生成带 boundary 的值——手写 boundary 会导致服务端解析失败。
- 文件不存在：`--check` 直接报错退出码 2（`param 参数「avatar」的文件不存在：<abs>`）；运行时读文件失败报步骤错误。
- 普通字段按文本字段发送，嵌套名 `a.b` 在 multipart 里保持原样（urlencoded 才展开成 `a[b]`）。

```markdown
## 请求头参数

| 参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例 |
| - | - | - | - | - |
| Content-Type | string | 是 | 声明 multipart | multipart/form-data |

## param 参数

| 参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例 |
| - | - | - | - | - |
| bizType | string | 是 | 业务类型 | avatar |
| avatar | file | 是 | 头像文件，路径相对本文档 | ../fixtures/avatar.txt |
```

### 在流程里引用并叠加

```markdown
### 1. 查询用户详情

> 查询用户详情-api-users-{id}-get.md

#### 断言

1. `assert response.body.data.email != null, 邮箱为空`

#### 后置操作

##### 1. 记录用户名
`response.body.data.name => param.userName`
```

- 引用写在三级标题与第一个四级标题之间，一行 `> 文件名.md`；一个步骤只能引用一个文档。
- 解析规则：`./x.md`、`../x.md` 相对流程文件；其余相对 `apiPath` 目录；绝对路径原样使用。
- 引用文档的步骤**不能再写** `url`——url 只能来自文档；`请求头参数`、`path 参数`、`query 参数`、`param 参数`、`请求体参数` 可以写，按参数名覆盖文档里的同名行。
- 覆盖语义：按参数名整行替换（类型、必填、描述、示例都取流程行）；文档有、流程没有的行原样保留；流程里文档没有的参数名追加到末尾；覆盖段写 `无` 表示不覆盖。不支持用覆盖段删除参数——要删就改文档。
- 覆盖行的 `参数示例` 里 `{变量}` 与 `file` 路径按声明该行的流程文件解析（不是文档所在目录）；`--check` 同样校验覆盖段的表头、类型、必填与 `file` 路径。
- 报告里被覆盖的步骤标题带「覆盖 N 项」，请求参数表里被覆盖/新增的参数名带「覆盖」「新增」徽标。
- 叠加顺序：文档自带断言在前、流程追加在后；前置/后置操作同样「文档在前、流程在后」。报告里每条断言/操作带「文档」「流程」来源徽标。
- 同名不冲突：断言与操作按顺序全部执行，不做去重或覆盖；要改文档里的断言就改文档，不要在流程里写一条相反的。
- 文档与流程都没有断言时，该步骤报错「至少写一条断言」。

### 校验与执行语义

- `--check`：解析流程、解析被引用的接口文档、校验 `config.json` 与 `apiPath` 目录存在、校验 `file` 类型参数指向的文件存在；输出多「接口文档：N 个引用」「上传文件：N 个」「覆盖参数：N 项」。不发请求。
- 真实 run：同上，再按文档组装请求（含 multipart）并执行叠加后的断言与前后置操作。
- 编码冲突（`param 参数` 配了非表单 Content-Type、`file` 参数没走 multipart、`请求体参数` 配了表单 Content-Type）属于运行期约束，`--check` 不拦，退出码 `1`。
- 报错文案与退出码（均为 `2`）：
  - 缺配置：`未找到 .zapi/config.json：引用接口文档前，请先在项目根目录创建该文件并声明 apiPath（示例：{"apiPath": "docs/apiCollects"}）`
  - `apiPath` 缺失：`接口集合配置缺少 apiPath：<config.json>（示例：…）`
  - 目录不存在：`接口集合目录不存在：<abs>（来自 <config.json> 的 apiPath）`
  - 文档不存在：`接口文档不存在：<abs>（引用自 <file> 第 N 行）`
  - 文档结构错误：`接口文档的二级标题必须依次为「…」` / `接口文档的二级标题顺序错误：第 N 个应为「…」`

## HTML 报告：步骤可展开/收起

- 每个步骤渲染成 `<details class="step step--passed|failed|skipped" id="step-N">`，标题行是 `<summary class="step-header">`：状态徽标、`章节 序号. 名称`、方法、URL、耗时；条件步骤显示「条件步骤」与「条件成立/不成立」，带分支的步骤显示「分支 2:true」，跳过步骤显示「跳过」徽标与原因。点击标题行展开/收起。
- 通过步骤默认收起，失败步骤带 `open` 默认展开；顶部工具栏有「全部展开 / 全部收起」，打印前自动全部展开、打印后恢复。
- 改样式只改 `templates/response.html`（`.step`、`.step-header`、`.toolbar` 与末尾脚本）；改步骤结构要同步 `scripts/lib/report.mjs` 的 `renderStep`，`<details>` 与 `<summary>` 必须成对，`{{STEPS}}` 占位符契约不变。
- 报告末尾内嵌一份结构化数据：`<script type="application/json" id="zapi-data">{{DATA}}</script>`，由 `report` 子命令读取；改报告字段时同步 `scripts/lib/report.mjs` 的 `buildReportData` 与 `scripts/lib/inspect.mjs`。`{{DATA}}` 占位符契约不变，旧报告没有它时 `report` 退回读 meta 标签并提示重新 run。
- 验证：跑 `examples/user-flow.md` 后打开报告，5 个步骤都能折叠；故意让一步失败，该步骤默认展开；`report examples/user-flow.md` 能列出断言通过数。

## 脚本用法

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

### new [path] [流程描述]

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

### new-doc [path|接口描述] [接口描述]

新增接口文档。`path` 不以 `.md` 结尾时自动补全；已存在时报错，`--force` 覆盖。

- 只写文件名（如 `添加用户-api-student-add-post`）且项目有 `.zapi/config.json` 时，落到 `apiPath` 目录；带目录的路径按给定位置创建。
- 给 `--url` 时位置参数全部当接口描述，文件名按「文件命名规范」推导，并预填 `url` 段：`new-doc "添加用户" --url /api/student/add --method POST` → `添加用户-api-student-add-post.md`；`--method` 省略时按 `GET`。
- 一级标题取接口描述，省略时用文件名。
- 生成后立即用 `parseApiDoc` 自校验，模板见 `templates/api-doc.md`。
- 没有 `.zapi/config.json` 时仍可创建，但会提示先声明 `apiPath`，否则流程引用不到；配置存在但缺 `apiPath` 时报错退出码 2。

### set [变量名] [变量值]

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

### run [path]

解析并执行，结果写入同级 `response/`。`--timeout` 默认 30000 ms；`--check` 只做静态校验不发请求；`--json` 输出机器可读摘要（`--check` 也可与 `--json` 组合，输出 `{ok, file, steps, ...}`）；`--persist-params` 把本次 `=> param.xxx` 赋值回写到公共参数 JSON 文件（默认不回写，`param` 只存在于内存）。

文本输出每步带「（断言 p/t）」，失败断言与失败操作各占一行，末尾汇总「断言：p/t 通过」；`--json` 的 `summary.assertions` 给总数，`steps[].assertions`、`steps[].failedOps`、`steps[].responseCode` 给明细。`--check` 的 `warnings` 列出断言写法告警（如 `.size` 恒真），文本输出以「提示：」开头，不阻断运行。

`--check` 只解析章节、表格、DSL 与公共参数文件，不检查方法/请求体冲突；`GET`/`HEAD` 带请求体在真实 run 时才会报 `GET 请求不能带请求体参数，请在 url 段首显式声明方法`，退出码 1。 用户说「`--check` 报了这个错」时，先按用户命令跑一遍确认；`--check` 通过就再 run 一次拿真实报错与退出码，不要编造 `--check` 的输出。

退出码：`0` 全部通过；`1` 有步骤失败；`2` 用法/解析/配置错误。

### results [path]

列出该 Markdown 文件在 `response/` 下的全部 HTML 报告（按时间倒序），显示文件名、生成时间、状态、断言通过数、大小。`--json` 输出机器可读列表。

`--prune` 删除旧报告，默认只保留最新 1 份；`--keep <n>` 指定保留份数（`0` 清空）。只删该流程同名前缀的报告，不动其他文件；`--keep` 必须与 `--prune` 同用，否则退出码 2。

### report [path]

读取 HTML 报告里内嵌的结构化数据，打印流程、生成时间、结果、断言通过数与每个步骤的断言明细，不必打开 HTML。`path` 可以是 Markdown 文件（读同级 `response/` 下最新报告）、`.html` 报告路径，或配合 `--file <文件名|路径>` 指定某一份。

- 默认只展开失败断言、失败操作与失败步骤的响应体；`--assertions` 展开全部断言，`--body` 展开全部响应体，`--full` 不截断响应体（默认 600 字符）。
- `--json` 输出报告内嵌的完整数据（`flow`、`summary`、`steps[].assertions` 等）。
- 退出码：报告全部通过为 `0`，存在失败步骤为 `1`，报告不存在/无法解析为 `2`。
- 旧版本生成的报告没有内嵌数据，会退回读 meta 标签并提示重新 run。

## 执行语义

- **不内置鉴权**：token、Cookie、签名都由测试文件在请求头/参数里声明；示例用后置操作把登录 token 写入 `param`。
- **默认超时 30 秒**：单次请求超时即该步骤失败，可用 `--timeout` 调整。
- **不自动重试**：失败就是失败，不重发请求。
- **顺序执行**：前置条件 → 测试流程，严格按序号；某步失败后继续执行后续步骤，便于一次看到全部问题。
- **条件分支**：步骤执行前先检查「所属条件分支」，任一引用不满足即跳过（不发请求、不执行断言）；条件步骤本身通过后，其结果才可供后续分支引用。
- **跳过不算失败**：退出码仍按失败步骤数决定；汇总里单列「跳过 N」，报告里跳过步骤默认收起。
- **后置操作在断言失败后仍执行**：请求失败或前置操作失败时不会执行；断言失败后仍会执行，所以 token 可能已写入 `param`，但该步骤仍是失败状态。
- **方法推断**：url 段首没写方法时，有请求体 → POST，否则 GET；报告里标「推断」。
- **GET/HEAD 不能带请求体**：运行期报错并终止该步骤，退出码 1；`--check` 不拦。
- **变量解析**：path 参数 → 步骤响应 / 公共参数；解析不到即「未定义」并终止该步骤。
- **响应对象**：`response.code`、`statusText`、`headers`、`body`（JSON 自动解析）、`rawBody`（原始文本）、`durationMs`。
- **DSL 按 JS 求值**：只运行可信的测试文件；表达式可访问 `response`、`request`、`param`，也可触达 Node 全局，不是沙箱。

## 响应结果落盘

- 目录：Markdown 文件同级的 `response/`（不存在时自动创建）。
- 文件名：`{测试文件名}-{yyyyMMddHHmmss}.html`，例如 `user-flow-20261109033212.html`。
- 每次 `run` 都会新增一份报告；同一秒内重复运行会追加 `-2`、`-3` 后缀，不覆盖历史结果。
- 删公共参数、改流程、复跑验证都会多出一份报告：跑完用 `results <path> --prune` 只留最新一份，或 `--keep N` 保留多份。
- 报告里的步骤默认折叠（失败步骤展开），顶部可一键全部展开/收起；打印时自动展开。
- 报告末尾内嵌 `<script type="application/json" id="zapi-data">` 结构化数据，`report` 子命令直接读它；HTML 样式改动不影响读取。
- HTML 模板：`templates/response.html`，渲染流程标题、每个接口的请求参数、响应头、响应体、断言与前置/后置操作结果。模板占位符见 `scripts/README.md`。

## 维护本 skill

- 改 `SKILL.md` 或 `scripts/README.md` 前先 read 该文件；是否报 `file has not been read` 取决于所用编辑工具。
- 改完同步：`SKILL.md` 的命令表、`scripts/README.md` 的命令表与模块表。
- 改配置项（`apiPath`/`autoTestPath`）：`scripts/lib/config.mjs` 的 `CONFIG_KEYS`、`CONFIG_KEY_HINTS` 与 `scripts/zapi.mjs` 的 `cmdSet` 同步改，并在 `scripts/test/regression.test.mjs` 补用例。
- 改接口文档命名规范：`scripts/lib/scaffold.mjs` 的 `apiDocFileName` 与 `new-doc` 的 `--url`/`--method` 同步改，并在 `scripts/test/regression.test.mjs` 补用例。
- 改报告步骤结构：`templates/response.html` 与 `scripts/lib/report.mjs` 的 `renderStep` 同步改，`<details>`/`<summary>` 成对；`{{STEPS}}` 占位符契约不变。
- 改报告数据字段：`scripts/lib/report.mjs` 的 `buildReportData` 与 `scripts/lib/inspect.mjs` 的 `formatReportText` 同步改；`{{DATA}}` 占位符契约不变。
- 改条件步骤：`scripts/lib/parser.mjs` 的 `parseBranch`/`parseConditions`/`validateBranches`、`scripts/lib/runner.mjs` 的 `evaluateBranch`/`runConditionStep`、`scripts/lib/report.mjs` 的 `renderConditions` 与 `buildReportData` 的 `kind`/`branch`/`conditionResult`/`skippedReason` 同步改；`examples/conditional-flow.md` 与回归用例覆盖 true/false/跳过。
- 改完先用 `examples/mock-server.mjs` + `examples/user-flow.md` 回归（应 5/5 通过），再跑 `node --test scripts/test/regression.test.mjs`，最后跑真实流程。

## 常见错误

| 报错 | 处理 |
| - | - |
| 二级标题必须依次为… | 补齐或调整三个二级标题 |
| 三级标题必须带序号 | 改成 `### 1. 名称`，从 1 连续递增 |
| 表头必须是… | 参数表表头固定五列 |
| 未定义：{x} | 在 params.json 或前序步骤后置操作里补上 x |
| 前置条件循环引用 | 检查 `> ./x.md` 的引用链 |
| 未找到 .zapi/config.json | 在项目根目录建 `.zapi/config.json`，写 `{"apiPath": "docs/apiCollects"}`；`apiPath` 相对该文件所在目录 |
| 接口集合配置缺少 apiPath | 配置存在但没写 `apiPath`；用 `set apiPath "docs/apiCollects"` 补上 |
| 未知配置项：x | `set` 只支持 `apiPath`、`autoTestPath`；检查拼写，不带参数可列出当前配置 |
| new 需要目标路径 | 未设置 `autoTestPath` 时 `new` 必须带 path；先 `set autoTestPath "tests/api"`，或写成 `new <path> "1. ..."` |
| 接口集合目录不存在 | `apiPath` 指向的目录没建；先 `mkdir -p` 再放接口文档 |
| 接口文档不存在 | 引用名相对 `apiPath` 解析；本地临时文档用 `> ./x.md` 相对流程文件 |
| 引用接口文档的步骤不能再声明「url」 | url 只能来自文档；参数段可按参数名覆盖，`断言`/`前置操作`/`后置操作` 可叠加 |
| 接口文档的二级标题必须依次为… | 11 段缺段/多段/顺序错；用 `new-doc` 重新生成骨架再填 |
| 接口文档文件名不符合规范 | 按 `[接口描述]-[接口路径(/→-)]-[接口请求方式].md` 重命名（如 `添加用户-api-student-add-post.md`），并同步流程里的 `> 文件名.md` 引用 |
| 「param 参数」与「请求体参数」不能同时使用 | 表单接口只写 `param 参数`，JSON 接口只写 `请求体参数` |
| `GET 请求不能带请求体参数，请在 url 段首显式声明方法` | 运行期错误（退出码 1，`--check` 不拦）：在 url 段首显式声明 POST/PUT/PATCH，或删掉请求体参数；不要把 body 改成 query |
| 用户说「xxx 没写入 param.json」 | 先按「排查：xxx 没写入 param.json」判断是脚本不回写还是流程写错，别直接改流程 |
| 输出「公共参数未回写」 | 后置赋值没成功（表达式报错或求值为 undefined），不是开关没生效；看报告里该后置操作的错误 |
| 断言全过但结果明显不对 | 检查 `.size`（数组没有该属性，断言恒真）、19 位 Long 精度、正则 `{n}` 量词；见「断言空过与精度」 |
| 条件步骤不能引用接口文档 | 条件步骤只做判断，不发请求；要发请求请写成接口步骤 |
| 接口步骤不能写「条件」 | 「条件」只属于条件步骤；接口步骤的断言写在「断言」段 |
| 「所属条件分支」只能引用前面的条件步骤 | 引用序号必须小于当前步骤，且目标必须是条件步骤 |
| 条件步骤 N 未执行（被跳过或执行失败） | 被引用的条件步骤本身被跳过了；给条件步骤也加上相同的「所属条件分支」，或调整分支 |
| 「条件」只做判断，不能使用 => 赋值 | 条件里不能写 `=> param.xxx`；要赋值请放到接口步骤的后置操作 |
| 提示：断言「…」使用了 .size | `--check` 的写法告警：数组没有 `.size`，断言可能恒真；改成 `.length` 后重跑 |
| report 报告不存在 | 先 `run` 生成报告，或用 `--file` 指定 `response/` 下的文件名 |
| 报告由旧版本生成 | 旧报告没有内嵌数据，只能读 meta 摘要；重新 `run` 生成新报告 |
| 用户说「删掉没用的公共参数」 | 先 grep `{x}`、`param.x`、`=> param.x` 三种引用，再删键并同步改流程；只删 param.json 会「未定义」或被 `--persist-params` 写回 |
| edit 报 file has not been read | 先 read 该文件再改；该报错取决于编辑工具，不是通用规则；改完同步命令表 |

## 验证清单

- [ ] `node scripts/zapi.mjs run examples/user-flow.md` 退出码 0。
- [ ] `node scripts/zapi.mjs run examples/api-flow.md --check` 退出码 0，输出含「接口文档：4 个引用」「覆盖参数：2 项」。
- [ ] `node scripts/zapi.mjs run examples/api-flow.md` 退出码 0（4 个测试流程步骤全过，含前置流程共 5/5），报告里步骤标题带「文档：<接口描述>」，被覆盖的步骤带「覆盖 N 项」，断言/操作带「文档」「流程」来源徽标。
- [ ] `examples/response/` 下生成 `user-flow-{yyyyMMddHHmmss}.html`。
- [ ] 报告包含流程标题、请求参数、响应头、响应体。
- [ ] 报告里每个步骤是 `<details class="step">`，点击标题可展开/收起；失败步骤默认展开；「全部展开/全部收起」可用。
- [ ] `results examples/user-flow.md` 能列出该报告；`results examples/user-flow.md --prune` 只保留最新一份。
- [ ] `report examples/user-flow.md` 输出 5 个步骤与「断言：14/14 通过」，退出码 0。
- [ ] `node scripts/zapi.mjs run examples/conditional-flow.md` 退出码 0，输出「6 通过 / 0 失败 / 2 跳过 / 共 8」，第 3、7 步显示跳过原因。
- [ ] `node scripts/zapi.mjs run examples/conditional-flow.md --check` 输出「条件步骤：2 个（条件分支引用 7 处）」。
- [ ] `node --test scripts/test/regression.test.mjs` 全部通过。
- [ ] `node scripts/zapi.mjs set autoTestPath "tests/api"` 写入配置；`set` 能列出 `apiPath`、`autoTestPath` 两项。
- [ ] `new-doc "添加用户" --url /api/student/add --method POST` 在 `apiPath` 下生成 `添加用户-api-student-add-post.md`，`url` 段为 `POST {baseUrl}/api/student/add`。
- [ ] 设置 `autoTestPath` 后 `new "1. 登录 POST /api/auth/login"` 在 `tests/api/` 下生成 `登录.md`；未设置时同样命令退出码 2 并提示先 `set autoTestPath`。
- [ ] `run examples/user-flow.md --persist-params` 输出「公共参数已回写」并列出 `token`、`lastOrderId`；验证完把 `examples/params.json` 恢复原样。
- [ ] 缺章节、缺接口、未定义变量、序号错误都能给出带行号的明确报错。
- [ ] GET 带请求体的流程：`--check` 退出码 0，真实 run 退出码 1 并给出上述报错文案。
