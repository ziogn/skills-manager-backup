/**
 * 保精度 JSON：解析时把超出 Number 安全整数范围的整数保留成 RawNumber，
 * 序列化时原样写回数字字面量。
 *
 * 为什么不用 JSON.parse：19 位雪花 ID（如 2118170102206758914）超过
 * Number.MAX_SAFE_INTEGER，JSON.parse 会舍入成 2118170102206759000，
 * 报告展示、断言比较、{变量} 回传都会拿到错值。
 */

const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);

/** 超出安全整数范围的整数：保留原始字面量，避免 Number 舍入。 */
export class RawNumber {
  constructor(raw) {
    this.raw = String(raw);
  }

  toString() {
    return this.raw;
  }

  valueOf() {
    return Number(this.raw);
  }

  /** 兜底：即使被普通 JSON.stringify 序列化，也至少输出字符串而不是舍入后的数字。 */
  toJSON() {
    return this.raw;
  }
}

export function isRawNumber(value) {
  return value instanceof RawNumber;
}

/** 标量转文本：字符串原样，RawNumber 用原始数字，其余走 JSON.stringify。 */
export function scalarText(value) {
  if (typeof value === "string") return value;
  if (value instanceof RawNumber) return value.raw;
  return JSON.stringify(value);
}

/**
 * 解析 JSON 文本，整数超出安全范围时返回 RawNumber。
 * 语义与 JSON.parse 一致：重复键后者覆盖前者，__proto__ 作为普通自有属性。
 */
export function parseJson(text) {
  const src = String(text);
  let pos = 0;

  function fail(message) {
    throw new SyntaxError(`${message}（位置 ${pos}）`);
  }

  function skipWhitespace() {
    while (pos < src.length) {
      const code = src.charCodeAt(pos);
      if (code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d) pos += 1;
      else break;
    }
  }

  function parseString() {
    const start = pos;
    pos += 1;
    while (pos < src.length) {
      const char = src[pos];
      if (char === "\\") {
        pos += 2;
        continue;
      }
      if (char === '"') {
        pos += 1;
        try {
          return JSON.parse(src.slice(start, pos));
        } catch {
          return fail("字符串转义不合法");
        }
      }
      pos += 1;
    }
    return fail("字符串没有闭合");
  }

  function parseNumber() {
    const start = pos;
    if (src[pos] === "-") pos += 1;
    if (src[pos] === "0") {
      pos += 1;
    } else if (src[pos] >= "1" && src[pos] <= "9") {
      while (src[pos] >= "0" && src[pos] <= "9") pos += 1;
    } else {
      return fail("不是合法的数字");
    }
    let isInteger = true;
    if (src[pos] === ".") {
      isInteger = false;
      pos += 1;
      if (!(src[pos] >= "0" && src[pos] <= "9")) return fail("小数点后缺少数字");
      while (src[pos] >= "0" && src[pos] <= "9") pos += 1;
    }
    if (src[pos] === "e" || src[pos] === "E") {
      isInteger = false;
      pos += 1;
      if (src[pos] === "+" || src[pos] === "-") pos += 1;
      if (!(src[pos] >= "0" && src[pos] <= "9")) return fail("指数部分缺少数字");
      while (src[pos] >= "0" && src[pos] <= "9") pos += 1;
    }
    const raw = src.slice(start, pos);
    if (isInteger) {
      const big = BigInt(raw);
      if (big > MAX_SAFE || big < -MAX_SAFE) return new RawNumber(raw);
    }
    return Number(raw);
  }

  function parseObject() {
    const out = {};
    pos += 1;
    skipWhitespace();
    if (src[pos] === "}") {
      pos += 1;
      return out;
    }
    while (true) {
      skipWhitespace();
      if (src[pos] !== '"') return fail("对象的键必须是字符串");
      const key = parseString();
      skipWhitespace();
      if (src[pos] !== ":") return fail("对象缺少冒号");
      pos += 1;
      const value = parseValue();
      // 用 defineProperty 而不是 out[key] = value，避免 __proto__ 键改写原型。
      Object.defineProperty(out, key, {
        value,
        enumerable: true,
        writable: true,
        configurable: true,
      });
      skipWhitespace();
      if (src[pos] === ",") {
        pos += 1;
        continue;
      }
      if (src[pos] === "}") {
        pos += 1;
        return out;
      }
      return fail("对象没有闭合");
    }
  }

  function parseArray() {
    const out = [];
    pos += 1;
    skipWhitespace();
    if (src[pos] === "]") {
      pos += 1;
      return out;
    }
    while (true) {
      out.push(parseValue());
      skipWhitespace();
      if (src[pos] === ",") {
        pos += 1;
        continue;
      }
      if (src[pos] === "]") {
        pos += 1;
        return out;
      }
      return fail("数组没有闭合");
    }
  }

  function parseValue() {
    skipWhitespace();
    const char = src[pos];
    if (char === "{") return parseObject();
    if (char === "[") return parseArray();
    if (char === '"') return parseString();
    if (char === "-" || (char >= "0" && char <= "9")) return parseNumber();
    if (src.startsWith("true", pos)) {
      pos += 4;
      return true;
    }
    if (src.startsWith("false", pos)) {
      pos += 5;
      return false;
    }
    if (src.startsWith("null", pos)) {
      pos += 4;
      return null;
    }
    return fail("不是合法的 JSON 值");
  }

  const value = parseValue();
  skipWhitespace();
  if (pos < src.length) fail("JSON 结束后还有多余内容");
  return value;
}

/**
 * 序列化 JSON，RawNumber 输出裸数字字面量。
 * 语义与 JSON.stringify(value, null, space) 对齐：toJSON、undefined 省略、
 * 数组里的 undefined 转 null、NaN/Infinity 转 null、循环引用抛 TypeError。
 */
export function stringifyJson(value, space = 0) {
  const indent = normalizeSpace(space);
  const stack = [];

  function joinItems(open, close, items, currentIndent, nextIndent) {
    if (items.length === 0) return open + close;
    if (!indent) return `${open}${items.join(",")}${close}`;
    return `${open}\n${items.map((item) => nextIndent + item).join(",\n")}\n${currentIndent}${close}`;
  }

  function serialize(input, currentIndent) {
    let val = input;
    if (val instanceof RawNumber) return val.raw;
    if (val !== null && typeof val === "object" && typeof val.toJSON === "function") {
      val = val.toJSON();
      if (val instanceof RawNumber) return val.raw;
    }
    if (val === null) return "null";
    switch (typeof val) {
      case "string":
        return JSON.stringify(val);
      case "number":
        return Number.isFinite(val) ? String(val) : "null";
      case "boolean":
        return val ? "true" : "false";
      case "bigint":
        return String(val);
      case "object":
        break;
      default:
        return undefined;
    }
    if (stack.includes(val)) throw new TypeError("Converting circular structure to JSON");
    stack.push(val);
    const nextIndent = currentIndent + indent;
    let out;
    if (Array.isArray(val)) {
      const items = val.map((item) => {
        const text = serialize(item, nextIndent);
        return text === undefined ? "null" : text;
      });
      out = joinItems("[", "]", items, currentIndent, nextIndent);
    } else {
      const entries = [];
      for (const key of Object.keys(val)) {
        const text = serialize(val[key], nextIndent);
        if (text === undefined) continue;
        entries.push(`${JSON.stringify(key)}:${indent ? " " : ""}${text}`);
      }
      out = joinItems("{", "}", entries, currentIndent, nextIndent);
    }
    stack.pop();
    return out;
  }

  return serialize(value, "");
}

function normalizeSpace(space) {
  if (typeof space === "number") {
    const width = Math.min(10, Math.max(0, Math.trunc(space)));
    return " ".repeat(width);
  }
  if (typeof space === "string") return space.slice(0, 10);
  return "";
}
