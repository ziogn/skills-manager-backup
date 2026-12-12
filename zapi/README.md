# zapi

把 Markdown 写的接口测试流程跑成真实 HTTP 请求，并生成可归档的 HTML 报告。

- **零依赖**：Node.js ≥ 18.17，不需要 `npm install`
- **断言与变量**：断言是 JS 表达式，`=> param.xxx` 可把 token 写进公共参数供后续步骤引用
- **条件分支**：按前序步骤的结果走 `true` / `false`，不满足的步骤标记「跳过」
- **接口复用**：一个接口一份文档，多个流程引用同一份定义，接口变更只改一处

面向 Agent 的完整规范在 [`SKILL.md`](SKILL.md)；这份 README 只讲怎么用。

## 安装

把整个 `zapi/` 放进 Agent 的技能目录（目录名保持 `zapi`，里面直接有 `SKILL.md`）：

```bash
cp -r zapi ~/.claude/skills/zapi          # Claude Code（用户级）
cp -r zapi your-repo/.claude/skills/zapi  # 只给某个项目使用
```

不装也能用：直接 `node <path>/zapi/scripts/zapi.mjs <子命令>`。

## 30 秒跑通

```bash
cd zapi

# 终端 A：启动本地 mock
node examples/mock-server.mjs

# 终端 B：跑示例流程
node scripts/zapi.mjs run examples/user-flow.md
# 步骤：5 通过 / 0 失败 / 共 5
# 断言：14/14 通过

# 不开浏览器，直接看断言明细
node scripts/zapi.mjs report examples/user-flow.md
```

报告在 `examples/response/`，用浏览器打开即可。

## 常用指令

装好后直接对 Agent 说；`/zapi` 唤醒技能，后面跟要做的事：

| 想做什么 | 对 Agent 说 | 等价命令 |
| - | - | - |
| 新建测试流程 | `/zapi new tests/api/login.md "1. 登录 POST /api/auth/login"` | `zapi new ...` |
| 新建接口文档 | `/zapi new-doc 添加用户 POST /api/student/add` | `zapi new-doc ...` |
| 设置目录 | `/zapi set apiPath docs/apiCollects` | `zapi set ...` |
| 静态检查 | `/zapi check tests/api/user-flow.md` | `zapi run ... --check` |
| 跑流程 | `/zapi run tests/api/user-flow.md` | `zapi run ...` |
| 看断言结果 | `/zapi report tests/api/user-flow.md` | `zapi report ...` |
| 清理旧报告 | `/zapi results tests/api/user-flow.md --prune` | `zapi results ... --prune` |

命令行里把 `zapi` 换成 `node scripts/zapi.mjs`（在 `zapi/` 内）或 `node ~/skills/zapi/scripts/zapi.mjs`（装到别处）。

`new` 与 `new-doc` 的区别：`new` 生成流程骨架（先写「1. 登录 POST /api/auth/login」这种列表，再补断言）；`new-doc` 生成单个接口的 11 段文档，供多个流程引用。设置 `autoTestPath` 后 `new` 可以省略路径。

## 一份最小流程

同目录两个文件：`params.json` 与 `demo-flow.md`。`baseUrl` 指向上面的本地 mock，换成自己的服务即可。

```json
{
  "baseUrl": "http://127.0.0.1:8787"
}
```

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

1. `assert response.code == 200, HTTP 异常`
2. `assert response.body.data.status == 'UP', 服务未就绪`
```

```bash
node scripts/zapi.mjs run demo-flow.md --check   # 只解析，不发请求
node scripts/zapi.mjs run demo-flow.md           # → response/demo-flow-<时间戳>.html
```

写流程的几条固定规则（完整版见 [`SKILL.md`](SKILL.md)）：

- 一级标题与文件名同名；三个二级标题固定：公共参数声明 / 前置条件 / 测试流程
- 步骤标题带序号；四级标题按 `url` → `请求头参数` → `path 参数` → `query 参数` → `param 参数` → `请求体参数` → `断言` → `前置操作` → `后置操作` 排序
- 复用登录态：`## 前置条件` 里写 `> ./login-flow.md`，后续步骤用 `{token}`
- 条件分支：条件步骤只写 `条件`，后续步骤写 `所属条件分支`（如 `2:true`）

## 报告

- 位置：流程同级的 `response/`，文件名 `{流程名}-{时间戳}.html`
- 每次 `run` 新增一份；`results --prune` 只留最新，`--keep N` 保留多份
- `report` 读报告内嵌的数据，`--assertions` / `--body` / `--full` 展开全部断言 / 响应体 / 不截断
- 退出码：0 全部通过 / 1 有步骤失败 / 2 用法、解析或配置错误

## 注意

- **断言不是沙箱**：DSL 按 JS 求值，能触达 Node 全局，只运行可信的流程文件
- **GET/HEAD 不能带请求体**：运行期报错；`--check` 不检查这类运行期约束
- **数组用 `.length`**：`.size` 永远是 `undefined`，断言会恒真
- **大整数保精度**：19 位雪花 ID 不会被舍入，比较用 `String(...)`
- **默认 30 秒超时、不重试**；某步失败后继续执行后续步骤

## 更多

- [`SKILL.md`](SKILL.md)：完整流程规范、断言 DSL、接口集合、报告结构与维护约定
- [`references/cli.md`](references/cli.md)：每个子命令的完整行为、边界与退出码
- [`references/troubleshooting.md`](references/troubleshooting.md)：报错文案 → 处理办法
- [`scripts/README.md`](scripts/README.md)：模块职责、模板占位符、如何扩展
- [`examples/`](examples/)：mock、示例流程、接口文档
