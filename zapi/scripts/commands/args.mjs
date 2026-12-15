const BOOLEAN_FLAGS = new Set([
  "force",
  "check",
  "json",
  "help",
  "persist-params",
  "prune",
  "assertions",
  "body",
  "full",
]);
const VALUE_FLAGS = new Set(["timeout", "keep", "file", "name", "url", "method"]);
export const ALL_FLAGS = new Set([...BOOLEAN_FLAGS, ...VALUE_FLAGS]);

/** 每个子命令真正认识的选项：拼错的交给 suggestFlag，认识的但用错子命令给明确拒绝。 */
export const COMMAND_FLAGS = {
  new: ["force", "name", "help"],
  "new-doc": ["force", "name", "url", "method", "help"],
  set: ["json", "help"],
  run: ["check", "json", "timeout", "persist-params", "url", "method", "help"],
  results: ["json", "prune", "keep", "help"],
  report: ["json", "file", "body", "full", "assertions", "help"],
};

export class UsageError extends Error {}

export function parseArgs(args, { command = null } = {}) {
  const allowed = command ? new Set(COMMAND_FLAGS[command] || []) : null;
  const positional = [];
  const flags = {};
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "--") {
      positional.push(...args.slice(i + 1));
      break;
    }
    if (arg.startsWith("--")) {
      const body = arg.slice(2);
      const eq = body.indexOf("=");
      const key = eq < 0 ? body : body.slice(0, eq);
      const inline = eq < 0 ? undefined : body.slice(eq + 1);
      if (!ALL_FLAGS.has(key)) {
        throw new UsageError(`未知选项：--${key}${suggestFlag(key)}`);
      }
      if (allowed && !allowed.has(key)) {
        const usable = [...allowed].filter((name) => name !== "help");
        const hint = usable.length > 0 ? `（可用：${usable.map((name) => `--${name}`).join("、")}）` : "（该子命令不接受选项）";
        throw new UsageError(`选项 --${key} 不能用于 ${command} 子命令${hint}`);
      }
      if (inline !== undefined) {
        if (BOOLEAN_FLAGS.has(key)) {
          throw new UsageError(`--${key} 是开关选项，不接受值（实际是 --${key}=${inline}）`);
        }
        flags[key] = inline;
        continue;
      }
      if (BOOLEAN_FLAGS.has(key)) {
        flags[key] = true;
        continue;
      }
      const next = args[i + 1];
      if (next !== undefined && !next.startsWith("--")) {
        flags[key] = next;
        i += 1;
      } else {
        throw new UsageError(`--${key} 需要一个值`);
      }
      continue;
    }
    positional.push(arg);
  }
  return { positional, flags };
}

/** 未知选项时给一个最接近的候选，避免把 --persist-params 拼错后静默失效。 */
function suggestFlag(key) {
  const candidates = [...ALL_FLAGS].filter((flag) => {
    if (Math.abs(flag.length - key.length) > 3) return false;
    return flag.startsWith(key.slice(0, 3)) || key.startsWith(flag.slice(0, 3));
  });
  if (candidates.length === 0) return "";
  return `（是想写 --${candidates[0]} 吗？）`;
}

