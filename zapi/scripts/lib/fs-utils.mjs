/** 文件系统小工具：多处共用的判断，避免每个模块各写一份。 */

import fs from "node:fs/promises";

export async function isFile(target) {
  try {
    const stat = await fs.stat(target);
    return stat.isFile();
  } catch {
    return false;
  }
}
