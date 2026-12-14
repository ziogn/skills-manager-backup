import path from "node:path";
import { TestFileError } from "../parser.mjs";

/** 前置条件递归的共用守卫：runFlow 与 checkTestText 都要拦循环引用，文案只此一份。 */
export const CYCLE_MESSAGE = "前置条件循环引用";

export function enterFlow(ctx, absPath) {
  if (!ctx.stack) ctx.stack = [];
  if (ctx.stack.includes(absPath)) {
    throw new TestFileError(
      `${CYCLE_MESSAGE}：${[...ctx.stack, absPath].map((item) => path.basename(item)).join(" → ")}`,
      { file: absPath },
    );
  }
  ctx.stack.push(absPath);
}
