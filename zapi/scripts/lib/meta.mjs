/** 旧版报告的 meta 摘要：results 与 inspect 共用一份解析。 */

export function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** 从 HTML 里读 `<meta name="zapi:*">` 与 `<title>`；没有的字段为 null。 */
export function readMeta(html) {
  const meta = (name) => {
    const pattern = new RegExp(`<meta\\s+name="${escapeRegExp(name)}"\\s+content="([^"]*)"`, "i");
    const match = pattern.exec(html);
    return match ? match[1] : null;
  };
  const title = /<title>([^<]*)<\/title>/i.exec(html);
  return {
    flow: title ? title[1].replace(/\s*·\s*接口测试报告\s*$/, "") : null,
    status: meta("zapi:status"),
    summaryText: meta("zapi:summary"),
    generatedAt: meta("zapi:generated-at"),
  };
}
