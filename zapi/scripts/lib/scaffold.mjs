import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseTestFile, parseApiDoc } from "./parser.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATE_PATH = path.resolve(HERE, "../../templates/test-flow.md");
const TEMPLATE_DOC_PATH = path.resolve(HERE, "../../templates/api-doc.md");

/**
 * new 子命令：用 templates/test-flow.md 作为骨架，替换标题、前置条件与测试流程。
 * - target 为空时按流程描述推导文件名，落到 defaultDir（config.json 的 autoTestPath）；
 * - target 只有文件名（不含目录）且给了 defaultDir 时，同样落到 defaultDir；
 * - 显式目录（./、../、a/b、绝对路径）按给定位置创建。
 */
export async function createFlow({ target, description = "", force = false, defaultDir = null, name = null }) {
  const parsed = parseDescription(description);
  const resolved = resolveFlowTarget({ target, name, defaultDir, parsed });
  const absPath = resolved.absPath;
  if (!force && (await fileExists(absPath))) {
    throw new Error(`文件已存在：${absPath}（如需覆盖请加 --force）`);
  }

  const flowName = path.basename(absPath, path.extname(absPath));
  const steps =
    parsed.steps.length > 0
      ? parsed.steps
      : [{ name: "待补充接口", method: null, url: "{baseUrl}/api/example" }];

  const template = await fs.readFile(TEMPLATE_PATH, "utf8");
  const ast = parseTestFile(template, TEMPLATE_PATH, { requireTitleMatch: false });
  const lines = template.replace(/\r\n?/g, "\n").split("\n");
  const replacements = [
    { start: ast.titleLine, end: ast.titleLine, lines: [`# ${flowName}`] },
    {
      start: ast.sections.pre.line + 1,
      end: ast.sections.pre.endLine,
      lines: preconditionLines(parsed.preconditions),
    },
    {
      start: ast.sections.flow.line + 1,
      end: ast.sections.flow.endLine,
      lines: stepLines(steps),
    },
  ];
  replacements.sort((a, b) => b.start - a.start);
  for (const replacement of replacements) {
    lines.splice(replacement.start, replacement.end - replacement.start + 1, ...replacement.lines);
  }
  let output = lines.join("\n");
  if (!output.endsWith("\n")) output += "\n";

  // 生成后立即按同一套规则校验，保证 new 产出的文件一定能被 run 解析。
  parseTestFile(output, absPath);

  await fs.mkdir(path.dirname(absPath), { recursive: true });
  await fs.writeFile(absPath, output, "utf8");

  const paramsPath = path.join(path.dirname(absPath), "params.json");
  let createdParams = false;
  if (!(await fileExists(paramsPath))) {
    await fs.writeFile(paramsPath, "{}\n", "utf8");
    createdParams = true;
  }
  await fs.mkdir(path.join(path.dirname(absPath), "response"), { recursive: true });

  return {
    path: absPath,
    paramsPath,
    createdParams,
    steps: steps.length,
    preconditions: parsed.preconditions.length,
    ignored: parsed.ignored,
    usedDefaultDir: resolved.usedDefaultDir,
  };
}

/** 解析 new 的目标路径：显式路径优先，否则用 defaultDir + 推导出的文件名。 */
function resolveFlowTarget({ target, name, defaultDir, parsed }) {
  const explicit = typeof target === "string" ? target.trim() : "";
  if (explicit) {
    const withExt = /\.md$/i.test(explicit) ? explicit : `${explicit}.md`;
    if (defaultDir && isBareName(explicit)) {
      return { absPath: path.resolve(defaultDir, withExt), usedDefaultDir: true };
    }
    return { absPath: path.resolve(withExt), usedDefaultDir: false };
  }
  if (!defaultDir) {
    throw new Error(
      'new 需要目标路径，例如：new examples/order-flow.md "1. 登录 POST /api/auth/login"；' +
        "也可以先 set autoTestPath，再只写流程描述：new \"1. 登录 POST /api/auth/login\"",
    );
  }
  const base = sanitizeName(name) || deriveName(parsed) || "test-flow";
  return { absPath: path.resolve(defaultDir, `${base}.md`), usedDefaultDir: true };
}

function isBareName(value) {
  if (path.isAbsolute(value)) return false;
  if (value.includes("/") || value.includes("\\")) return false;
  if (value.startsWith(".") || value.startsWith("~")) return false;
  return true;
}

/** 从流程描述的第一个接口步骤名推导文件名，例如「1. 登录 POST /api/x」→ 登录.md。 */
function deriveName(parsed) {
  const first = parsed.steps[0];
  return first ? sanitizeName(first.name) : null;
}

function sanitizeName(value) {
  const text = String(value || "")
    .replace(/[\\/:*?"<>|]/g, "-")
    .replace(/\s+/g, "-")
    .replace(/^-+|-+$/g, "")
    .trim();
  return text || null;
}

/**
 * 接口文档文件名：`[接口描述]-[接口路径(/→-)]-[接口请求方式].md`。
 * 例：{ description: "添加用户", url: "/api/student/add", method: "POST" }
 *   → 添加用户-api-student-add-post.md
 */
export function apiDocFileName({ description, url, method = "GET" }) {
  const desc = sanitizeName(description) || "接口";
  const pathPart = String(url || "")
    .trim()
    .replace(/^https?:\/\/[^/]+/i, "")
    .replace(/^\{baseUrl\}/i, "")
    .replace(/^\/+/, "")
    .replace(/\//g, "-")
    .replace(/[\\:*?"<>|]/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
  const verb = String(method || "GET").trim().toLowerCase() || "get";
  return `${[desc, pathPart, verb].filter(Boolean).join("-")}.md`;
}

/**
 * new-doc 子命令：用 templates/api-doc.md 作为骨架，替换一级标题（接口描述）。
 * - 只给 target 时按原逻辑解析路径；target 只有文件名、且项目声明了 apiPath 时，落到 apiPath 目录下。
 * - 给了 url 时，位置参数全部当接口描述，文件名按命名规范推导，并预填 url 段。
 */
export async function createApiDoc({
  target,
  description = "",
  force = false,
  apiDir = null,
  url = null,
  method = null,
}) {
  const urlText = typeof url === "string" ? url.trim() : "";
  let absPath;
  let title;
  if (urlText) {
    const desc = [target, description]
      .filter((value) => typeof value === "string" && value.trim())
      .join(" ")
      .trim();
    title = desc || "接口";
    absPath = path.resolve(apiDir || process.cwd(), apiDocFileName({ description: title, url: urlText, method }));
  } else {
    if (!target) {
      throw new Error('new-doc 需要目标路径，例如：new-doc login "用户登录"');
    }
    if (path.isAbsolute(target)) {
      absPath = target;
    } else if (target.includes("/") || target.includes(path.sep)) {
      absPath = path.resolve(target);
    } else if (apiDir) {
      absPath = path.resolve(apiDir, target);
    } else {
      absPath = path.resolve(target);
    }
    if (!/\.md$/i.test(absPath)) absPath += ".md";
    title = description.trim().replace(/\s+/g, " ") || path.basename(absPath, ".md");
  }
  if (!force && (await fileExists(absPath))) {
    throw new Error(`文件已存在：${absPath}（如需覆盖请加 --force）`);
  }

  const template = await fs.readFile(TEMPLATE_DOC_PATH, "utf8");
  const ast = parseApiDoc(template, TEMPLATE_DOC_PATH);
  const lines = template.replace(/\r\n?/g, "\n").split("\n");
  lines.splice(ast.titleLine, 1, `# ${title}`);
  if (urlText) {
    const methodText = String(method || "GET").trim().toUpperCase();
    const urlLine = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+/i.test(urlText)
      ? urlText
      : `${methodText} ${normalizeUrl(urlText)}`;
    lines.splice(ast.url.line, 1, urlLine);
  }
  let output = lines.join("\n");
  if (!output.endsWith("\n")) output += "\n";

  // 生成后立即按同一套规则校验，保证 new-doc 产出的文件一定能被引用。
  parseApiDoc(output, absPath);

  await fs.mkdir(path.dirname(absPath), { recursive: true });
  await fs.writeFile(absPath, output, "utf8");
  return { path: absPath, title };
}

function parseDescription(description) {
  const steps = [];
  const preconditions = [];
  const ignored = [];
  const text = String(description || "").replace(/\\n/g, "\n");
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const pre = /^(?:前置(?:条件)?|preconditions?)\s*[:：]\s*(.+)$/i.exec(line);
    if (pre) {
      preconditions.push(pre[1].trim());
      continue;
    }
    const numbered = /^(\d+)[.、)]\s*(.+)$/.exec(line);
    if (numbered) {
      const rest = numbered[2].trim();
      const withMethod = /^(.*?)\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+(\S+)\s*$/i.exec(rest);
      if (withMethod) {
        steps.push({
          name: withMethod[1].trim(),
          method: withMethod[2].toUpperCase(),
          url: normalizeUrl(withMethod[3]),
        });
        continue;
      }
      const methodOnly = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+(\/\S*)\s*$/i.exec(rest);
      if (methodOnly) {
        steps.push({
          name: `步骤 ${steps.length + 1}`,
          method: methodOnly[1].toUpperCase(),
          url: normalizeUrl(methodOnly[2]),
        });
        continue;
      }
      const withUrl = /^(.*?)\s+(\/\S*)\s*$/.exec(rest);
      if (withUrl) {
        steps.push({ name: withUrl[1].trim(), method: null, url: normalizeUrl(withUrl[2]) });
        continue;
      }
      steps.push({ name: rest, method: null, url: "{baseUrl}/api/example" });
      continue;
    }
    ignored.push(line);
  }
  return { steps, preconditions, ignored };
}

function normalizeUrl(url) {
  if (/^https?:\/\//i.test(url) || url.startsWith("{")) return url;
  if (url.startsWith("/")) return `{baseUrl}${url}`;
  return url;
}

function preconditionLines(preconditions) {
  if (preconditions.length === 0) return ["", "无", ""];
  return ["", ...preconditions.map((item) => `> ${item}`), ""];
}

function stepLines(steps) {
  const out = [""];
  steps.forEach((step, index) => {
    const method = step.method || "GET";
    const hasBody = method === "POST" || method === "PUT" || method === "PATCH";
    out.push(`### ${index + 1}. ${step.name}`, "");
    out.push("#### url", `${method} ${step.url}`, "");
    out.push(
      "#### 请求头参数",
      "",
      "| 参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例 |",
      "| - | - | - | - | - |",
      hasBody ? "| Content-Type | string | 是 | 请求体类型 | application/json |" : "| - | - | - | - | - |",
      "",
    );
    for (const section of ["path 参数", "query 参数", "请求体参数"]) {
      out.push(
        `#### ${section}`,
        "",
        "| 参数名 | 参数类型 | 是否必填 | 参数描述 | 参数示例 |",
        "| - | - | - | - | - |",
        "| - | - | - | - | - |",
        "",
      );
    }
    out.push("#### 断言", "", "1. `assert response.code == 200, 响应异常`", "");
    out.push(
      "#### 前置操作",
      "",
      "##### 1. 请求已组装",
      "`assert request.url != null, '请求 URL 为空'`",
      "",
    );
    out.push("#### 后置操作", "", "##### 1. 响应正常", "`assert response.code == 200, 响应异常`", "");
  });
  return out;
}

async function fileExists(file) {
  try {
    await fs.access(file);
    return true;
  } catch {
    return false;
  }
}
