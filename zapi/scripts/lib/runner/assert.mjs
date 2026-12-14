import { evaluate, setPath } from "../dsl.mjs";

export function runAssertions(assertions, scope) {
  return assertions.map((item) => {
    const base = {
      title: item.text,
      expr: item.statement.expr,
      message: item.statement.message,
      origin: item.origin || null,
    };
    try {
      const value = evaluate(item.statement.expr, scope);
      return { ...base, passed: Boolean(value), error: null };
    } catch (err) {
      return { ...base, passed: false, error: err && err.message ? err.message : String(err) };
    }
  });
}

export function runOps(ops, scope) {
  const results = [];
  for (const op of ops) {
    for (const statement of op.statements) {
      const base = {
        op: op.title,
        number: op.number,
        kind: statement.statement.kind,
        source: statement.text,
        origin: op.origin || null,
      };
      try {
        if (statement.statement.kind === "assert") {
          const value = evaluate(statement.statement.expr, scope);
          results.push({ ...base, passed: Boolean(value), message: statement.statement.message, error: null });
        } else {
          const value = evaluate(statement.statement.expr, scope);
          const target = statement.statement.target.replace(/^param\./, "");
          setPath(scope.param, target, value);
          if (scope.assigned) scope.assigned.add(target);
          results.push({ ...base, passed: true, message: `已写入 param.${target}`, error: null });
        }
      } catch (err) {
        results.push({
          ...base,
          passed: false,
          message: statement.statement.message || "",
          error: err && err.message ? err.message : String(err),
        });
      }
    }
  }
  return results;
}
