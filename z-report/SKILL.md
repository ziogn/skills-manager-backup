---
name: z-report
description: 按模板生成格式统一的 Markdown / HTML 报告，并支持新增报告模板（addTemplate）。当用户说「生成报告」「出个报告」「按模板出 html 报告」「新增报告模板」「加一个报告模板」，或输入 `/z-report {报告名} - 任务描述`、`/z-report addTemplate ...` 时使用。
---

# z-report 报告生成

技能目录 = 本 SKILL.md 所在目录。除用户另有要求，配置、模板、报告都落在技能目录内；不往其它技能目录写。

## 何时使用

- 用户输入 `/z-report {key} ...`，或说「用 {key} 模板出一份 html / markdown 报告」：走「生成报告」。
- 用户输入 `/z-report addTemplate ...`，或要求新增 / 修改一类报告模板：走「addTemplate」。
- 只是普通问答、不需要落盘成报告：不要用本技能，也不要在 reports/ 下留空文件。

## addTemplate

命令形态：`/z-report addTemplate {key} [-html] [-markdown] {模板需求描述}`

示例：`/z-report addTemplate ts代码审查报告 -html -markdown 审查用户指定范围的 ts 代码，按严重程度排序并标出代码位置`

执行步骤：

1. 解析出 key、格式标记、需求描述。格式标记至少一个，`-html` → html，`-markdown` → markdown。出现未知的 `-xxx` 标记：报错并列出支持项（markdown、html），不生成任何文件。
2. 写文件前先检查 `templates/{key}.html`、`templates/{key}.markdown`。任一已存在：把既有内容贴出来问「是否覆盖」，得到明确答复再写，不要静默重写。
3. 按需求设计章节骨架并写模板文件。模板用 `{{占位符}}` 标记待填内容，占位符名用中文、见名知意；章节标题、统计表、排序规则写进模板本身，保证同一个 key 每次出报告结构一致。
4. HTML 模板必须单文件：样式全部内联在 `<style>` 里，不引用 CDN、外部字体或图片；`<meta charset="utf-8">`，双击即可打开。
5. 回写 `config/config.json`：已有同 key 则合并 supportFileType（去重，只保留 markdown / html），没有则新增 `{ "key": "{key}", "supportFileType": [...] }`。只改 config 数组，不重排其它字段；写回前 `JSON.parse` 自检。
6. 回复用户：章节清单、关键占位符表、可调整项（增删章节 / 改字段 / 改排序 / 改样式）、模板文件路径，等确认。
7. **不要顺手生成报告**，除非用户在同一句里也要求出报告。

## 生成报告

命令形态：`/z-report {key} [-html] [-markdown] {任务描述}`，也接受自然语言「用 {key} 模板出一份 html 报告，任务是 ...」。

1. 读配置：`config/config.json`，按 include 规则解析（见下节），得到 config 数组与 storageLocation。
2. 校验 key：不存在则报错，并列出当前可用 key 及各自 supportFileType。
3. 校验格式：命令没写格式就用该 key 的 supportFileType 第一个；格式必须在该 key 的 supportFileType 内，否则拒绝并列出该 key 的支持项。supportFileType 只认 markdown / html，出现其它值要报错，不要静默忽略。
4. 载入模板 `templates/{key}.html` 或 `templates/{key}.markdown`；模板缺失则报错并提示先用 addTemplate 补。
5. **先干活再填模板**：按任务描述真实执行（读代码、跑命令、查数据），把结果按模板章节组织；没查到的写「未验证」并说明原因，不要编造结论或数字。
6. 填充全部 `{{占位符}}`，保留模板的章节顺序与样式骨架，不留残留占位符。
7. 时间戳：用 `date +%Y%m%d%H%M%S` 取本地 14 位，不要手写或臆测。文件名 = `{key}-{14位时间戳}.{html|md}`，例如 `ts代码审查报告-20261211131456.html`。模板扩展名是 .markdown，报告落盘用 .md。
8. 存储位置：用 `pwd` 取当前工作区绝对路径（不要拿技能目录冒充工作区）→ 查 storageLocation：键是绝对路径，取「与工作区相同，或工作区位于其下」的最长匹配键；命中则目标目录 = 工作区 + 该键对应的相对值；未命中则落 `{技能目录}/reports/`。目标目录不存在就先创建。
9. 同名不覆盖：目标文件已存在则加 `-r2`（再冲突 `-r3`…）另存。
10. HTML 报告单文件、样式内联、无外部依赖；生成后把文件绝对路径和一句话摘要回给用户。

## 配置与存储

- `config/config.json` 是总配置，也是唯一入口。include 声明字段有 `apiPath` 和 `storagePath` 两种（等价），值形如 `"./api.json"`（同级文件）或 `"./api/config.json"`（下级文件），可多层嵌套；本技能的 `storagePath: "./reports.json"` 就是这么把 storageLocation 拆到同级文件里的。
- include 路径按**声明它的那个文件所在目录**解析，不是按技能根目录；解析前按真实路径判重（同一次解析里同一文件只读一次），出现 A→B→A 这类循环引用直接报错退出，不要带病继续。
- 合并规则：先合并被 include 的文件，再合并声明它的文件；同层冲突时，声明方（更靠近根）的同名 key 优先。config 数组按 key 去重，supportFileType 取优先方。
- `storageLocation` 结构是 `{"<工作区绝对路径>": "<相对工作区的目录>"}`，键必须是真实存在的绝对路径；「工作区目录」这类占位词不要照抄进配置。
- `reports/` 是没有命中 storageLocation 时的兜底目录，用 `.gitkeep` 保留空目录。
- 不改 zapi、fuioupay-pay-skill 等其它技能目录；部署到 `~/.dsh/skills`、`~/.skills-manager/skills` 属于单独动作，除非用户明确要求。

## 交付前自检

- [ ] 配置文件 `JSON.parse` 通过；include 合并后 key 数正确，所有 supportFileType 都在 markdown / html 白名单内。
- [ ] 报告文件名匹配 `^.+-d{14}.(html|md)$`，时间戳与 `date` 输出一致。
- [ ] 落盘路径与 storageLocation 命中的结果一致；未命中时确实落在 `reports/`。
- [ ] 模板占位符全部替换，无残留 `{{`；HTML 里没有 `http://` / `https://` 形式的资源引用（正文链接除外）。