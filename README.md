# ziogn-skills · Skills Manager 备份库

作者用 [Skills Manager](https://github.com/xingkongliang/skills-manager) 管理的 AI Agent 技能库的 Git 备份，共 **4 个 skill**。每个 skill 都是一个含 `SKILL.md` 的独立目录，可以整目录复制给 Agent 使用。

> **优先适配 DeepSeek Harness（DSH）**：加载方式、目录约定与触发描述都以 DSH 为第一目标；Claude Code、Codex、Copilot 等其它 Agent 共用同一份内容，详见「[优先适配 DSH](#优先适配-dsh)」。

> 只是路过？直接看「[收录的 Skill](#收录的-skill)」，再按「[三分钟上手](#三分钟上手)」挑一个 `cp -r` 走即可；`zapi/` 还能当场跑通示例。

## 这是什么

- **备份对象**：Skills Manager 的中央技能库（`~/.skills-manager/skills`），以及它的元数据（skill id、来源、标签、预设）。
- **备份方式**：Skills Manager 的 Git 备份。历史里既有自动生成的 `auto backup` 提交，也有带具体说明的人工提交；快照 tag 形如 `sm-v-20261119-190341-659cf14`。
- **来源库现状**：4 个 skill、1 个预设（Default）。作者本机把它们部署到了 7 个 Agent（含 DSH），但**部署关系不随备份提交**——克隆下来只有技能内容本身。
- **边界**：不是可安装的 npm 包，没有服务端、构建脚本或 CI。除 `zapi/` 外，其余都是纯 Markdown 资料。

## 优先适配 DSH

本仓库的 skill 以 **DeepSeek Harness（DSH）** 为第一适配目标：skill 的目录、frontmatter 与触发描述先按 DSH 的规范维护，加载问题也先在 DSH 上复现和验证。其它 Agent 复用同一份 `SKILL.md`，不单独维护分支。

在 DSH 里，一个 skill 就是一个含 `SKILL.md` 的目录：frontmatter 的 `name` 是它在 DSH 里的名字，`description` 决定它何时被 `skill` 工具加载。

| 位置 | 路径 | Skills Manager 的 Agent 键 |
| --- | --- | --- |
| 用户级（所有 DSH 会话） | `~/.dsh/skills/<skill>/` | `deepseek_harness` |
| 项目级（单个仓库） | `<repo>/.dsh/skills/<skill>/` | 同上（`projects deploy`） |

DSH 也读多 Agent 共享的 `~/.agents/skills` 与 `<repo>/.agents/skills`，但同名时 `.dsh` 的 skill 优先。

要点：

- **开箱即用**：不需要构建、打包或格式转换。目录复制到位后 DSH 会自己发现（它监听技能目录），skill 随即出现在可用列表里。
- **以 frontmatter 为准**：DSH 按 `SKILL.md` 的 `name` 识别 skill，目录名不必相同（作者本机的 `~/.dsh/skills/fuioupay-pay-skill-main/` 在 DSH 里就是 `fuioupay-pay-skill`）；仍建议保持一致，方便其它 Agent。
- **描述决定触发**：`description` 写清「什么时候用」，DSH 才会在该场景加载它。本仓库 4 个 skill 的描述都按这个原则写。
- **优先验证**：改了 skill 先在 DSH 里确认加载（必要时新开会话，问一句「你有哪些 skills」），再回归其它 Agent。

## 收录的 Skill

| 目录 | 干什么 | 什么时候会用到 | 依赖 |
| --- | --- | --- | --- |
| [build-goal-prompt](build-goal-prompt/SKILL.md) | 把需求填进五段式 goal 模板，产出可直接复制的提示词 | 让 AI 动手前先对齐目标与验收标准 | 无 |
| [fuioupay-pay-skill](fuioupay-pay-skill/SKILL.md) | 富友支付 15 个接口的对接资料 | 接入富友支付、排查签名/编码问题 | 无 |
| [zapi](zapi/SKILL.md) | 把 Markdown 接口测试流程执行成 HTML 响应报告 | 跑接口回归、留档响应、沉淀接口文档 | Node.js ≥ 18.17，零第三方包 |
| [manage-skills](manage-skills/SKILL.md) | `skills-manager-cli` 的操作手册 | 安装/部署/更新技能、管理预设与项目 | 需安装 Skills Manager |

### build-goal-prompt — 需求 → goal 提示词

入口：[SKILL.md](build-goal-prompt/SKILL.md)

把一段需求填进固定的五段模板——`Context` / `Request` / `Output format` / `Constraints` / `Pause policy`，输出一份可以直接复制给下一个 AI 的完整提示词。它只产出提示词，不执行任务。

- 适合：把口头需求整理成可转交的任务书；在让 Agent 长时间执行前，先把范围、验收标准和约束写清楚。
- 特点：五段各有硬约束（Context 三句话各管一件事、Request 只保留一个主动作、Constraints 每条都能指出违反长什么样），并带自检清单和三个完整示例；产出要写多个文件时，提示词里会声明用多个子代理并行写，并给出分组与文件归属。
- 风格：中文、白话（说人话，术语首次出现加一句解释），对「占位符没替换」「编造业务数字」「长句绕」等失败形态有明确检查项。

### fuioupay-pay-skill — 富友支付对接资料

入口：[SKILL.md](fuioupay-pay-skill/SKILL.md) · 完整目录：[SUMMARY.md](fuioupay-pay-skill/SUMMARY.md)

覆盖富友支付 15 个接口（条码支付、主扫统一下单、JSAPI、订单/退款查询、退款、撤销、关闭、委托代扣等），另附签名与编码详解、错误码对照、Node.js 与前端调用示例。

关键规则速记：

| 规则 | 说明 |
| --- | --- |
| 金额单位 | **分**，不带小数点 |
| 回调返回 | 成功返回数字 `1` |
| 新商户限制 | 开通后 **15 分钟** 才能交易 |
| 订单查询 | 只能查 **3 天内** 订单 |
| 签名 | RSA 1024 + MD5WithRSA，GBK 编码 |
| 编码 | 中文需两次 GBK URL encode |

> 这是资料整理，不是 SDK。生产接入前请以富友官方文档与当前接口版本为准，示例代码不要直接当作生产实现。

### zapi — Markdown 接口测试 → HTML 响应报告

入口：[SKILL.md](zapi/SKILL.md) · 上手说明：[README.md](zapi/README.md) · 脚本细节：[scripts/README.md](zapi/scripts/README.md) · 命令详解：[references/cli.md](zapi/references/cli.md)

写一份按固定章节组织的 Markdown 流程（公共参数 / 前置条件 / 测试流程），每步声明 url、请求头、参数、断言与前后置操作；`run` 真实发请求，`report` 直接读断言明细，同时生成左侧步骤列表 + 右侧详情的主从式 HTML 报告（默认选中第一个失败步骤）。

- **条件步骤与分支**：按前序步骤的结果走 `true` / `false` 分支，不满足的步骤标记「跳过」，不计入失败。示例见 [conditional-flow.md](zapi/examples/conditional-flow.md)。
- **接口集合**：一个接口一份 11 段文档，多个流程引用同一份定义并叠加断言；参数可按名称覆盖，接口变更只改一处。
- **表单与文件上传**：`param 参数` 按 `Content-Type` 自动走 urlencoded 或 multipart，`file` 类型读本地文件。
- **保精度**：19 位 Long / 雪花 ID 在请求体、响应体、模板回传和报告数据里都不会被 JS 舍入。
- **静态校验**：`run --check` 不发请求，先查结构、文档引用、上传文件路径，并对 `.size` 恒真、`{N.response...}` 越界等写法给出告警。
- **报告可读**：每份报告内嵌结构化 JSON，`report` 子命令无需打开浏览器即可核对断言通过数。

实现是零第三方依赖的 Node.js CLI（`new` / `new-doc` / `set` / `run` / `results` / `report`），自带本地 mock、示例流程和 62 个回归用例。

### manage-skills — 技能库操作手册

入口：[SKILL.md](manage-skills/SKILL.md)

`skills-manager-cli` 的完整操作说明：安装、搜索、更新、删除、按 Agent 部署/撤销部署、预设管理、项目级部署、`adopt` 已有技能、标签整理与健康检查。

- 强调安全默认值：批量操作先 `--dry-run`，遇到 `TARGET_CONFLICT` / `held_back_removals` 只报告不代删，绝不擅自加 `--force`。
- 来源：收录自上游 [xingkongliang/skills-manager](https://github.com/xingkongliang/skills-manager)，不是本仓库原创。

## 三分钟上手

### 方式一：直接复制给 DSH（推荐）

skill 就是普通目录，DSH 直接读。把整个目录放进 DSH 的技能目录即可；目录名建议与 `SKILL.md` 里的 `name` 保持一致。

```bash
git clone https://github.com/ziogn/ziogn-skills.git
cd ziogn-skills

# 用户级：所有 DSH 会话可见
mkdir -p ~/.dsh/skills
cp -r zapi ~/.dsh/skills/zapi

# 项目级：只在某个仓库里可见
mkdir -p your-repo/.dsh/skills
cp -r zapi your-repo/.dsh/skills/zapi
```

换个目录就能给别的 Agent 用：

```bash
# 例：Claude Code 的用户级技能目录
mkdir -p ~/.claude/skills
cp -r zapi ~/.claude/skills/zapi

# 例：只给某个项目使用
mkdir -p your-repo/.claude/skills
cp -r zapi your-repo/.claude/skills/zapi
```

备份里出现过的项目级目录（仅作路径参考，克隆后并不存在这些空目录）：

| Skills Manager 里的 Agent 键 | 项目级目录 |
| --- | --- |
| `deepseek_harness` | `.dsh/skills` |
| `claude_code` | `.claude/skills` |
| `codex` | `.codex/skills` |
| `command_code` | `.commandcode/skills` |
| `github_copilot` | `.copilot/skills` |
| `opencode` | `.opencode/skills` |
| `qwen_code` | `.qwen/skills` |

各 Agent 的用户级（全局）目录并不相同，例如 DSH 是 `~/.dsh/skills`、Claude Code 是 `~/.claude/skills`，其余以对应 Agent 的文档为准。复制后确认加载：问一句「你有哪些 skills」，必要时新开会话；没加载时先检查目录里是否**直接**有 `SKILL.md`（而不是多套了一层目录）。

### 方式二：用 Skills Manager 克隆/恢复

如果你也用 Skills Manager（桌面端或 CLI），可以把本仓库当作 Git 备份源：

```bash
# 先试到一个空目录，确认不会覆盖本机已有技能
skills-manager-cli --skills-root /tmp/sm-test git clone https://github.com/ziogn/ziogn-skills.git

# 正式恢复时用默认技能库；git versions 列出可用快照 tag
skills-manager-cli git versions
skills-manager-cli git restore <tag>
```

这些命令会写入你本机的技能库，执行前请确认没有需要保留的同名技能。命令全集见 `skills-manager-cli git --help`。

恢复后想把某个 skill 部署给 DSH，用 Agent 键 `deepseek_harness`（目录 `~/.dsh/skills`）：

```bash
skills-manager-cli skills deploy zapi --agent deepseek_harness
```

### 方式三：跑通 zapi 示例

这是仓库里唯一需要运行环境的部分：Node.js ≥ 18.17，零第三方依赖。

```bash
cd zapi

# 终端 A：本地 mock，监听 127.0.0.1:8787，不连任何真实系统
node examples/mock-server.mjs

# 终端 B：跑示例流程，应输出「5 通过 / 14/14 断言」
node scripts/zapi.mjs run examples/user-flow.md
node scripts/zapi.mjs report examples/user-flow.md

# 条件步骤示例：6 通过 / 2 跳过
node scripts/zapi.mjs run examples/conditional-flow.md

# 回归测试：62 个用例
node --test scripts/test/regression.test.mjs
```

报告落在 `zapi/examples/response/`（已 gitignore）。改完脚本或模板后的完整验证清单见 [references/checklist.md](zapi/references/checklist.md)。

## 仓库结构

```text
.
├── build-goal-prompt/          # skill：需求 → goal 提示词模板
│   └── SKILL.md
├── fuioupay-pay-skill/         # skill：富友支付对接资料
│   ├── SKILL.md
│   ├── SUMMARY.md              # 全量目录
│   ├── docs/                   # 概述、错误码、15 个接口文档
│   ├── guide/                  # 快速开始、签名、编码、排错、接口地址
│   ├── references/             # 通用参数、签名规则
│   └── examples/               # Node.js 与前端示例
├── manage-skills/              # skill：skills-manager-cli 手册
│   └── SKILL.md
├── zapi/                       # skill：Markdown 接口测试 → HTML 报告
│   ├── SKILL.md
│   ├── README.md               # 面向使用者的上手说明
│   ├── .zapi/config.json       # 接口文档目录等项目配置
│   ├── scripts/                # CLI、lib/ 与 test/
│   ├── templates/              # 流程、接口文档、HTML 报告模板
│   ├── examples/               # mock server、示例流程、接口集合
│   └── references/             # CLI、排错、验证清单
├── .skills-manager/            # Skills Manager 备份元数据（勿手改）
│   ├── protocol.json
│   ├── schema.json
│   ├── skills/                 # 每个 skill 的 id、来源、标签
│   ├── scenarios/              # 预设（旧称 scenario）
│   └── scenario-skills/        # 预设成员关系
└── .gitignore
```

## 数据与安全

- 仓库里没有生产凭据：zapi 示例参数指向本地 mock（`127.0.0.1:8787`），账号是 `demo`；fuioupay 文档是公开接口资料。
- `.gitignore` 排除了 `.mnemon/`（作者本地记忆）、`zapi/examples/response/`（报告产物）以及锁文件，这些内容不会出现在备份里。
- zapi 的断言 DSL 按 JS 求值，可触达 Node 全局，**不是沙箱**：只运行你信任的测试流程，不要执行来源不明的 `.md` 流程。
- 把 skill 复制给 Agent，等于让它读取并使用该目录的说明文本；涉及支付、生产环境或凭据的操作，请先自行审阅内容。

## 许可与归属

- 本仓库**未附 LICENSE**，默认保留所有权利。如需转载、二次分发或商用，请先联系作者（GitHub [@ziogn](https://github.com/ziogn)）。
- `manage-skills/` 收录自 [xingkongliang/skills-manager](https://github.com/xingkongliang/skills-manager)，遵循原仓库的许可。
- 富友支付相关的接口名称与文档版权归富友所有；本仓库只做对接资料整理，不代表官方。

## 常见问题

**复制到 DSH 后没识别这个 skill？**

按顺序检查三件事：

1. `SKILL.md` 就在你复制过去的那层目录里，没有多套一层。
2. frontmatter 的 `name` / `description` 完整——DSH 按 `name` 识别 skill，缺失会导致加载异常。
3. DSH 会监听技能目录，正常不用重启；仍没出现时，重开一个会话再确认。

**为什么说优先适配 DSH？**

维护和验证都以 DSH 为主：目录约定、frontmatter 和触发描述先按 DSH 校准，问题也先在 DSH 上复现。其它 Agent 共用同一份 `SKILL.md`，通常也能直接加载，只是没有 DSH 那样的优先验证。

**为什么仓库里没有 `.dsh/skills`、`.claude/skills` 这些目录？**

部署关系属于本机状态，不随备份提交。克隆后没有这些目录是正常的，按「方式一」自己复制即可。

**能只拿其中一个 skill 吗？**

可以。除 `zapi/` 需要 Node 外，其余都是纯 Markdown，单独复制走就能用。

**为什么历史里有 `auto backup` 提交？**

那是 Skills Manager 自动生成的备份提交；带 `zapi: ...` 之类说明的是人工改动。

**zapi 生成的 HTML 报告要提交吗？**

不需要，`zapi/examples/response/` 已在 `.gitignore` 里；报告用于本地核对与归档。

## 维护说明

- 维护顺序是 **DSH 优先**：skill 的加载与触发先在 DSH 验证（用户级 `~/.dsh/skills`、项目级 `.dsh/skills`），再回归其它 Agent。
- 技能的增删改在 Skills Manager 里完成，不要手改 `.skills-manager/` 元数据——那会让本地库与备份不一致。
- 改 `zapi/` 后至少跑一遍 `node --test scripts/test/regression.test.mjs` 和 `examples/` 下的流程；维护清单见 [zapi/references/checklist.md](zapi/references/checklist.md)。
- 发现文档错误、想借用某个 skill，或者想让它支持更多 Agent，开 issue 即可；请勿在 issue 或提交里粘贴真实密钥与生产地址。
