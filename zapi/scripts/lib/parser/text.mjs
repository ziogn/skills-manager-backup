export function findTopLevel(text, predicate) {
  let depth = 0;
  let quote = null;
  let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quote) {
      if (escaped) {
        escaped = false;
        continue;
      }
      if (char === "\\") {
        escaped = true;
        continue;
      }
      if (char === quote) quote = null;
      continue;
    }
    if (char === "'" || char === '"' || char === "`") {
      quote = char;
      continue;
    }
    if (char === "(" || char === "[" || char === "{") {
      depth += 1;
      continue;
    }
    if (char === ")" || char === "]" || char === "}") {
      depth -= 1;
      continue;
    }
    if (depth === 0 && predicate(text, i)) return i;
  }
  return -1;
}

export function stripComments(lines) {
  let inComment = false;
  return lines.map((line) => {
    let out = "";
    let i = 0;
    while (i < line.length) {
      if (inComment) {
        const end = line.indexOf("-->", i);
        if (end < 0) return out;
        inComment = false;
        i = end + 3;
      } else {
        const start = line.indexOf("<!--", i);
        if (start < 0) {
          out += line.slice(i);
          break;
        }
        out += line.slice(i, start);
        inComment = true;
        i = start + 4;
      }
    }
    return out;
  });
}

export function collectHeadings(lines) {
  const headings = [];
  let fence = null;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const fenceMatch = /^\s*(```+|~~~+)/.exec(line);
    if (fenceMatch) {
      const marker = fenceMatch[1][0];
      if (!fence) fence = marker;
      else if (fence === marker) fence = null;
      continue;
    }
    if (fence) continue;
    const match = /^(#{1,6})\s+(.*?)\s*$/.exec(line);
    if (!match) continue;
    const text = match[2].replace(/\s+#+\s*$/, "").trim();
    headings.push({ level: match[1].length, text, line: i });
  }
  return headings;
}

export function buildTree(headings, totalLines) {
  const root = { level: 0, text: "", line: -1, endLine: totalLines - 1, children: [] };
  const stack = [root];
  for (const heading of headings) {
    while (stack.length > 1 && stack[stack.length - 1].level >= heading.level) {
      const done = stack.pop();
      done.endLine = heading.line - 1;
    }
    const node = {
      level: heading.level,
      text: heading.text,
      line: heading.line,
      endLine: totalLines - 1,
      children: [],
    };
    stack[stack.length - 1].children.push(node);
    stack.push(node);
  }
  while (stack.length > 1) {
    const done = stack.pop();
    done.endLine = totalLines - 1;
  }
  return root;
}

export function contentLines(node, lines) {
  const out = [];
  for (let i = node.line + 1; i <= node.endLine; i += 1) out.push({ text: lines[i], line: i });
  return out;
}

export function splitTableRow(line) {
  let source = line.trim();
  if (source.startsWith("|")) source = source.slice(1);
  if (source.endsWith("|")) source = source.slice(0, -1);
  const cells = [];
  let current = "";
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (char === "\\" && source[i + 1] === "|") {
      current += "|";
      i += 1;
      continue;
    }
    if (char === "|") {
      cells.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }
  cells.push(current.trim());
  return cells;
}

/** 把参数类型别名归一成规范名；无法识别时返回 null。 */

export function normalizeHeading(text) {
  return text.replace(/\s+/g, "").toLowerCase();
}

export function stripBackticks(text) {
  const trimmed = String(text).trim();
  if (trimmed.length >= 2 && trimmed.startsWith("`") && trimmed.endsWith("`")) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export function unquote(text) {
  const trimmed = text.trim();
  if (trimmed.length >= 2) {
    const first = trimmed[0];
    const last = trimmed[trimmed.length - 1];
    if ((first === "'" || first === '"' || first === "`") && last === first) {
      return trimmed.slice(1, -1);
    }
  }
  return trimmed;
}
