---
name: build-goal-prompt
description: 把一段需求填进固定 goal 模板（Context / Request / Output format / Constraints / Pause policy），产出可直接复制的完整提示词；用户说「帮我写个 goal」「套一下 goal 模板」「把需求整理成目标提示词」「写个 goal prompt」，或用 /build-goal-prompt 丢来一段需求时使用，第一条回复永远只有提示词代码块，请求要求落地时再以该提示词为范围执行并四段汇报。
---

# build-goal-prompt：需求 → goal 提示词

本 skill 的产出是 goal 提示词：第一条回复永远只有提示词代码块，不直接动手。请求要求落地时，先出提示词，再以它为范围执行（见「单意图还是双意图」）。填模板前先把契约条目、原型/PRD、旧实现取证到 file:line；取不到就写「未获取」，不凭记忆补。

## 输出契约

- 第一条回复只有一个 text 代码块；正文含三反引号时改用四反引号。块外零文字：不解释、不总结、不自检、不问「还需要吗」、不贴文件链接、不写执行汇报。
- 五个标题原样保留、顺序不变：Context、Request、Output format、Constraints、Pause policy。
- 正文语言跟随用户，标题保持英文。
- 方括号占位符必须全部替换；残留 `[大任务]`、`[具体结构]` 视为失败。
- 用户要求修改时整份重出，不写 diff、不说明改了什么；用户自带模板或段落顺序时按用户的填。
- 取证是静默的：读文件、grep、curl 落盘都在工具调用里做，回复本体仍是那一个代码块。单意图时证据只用来定 Constraints 与 Output format 的具体值；双意图时另按第 5 条进执行汇报。

## 单意图还是双意图

| 请求形态 | 处理 |
| --- | --- |
| 明说「只出提示词」「先不要动代码」「只整理成提示词」 | 单意图：代码块结束即停 |
| 只有「帮我写个 goal」+ 需求描述，没有动作要求 | 单意图 |
| `/build-goal-prompt` + 任务描述（扫描 / 对比 / 重生成 / 执行掉 / 核对一遍 / 并实现 / 落地 / 照着做） | 双意图：先出提示词，再执行 |
| 需求本身是执行类（改代码、跑迁移、回写文档、重生成报告） | 双意图 |

双意图顺序固定，不可颠倒、不可省步：

1. 先按输出契约完整出五段提示词，单代码块，块外零文字；不因为后面要自己执行就缩短或改成口语。
2. 提示词按「交给下一个 AI」的粒度写：模块、约束、验收都是对执行者的要求，实现细节留在执行阶段。
3. 出完后把代码块全文原样当目标（goal objective 或等效机制），不换成自己重写的简版。
4. 只做提示词 Request 与 Output format 内的事，不扩大到无关模块；发现提示词有缺口，先在汇报里指出再说明补了什么。
5. 落地后单独四段汇报，不复述提示词全文：① 改动文件与 类#方法，附取证 file:line；② 每处为什么这么改；③ 实际验证命令与 EXIT 码；④ 未验证项及原因。执行阶段失败的工具调用（浏览器未连接、接口返回 HTML 外壳、命令语法报错、文件未 read 就被 edit）逐条列出，并写明改用的替代取证路径。
6. 最终状态与提示词对得上；做不到的写「未验证」，不用「已完成」盖过去。工作区本来有未提交改动时，说明只提交了本次相关文件、既有改动未提交，并列出未处理项。
7. 外部文档回写按「飞书 docx 回写」小节分阶段做，不一把梭。

## 填模板前先取证

1. **契约条目**：先 `ls -d .scratch/contract-dump* | sort -V | tail -3` 挑实际存在的最新一册，不沿用上一轮册号。
   - Markdown dump 按 `### <n>.` 取块：先 `grep -n '^### ' <册>.txt` 列标题，再 `sed -n '<起>,<止>p'`；`grep -n '^12\.'` 在 `### 12.` 上必然空命中，空输出不等于条目不存在。
   - `contract-dumpNN/entries.json` 顶层是按册号分键的对象：先 `Object.keys(e)`，再 `e["05"].find(x => x.no === 53)`；当数组用会抛 TypeError。每条含 `book/no/method/path/name/inRows/outRows/blockId`。
   - 有 block JSON 时用 `.scratch/feishu-sync/lib-docx.mjs` 的 `allBlocks` / `index` / `plain` / `rowTexts` 定位；表格单元格文本在 `block_type: 32` 的块里，不在顶层列表，`index` 返回 -1 时沿 `parent_id` 上溯（32 → 31 表格 → 顶层），再向前找最近的标题块（`block_type: 5`）。
   - 册内条数按标题块计数，不等于最大编号：05 册 46 条编号到 52，04 册 50 条编号到 51；新增编号 = 最大编号 + 1。
   - 记下条目标题块 ID、条目头各行（用途 / PRD项目id / PRD页面编号 / 认证 / 所属服务 / 更新时间）与表格行列数；「更新时间」是条目头第 6 行元信息（`yyyy-MM-dd`），不是出参字段。新条目排版照总览 §2.6 或同册已替换条目（如 04#4）。
2. **同型变更文档**：`ls docs | grep -i contract`、`ls .scratch/feishu-sync/apply-*.mjs`；交付形态与脚本范式沿用 `docs/cashier-contract-<册>-<条>-<slug>-<YYYYMMDD>.md`，不另起一套。
3. **原型 / PRD**：先 curl 落盘再读，`curl -sS -m 30 -w '%{http_code} %{size_download}\n' -o .scratch/<slug>/aipd/<page>.html 'https://aipd.laoganbu.cn/projects/<project>/pages/<path>/index.html'`，留 `Last-Modified` 作版本证据。project 前缀逐个探（如 `script-platform` 与 `script-platform-admin`）：600 字节左右的 `index.html` 是 SPA 外壳，>20KB 才是真实页面，汇报里写明哪个是外壳、哪个是页面。路由取自静态 `projects.json` 或 `.scratch/**/routes.json`，不把 `/api/projects/<project>/routes` 返回的 HTML 当数据。PRD 原文取 `/projects/<project>/prd/source/<slug>.md` 的落盘副本，带 `Last-Modified` 或等效版本标记。小写命中 0 就换大写再试。
4. **旧实现落点**：`grep -rn '<旧路径或方法名>' modules common scripts docs --include='*.java' --include='*.mjs'` 拿类与行号。核对「实现路由是否都在契约表内」时，比对前把 `{xxx}` 统一成 `{}`（契约 `{userPhone}` 与代码 `{phone}` 是同一条），并拼上 Controller 类级 `@RequestMapping` 前缀；不做这两步会把契约内路由误判成契约外。改文件前必须先 read；edit 未命中（`old_string was not found`）不要重试同一串，先 `grep -n '<标记>' <file>` 读真实行文本，确认反引号转义、全角/半角、换行差异，再用不含转义字符的短片段重试；`file changed since it was read` 或 `old_string and new_string must differ` 同样先 read/grep 再重试，不叠补丁。
5. **构建与测试工具**：`which java mvn mvnd`；不在 PATH 就 `ls ~/.sdkman/candidates/java`、`ls ~/.sdkman/candidates/mvnd`，例：`export JAVA_HOME=$HOME/.sdkman/candidates/java/17.0.13-tem && $HOME/.sdkman/candidates/mvnd/current/mvn/bin/mvn -s .scratch/maven-settings.xml -pl modules/cashier -am -DskipTests compile`。
6. **证据清单**：契约条目位置（文件:行 / 块 ID）、原型或 PRD 出处（URL 或落盘路径 + `Last-Modified`）、旧实现 file:line、同类变更文档路径。单意图时用它推 Constraints 与 Output format 的具体值；双意图时原样进执行汇报。
7. **缺口不猜**：缺口变成 Constraints 的「未获取」条款与 Output format 的待补项，不凭记忆补字段、不把示例数据当真实数据。

### 外部证据不可达时的兜底

- `web_fetch` 报 non-public IP 或浏览器 skill 无连接：改 bash + curl 落盘再读；仍取不到就退到本地 `.scratch/**` dump（如 `.scratch/switch-role-contract/book01-dump.txt`、`.scratch/owner-detail-contract/aipd/routes.json`），并在交付物里点名用的是哪份。
- 返回 HTML/SPA 外壳（`<!DOCTYPE`、`JSON.parse` 报 unexpected token `<`）说明拿到的是外壳不是数据：按「未获取」处理，不把外壳文案当字段来源，也不写「已按原型确认」。
- 飞书 `ERR 1770003 resource deleted`：本地副本失效，改用线上 curl（带 `Last-Modified`）或已留档块 JSON，并写明原取证路径已断。
- grep 命中过多失败：收窄 `include` / `path` 重试；大小写两种写法都试过再下判断。
- 兜底成功也要在 Constraints 留一句：原型或取数证据取不到时标注「未获取」并写明原因与影响，不许估算或用示例数据代替。

## 填写流程

先取证，再把信息归到五个槽位；能推断的按最保守方式推断，并写进 Constraints 声明为假设；不编造业务事实。

### Context：三句话，各管一件事

1. 「我正在做 {大任务}。」用用户自己的说法；没有更大的任务时写直接上位目标，不虚构公司、行业、商业目的。
2. 「目标对象是 {谁}。」会读、会用、会验收的人或系统；没点名时按交付物最合理的使用者写。
3. 「这个结果要帮助他们 {达成什么结果}。」一个可观察的用途：做决策、交付客户、上线、复用；不写「提升效率」。

### Request：一个动作

- 动词开头，带对象和范围：「把 X 改造成 Y，保留 Z」。
- 只保留真正产出交付物的那个动作；附带动作放进 Output format 或 Constraints。
- 需求含多件独立的事时，只为第一件（或用户强调的那件）生成提示词；双意图里的「实现代码」不算第二件事。

### Output format：结构、模块、边界

- 「请按照 {结构} 输出。」给能直接照做的骨架：章节名、字段、文件类型、目录结构。
- 「必须包含 {必要模块}。」3–6 个，具体到能验收。仓库类常用：改动文件清单（文件:行 / 类#方法）、契约变更对照（替换前后路径、所属服务、原表名、条目数、标题 diff）、飞书回写（哪几册哪几条）、验证记录（实际命令 + EXIT 码 + 未验证项及原因）。
- 契约替换类需求必须逐条给「替换后路径 / 所属服务收敛到 cashier / 原 enterprise 表名」对照，不能只写条目号。
- 落文档给具体路径：`docs/cashier-contract-05-36-<slug>-<YYYYMMDD>.md`；报告类给 `docs/redundant-code-changes/<name>-<YYYYMMDD>.html`，重生成加 `-rN` 后缀。
- 「不要超过 {长度/范围}。」优先结构性边界；格式类数字可给保守默认值，业务数字（价格、期限、人数、指标）不许编。

### Constraints：写这次最可能翻车的地方

模板原句「不要低质量输出形式」没有信息量。换成 3–5 条具体规则，每条都能被违反、也能被检查：

- 替换 / 迁移（强制）：明写「不要改动、不要删除 {旧路径} 的存量实现，保持原样」，指到具体路径或类名；跨模块替换时点名旧模块（如 order）的类。只写「不要越界」等于没写。
- 回滚（强制，替换的反向）：写「把 {旧路径 / 类#方法} 回滚到 master 分支的形状」，附 `git diff master -- {path}`、`git show master:{file}`（配 `git log --oneline master -- {path}`）。此时不许再套「保持原样」。仓库没有 master 或浅克隆取不到时写成待补项并写明影响。
- 错误假设：「不要 {具体假设}。」如「不要把示例数据当成真实数据」。
- 越界：「不要 {范围外的东西}。」未授权的外部操作、范围外模块、编造事实；要动飞书文档时明写哪几册哪几条。
- 输出形式：「不要 {具体劣质形态}。」如「不要只有标题没有内容的空章节」。
- 验证口径：「验证记录给出实际执行的命令与 EXIT 码；java/mvn 不在 PATH 或 `com.sun:tools` systemPath 报错时，写明实际使用的 JDK/maven 绝对路径与结果，跑不起来就写『未验证』及原因，不得写『编译通过』」。
- 外部证据：「字段以 {本地 dump 路径 / 原型落盘页} 为准；原型或 PRD 取不到时标注『未获取』并写明原因与影响，不许凭记忆或示例数据补字段，也不许声称『已按原型确认』」。
- 脏工作区：「只提交本次任务相关文件，不 stash、不覆盖工作区既有未提交改动，并在汇报里列出未处理项。」
- 只读交付：「只产出 {报告路径}，不修改仓库源码；收尾用 `git status --porcelain` 自证已跟踪文件零改动。」用户说「不可修改任何文件」时落成「只新增 {报告路径}，不改动任何既有文件与源码；`git status --porcelain` 只出现该新增文件」，不要因此拒绝产出报告。
- 不覆盖：「同名报告已存在时另存 `-r2` / `-rN` 后缀，不覆盖既有文件。」
- 单提交：「重生成收成单提交（`git commit --amend`），`git show HEAD:{报告路径} | sha256sum` 与工作区 sha256 相同，`git status --porcelain` 为空，汇报提交 sha 与文件大小。」
- 新表：「新表落点按「复用已有表 + 迁移补列/索引」写（形如 `bona_cashier.cashier_share_rule`），不要要求新建同名表。」
- 更新时间：「「更新时间」写成条目头第 6 行元信息（`yyyy-MM-dd`），与 用途/PRD项目id/PRD页面编号/认证/所属服务 并列，不要写成出参字段。」
- 不确定：「如果 {具体信息不足的情形}，请明确标注不确定性。」落到具体字段，如「如果缺少 {数据}，标注『未获取』并说明对结论的影响，不要估算」。
- 假设声明：靠推断补齐的关键槽位（对象、范围、用途、是否同步本地 docs 镜像、是否改总览字段枚举）加一句「按 {推断} 理解；如与你的情况不符，先指出再继续」，不伪装成用户已确认。没点名的同步范围只能以假设句或待确认项出现，不写进 Output format 当既定骨架。

需求里出现「深入、系统、全面、有价值」这类词时，不要照抄，换成可观察的证据：覆盖哪些对象、给出哪些数据、达到什么判定。

### Pause policy：默认不改

除非用户明确要求先确认再动手，或任务包含不可逆、对外可见的操作，否则原样保留：

> 除非下一步涉及不可逆或对外可见操作、任务范围变化，或需要我提供信息，否则请继续完成任务后再汇报。

不要为了显得定制而改写。双意图时这段同样生效：它管的是执行阶段遇到不可逆操作要先停，不是跳过执行。目标涉及删除或整条替换外部文档条目时，执行阶段先导出整册块快照留档、先 dry-run 打印逐行计划，再向用户确认，最后才动文档；确认放在独立的一次短调用或一条提问里，超时或没拿到明确答复按「未确认」处理，不许接着 `--apply`。

## 执行阶段（双意图才用）

### 落盘与工具

- 写文件用 `write` / `edit`，或用 bash 跑 node 脚本落盘；不要以「没有写文件工具」为由跳过交付，也不要只在回复里贴内容。
- 大脚本落盘成 `.scratch/**/*.mjs` 用 `import` 跑，不在 run_code 里写 `require('fs')`（ES module 里 `require is not defined`）。
- import 路径按执行方式选：`node .scratch/feishu-sync/<x>.mjs` 跑脚本文件用 `./lib-docx.mjs`；run_code 内联脚本用 `./feishu-sync/lib-docx.mjs`（写成 `./.scratch/feishu-sync/lib-docx.mjs` 会拼成 `.scratch/.scratch/...`）。同一窗口连报三次 ERR_MODULE_NOT_FOUND 就是没定这条规则，为修正改过哪些脚本要在汇报里点名。
- 内联 `node -e` 的正则容易被 shell 转义打断（`Unterminated regexp literal`）：复杂自检落盘成 `.mjs` 再跑。

### 报告类交付：重生成、单提交、只读自证

- 重生成前先证明基线没变：从既有报告 `window.__DATA__.meta.head` 取基线 sha，跑 `git diff --stat <meta.head> HEAD -- '*.java'`，把统计数字写进 Constraints；基线变了就说明报告已过期，先说明再重扫。
- 同名报告已存在时另存 `-r2` / `-rN` 后缀，不覆盖既有文件。
- 只产出报告文件，不改仓库源码；收尾用 `git status --porcelain` 自证已跟踪文件零改动，汇报里贴出该命令输出。
- 重生成收成单提交：`git commit --amend` 收口，不追加多个 docs 提交；`git show HEAD:<报告路径> | sha256sum` 与工作区 `sha256sum <报告路径>` 相同，`git status --porcelain` 为空，汇报列出提交 sha 与文件大小。
- 每次重生成后重跑页内自检：标签开闭数量相等，`undefined` / `NaN` / `[object Object]` 出现次数为 0；数字千分位、表格渲染这类修补也要重跑。
- 渲染核验：无 chromium / puppeteer 时用 `firefox --headless --screenshot --window-size=1400,20000 'file://<绝对路径>'`；整页读回被缩小时用 `convert -crop` 分段看。
- 提交涉及 `docs/` 时 pre-commit 钩子会自动重建 `docs/index.html` 并 `git add`（`scripts/docs-index/gen-docs-index.mjs`）：提交里会多出这个文件，汇报里点名，不要当成自己改的。

### 路由 × 契约比对

- 抽实现路由：`grep -rn '@RequestMapping\|@GetMapping\|@PostMapping\|@PutMapping\|@DeleteMapping' modules --include='*.java'`，按 Controller 类级前缀 + 方法级路径拼全路径。
- 归一化：`{xxx}` → `{}`；再与契约 `entries.json` 的 `method` + `path` 比对。
- 输出真正不在契约表里的路径清单，每条附全仓 grep 复核命令与命中结果；报告里给出「契约内命中数」证明归一化与拼前缀生效（命中数为 0 说明比对写错了）。
- 只复述「要归一化、要拼前缀」而不给实际清单与命中数，视为没做。

### 目标含 DDL：预检 → 确认 → 回读

- 执行前查 `information_schema`（`columns` / `statistics`），确认要加的列与索引尚不存在。
- 返回 `NEEDS_CONFIRMATION` 时带 challenge 重试，记录受影响行数；不把首次返回当失败放弃。
- 执行后用 `information_schema` 回读新列类型、NULL 允许、默认值与 `ordinal_position`，与迁移脚本逐项对照。
- 交付文档写明「已在 dev 库执行」，执行记录与代码改动分开提交。

### 飞书 docx 回写

- 分阶段：stage1 只改册内条目，stage2 只补总览 §3 反查 / §5.4 变更说明 / 更新记录条数。stage2 的批量写 URL 必须含 `/documents/{docId}/blocks/{blockId}/children`，少这一段就是 `404 page not found`（返回 HTML 外壳，`JSON.parse` 抛 SyntaxError）。
- apply 半成功（旧条目已删、新条目已插之后才报错）不要重跑整条 apply：先跑只读回读脚本确认「旧条目已删 / 新条目已插 / 册内条目数」，再决定补 stage2 还是打补丁。
- 变更说明里的条目数、根块数与块数以回读输出为准（如 17 根块 / 67 块），不抄首次执行日志的旧计数（16 / 66）；对不上时改文档，不改回读。
- apply 脚本前置校验按标题块（`block_type: 5`）定位最后一条，不取 root children 末尾块（末尾常是表格/文本块，`/^52\./` 校验会 EXIT=1）。
- 已回写过的册下一轮只做只读回读复核，不重复 `--apply`：汇报册内条目数（如 04 册 50 条 / 05 册 45 条，以回读为准）、根块数与「标题仍是旧路径的条目=0」；发现漂移才补写，并说明补了哪几条、写了几块。
- 动文档前的用户确认放在独立的一次短调用或一条提问里；塞进跑了很久的批量脚本调用会撞执行时限，超时等于没确认。

## Pitfalls

- 没取证就填模板：把「已确认」「按原型」写进 Constraints，却从未打开原型（AIPD 只回 SPA 外壳也算没看过）。
- 静默扩范围：只要求提示词却顺手读代码、改文件；先判定单意图还是双意图。
- 把「只出提示词」理解成「不执行」：`/build-goal-prompt` + 任务描述是双意图，停在提示词等于把活推回去。
- 顺序颠倒：先实现再补提示词，或把执行过程、解释塞进提示词代码块；第一条回复只能是代码块本身。
- 首条回复里混入执行汇报：代码块后紧跟「执行汇报」四段，等于没执行也没守住输出契约；执行与汇报必须在提示词之后、且真的产出交付物。
- 声称「没有写文件工具」：用 `write` / `edit` / bash + node 落盘，不要用工具缺失当借口。
- 只复述比对规则不给结果：路由比对必须给出契约外清单、契约内命中数与复核命令。
- 落地时换目标：执行阶段用自己重写的简版目标，丢掉提示词里的 Constraints 与 Output format。
- 假称编译通过：java/mvn 不在 PATH、`com.sun:tools` systemPath 报错、跳过测试，都写「未验证 + 原因」。
- 只报成功不报失败：浏览器未连接、接口返回 HTML、heredoc 语法报错这类失败调用不写进汇报。
- 回写外部文档一把梭：直接 `--apply` 不 dry-run、回写后不回读；删除或整条替换前不导出快照、不确认。
- import 路径与执行方式不匹配：两种写法都是 ERR_MODULE_NOT_FOUND，同一窗口连犯三次是没定规则。
- apply 半成功后重跑整条 apply：会重复插入，册内条目数不再等于回读基线（如 45）。
- 变更说明的结构计数抄首次日志：日志 16 根块 / 66 块，回读 17 / 67，文档就与事实不符。
- edit old_string 未命中还重试同一串：反引号转义、全角/半角、换行差异都会未命中；连续两次失败就 grep 定位真实行文本。
- 把用户确认塞进长工具调用：撞执行时限被砍，确认没拿到却接着 `--apply`。
- 沿用上一轮的 `contract-dumpNN`：dump 会滚动（11 → 13），先 `ls -d` 看实际目录。
- 回滚需求套用「保持原样」：用户要的是回到 master 形状，照抄会做出相反结果。
- 用一句「未验证」盖住所有没做的步骤：构建没跑、写入没执行、git add 清单没给，要分开写。
- 拿 grep 空结果当证据：命中超上限或大小写不同都会假阴性。
- 提示词写成执行笔记：把「我准备先改哪个文件」写进提示词，交给下一个 AI 就用不了。
- 汇报代替证据：只写「已实现」「已完成」，没有文件:行 / 类#方法、验证命令与结果。
- `entries.json` 当数组：顶层是 `{"01":[...],...}`，先 `Object.keys` 再按册号取。
- 表格单元格块用顶层 index 查：`block_type: 32` 不在顶层列表，沿 `parent_id` 上溯。
- 册内条数当最大编号：05 册 46 条编号到 52，按条数 +1 会撞号。
- apply 前置校验取 root children 末尾块：末尾不是标题块，校验 EXIT=1。
- 提交混入 pre-commit 重建的 `docs/index.html` 不点名。
- 已回写过的册重复 `--apply`：先只读回读，确认「标题仍是旧路径的条目=0」。
- 报告重生成覆盖既有文件 / 追加多个 docs 提交 / 不核对 blob sha：`-rN` 另存、`--amend` 收口、sha256 一致，三件缺一不可。
- 裸行号正则空结果当条目不存在：`grep -n '^12\.'` 在 `### 12.` 上必然空命中。
- AIPD 只试一个 project 前缀就下结论：`script-platform` 可能只回 600 字节外壳。

## Verification

- [ ] 第一条回复只有一个 text 代码块，块外零文字；双意图时执行与汇报在提示词之后，不混进代码块。
- [ ] 五个标题齐全且顺序正确，无残留方括号占位符。
- [ ] 取证落到具体值：契约条目位置、原型/PRD 出处、旧实现 file:line 出现在 Constraints 或 Output format 里。
- [ ] 替换 / 迁移类：Constraints 明写旧接口、旧代码保持原样并指到具体路径或类名；回滚需求改写成「回滚到 master 形状」并附取证命令。
- [ ] 外部证据取不到时：Constraints 有「未获取 + 原因 + 影响」条款，交付物没有声称「已按原型确认」，并点名替代证据路径。
- [ ] 验证口径可检查：要求实际命令与 EXIT 码；工具缺失时写实际绝对路径或「未验证 + 原因」。
- [ ] Context 三句各回答不同问题；Request 只有一个主动作；Output format 路径具体；Constraints 每条都能指出违反长什么样。
- [ ] 没有编造受众、业务数字、期限、商业目的；推断以假设形式出现。
- [ ] 双意图时：提示词完整出完才开始执行；汇报四段齐全，失败调用的替代路径已列出，工作区既有改动未被提交且已声明。
- [ ] 执行阶段真的产出了交付物（HTML / 文档 / 代码），不是只在回复里贴内容或声称没有写文件工具。
- [ ] 路由比对给出契约外清单、契约内命中数与全仓 grep 复核命令；`{xxx}` 已归一成 `{}` 并拼上类级 `\@RequestMapping` 前缀。
- [ ] 报告类交付：同名报告另存 `-rN`、单提交（`--amend`）、`git show HEAD:<path> | sha256sum` 与工作区一致、`git status --porcelain` 为空、页内自检 0 个 `undefined`/`NaN`/`[object Object]`。
- [ ] 目标含 DDL 时：执行前查 `information_schema`、`NEEDS_CONFIRMATION` 带 challenge 重试、执行后回读列类型/NULL/默认值/顺序位置。
- [ ] 涉及飞书回写时 import 路径与执行方式匹配；apply 中途报错先回读再补；计数以回读为准；确认没塞进长调用。
- [ ] 已回写过的册只做只读回读复核，没有重复 `--apply`。
- [ ] 取证用的是实际存在的最新一册 dump，不是硬编码旧册号。
- [ ] `entries.json` 按册号键取；表格单元格块沿 `parent_id` 上溯；新增编号 = 最大编号 + 1。
- [ ] AIPD 取证试过至少两个 project 前缀，并说明哪个是 600 字节外壳、哪个是 >20KB 真实页面。
- [ ] 提交涉及 `docs/` 时，汇报点名 pre-commit 自动重建的 `docs/index.html`。

## 示例

需求：「我下周要给团队讲一次事故复盘，帮我弄个大纲。」

输出：

```text
Context:
我正在做一次线上事故的团队复盘分享。
目标对象是研发与运维同事。
这个结果要帮助他们看清事故链路，并认领各自能改的动作。

Request:
写一份 20 分钟的事故复盘分享大纲，从时间线推进到改进项。

Output format:
请按照「事故概况 → 时间线 → 根因 → 影响面 → 改进项」五段输出。
必须包含：关键时间点、直接原因与深层原因、每个改进项的负责人角色与完成标志。
不要超过一页，每段不超过 5 条。

Constraints:
不要编造事故细节，缺失信息写成「待补」。
不要把原因全部归到「人为失误」，至少区分流程、工具、监控三类。
不要只列问题不给动作，每条改进项必须有一个可验证的完成标志。
如果缺少事故时间戳或影响范围，注明「未获取」及其对结论的影响，不要估算。

Pause policy:
除非下一步涉及不可逆或对外可见操作、任务范围变化，或需要我提供信息，否则请继续完成任务后再汇报。
```

需求：「把飞书契约 05#36 的 POST /permission/official 换成收银台自有权限表的新接口，旧接口代码不要动。」

输出：

```text
Context:
我正在把收银台接口契约（05 总后台）里仍落在 auth 库表上的权限接口，逐条替换成读写收银台自有表的新接口。
目标对象是照着契约联调的前端，以及按契约写实现、做验收的后端同事。
这个结果要帮助他们按新路径与新字段完成联调，并让评审者从条目头一眼看出这条接口哪天动过。

Request:
把 05#36「POST /permission/official 新增原子权限」原位替换为写收银台自有权限表的新接口，并补齐对应后端实现。

Output format:
请按照「契约条目改写 → 后端实现 → 验证记录」三段输出，说明文档落在 docs/cashier-contract-05-36-permission-item-20261028.md。
必须包含：改动文件清单（文件:行 / 类#方法）、契约变更对照（替换前后路径与标题）、验证记录（实际命令 + EXIT 码 + 未验证项及原因）。

Constraints:
不要改动、不要删除 POST /permission/official 的存量实现与相关旧代码，保持原样。
入参出参字段以本地契约块 dump 与原型落盘页为准；AIPD 原型或飞书文档取不到时，标注「未获取」并写明原因与影响，不要凭记忆或示例数据补字段。
验证记录写实际执行过的命令与 EXIT 码；本机 java/mvn 不在 PATH 时写明实际使用的 JDK/maven 绝对路径，跑不起来就写「未验证」及原因，不得写「编译通过」。
按「只替换 05#36 这一条、并同步总览与更新记录」理解；如与你的情况不符，先指出再继续。

Pause policy:
除非下一步涉及不可逆或对外可见操作、任务范围变化，或需要我提供信息，否则请继续完成任务后再汇报。
```

## 唯一例外

需求连「要做什么」都无法判断时（如「帮我搞一下那个」），不要硬编模板。只回一句最关键的追问，等回答后重新走流程。除这种情况外不提问。

判据是需求里既没有对象也没有动作。只要点名了接口、文件、路径、契约条目、模块、原型页面之一，就够出提示词：缺的细节按「按…理解；如与情况不符先指出」或「未获取」写进 Constraints，不要用一句追问代替交付（整条回复只有追问＝没通过验收）。
