import fs from "node:fs/promises";
import path from "node:path";

/**
 * results 子命令：扫描 Markdown 文件同级 response/ 目录，按时间倒序列出历史报告。
 */
export async function listResults(mdPath) {
  const absPath = path.resolve(mdPath);
  const dir = path.join(path.dirname(absPath), "response");
  const stem = path.basename(absPath, path.extname(absPath));
  let entries;
  try {
    entries = await fs.readdir(dir);
  } catch (err) {
    if (err.code === "ENOENT") return { dir, stem, items: [] };
    throw err;
  }
  const pattern = new RegExp(`^${escapeRegExp(stem)}-(\\d{14})(?:-(\\d+))?\\.html$`);
  const items = [];
  for (const name of entries) {
    const match = pattern.exec(name);
    if (!match) continue;
    const full = path.join(dir, name);
    const stat = await fs.stat(full);
    const head = (await fs.readFile(full, "utf8")).slice(0, 8192);
    items.push({
      name,
      path: full,
      timestamp: match[1],
      suffix: match[2] ? Number(match[2]) : 0,
      size: stat.size,
      status: readMeta(head, "auto-api-test:status") || "unknown",
      summary: readMeta(head, "auto-api-test:summary") || "",
      generatedAt: readMeta(head, "auto-api-test:generated-at") || "",
    });
  }
  items.sort((a, b) => b.timestamp.localeCompare(a.timestamp) || b.suffix - a.suffix);
  return { dir, stem, items };
}

function readMeta(head, name) {
  const pattern = new RegExp(`<meta\\s+name="${escapeRegExp(name)}"\\s+content="([^"]*)"`, "i");
  const match = pattern.exec(head);
  return match ? match[1] : null;
}

function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
