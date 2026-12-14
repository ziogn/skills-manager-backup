/**
 * Markdown 测试文件解析器（barrel）。
 * 章节常量在 parser/sections.mjs，测试流程在 parser/flow.mjs，接口文档在 parser/doc.mjs，
 * 文本与标题工具在 parser/text.mjs；对外 API 与拆分前一致。
 */
export { TestFileError } from "./parser/errors.mjs";
export * from "./parser/sections.mjs";
export * from "./parser/text.mjs";
export * from "./parser/doc.mjs";
export * from "./parser/flow.mjs";
