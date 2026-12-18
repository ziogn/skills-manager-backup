export const SECTION_NAMES = ["公共参数声明", "前置条件", "测试流程"];

export const STEP_SECTION_NAMES = [
  "所属条件分支",
  "url",
  "请求头参数",
  "path 参数",
  "query 参数",
  "param 参数",
  "请求体参数",
  "断言",
  "前置操作",
  "后置操作",
];

/** 条件步骤只允许这两个四级标题；「条件」段写判断用的 DSL。 */
export const CONDITION_STEP_SECTION_NAMES = ["所属条件分支", "条件"];

export const API_DOC_SECTION_NAMES = [
  "url",
  "请求头参数",
  "path 参数",
  "query 参数",
  "param 参数",
  "请求体参数",
  "响应体结构",
  "响应体示例",
  "断言",
  "前置操作",
  "后置操作",
];

/** 引用接口文档的步骤里，允许叠加的段（其余接口段以文档为准）。 */
export const DOC_OVERLAY_SECTION_NAMES = ["断言", "前置操作", "后置操作"];

/** 引用接口文档的步骤里，允许按参数名覆盖文档的段；`url` 不在其中，只能来自文档。 */
export const DOC_OVERRIDE_SECTION_NAMES = [
  "请求头参数",
  "path 参数",
  "query 参数",
  "param 参数",
  "请求体参数",
];

export const PARAM_TABLE_HEADER = ["参数名", "参数类型", "是否必填", "参数描述", "参数示例"];

export const STEP_SECTION_ALIASES = new Map([
  ["所属条件分支", "所属条件分支"],
  ["条件", "条件"],
  ["url", "url"],
  ["请求头参数", "请求头参数"],
  ["path参数", "path 参数"],
  ["query参数", "query 参数"],
  ["param参数", "param 参数"],
  ["请求体参数", "请求体参数"],
  ["断言", "断言"],
  ["前置操作", "前置操作"],
  ["后置操作", "后置操作"],
]);

export const TYPE_ALIASES = new Map([
  ["string", "string"],
  ["字符串", "string"],
  ["str", "string"],
  ["text", "string"],
  ["number", "number"],
  ["数字", "number"],
  ["float", "number"],
  ["double", "number"],
  ["integer", "integer"],
  ["int", "integer"],
  ["整数", "integer"],
  ["boolean", "boolean"],
  ["bool", "boolean"],
  ["布尔", "boolean"],
  ["object", "object"],
  ["对象", "object"],
  ["json", "object"],
  ["array", "array"],
  ["数组", "array"],
  ["list", "array"],
  ["null", "null"],
  ["空", "null"],
  ["file", "file"],
  ["文件", "file"],
  ["upload", "file"],
  ["binary", "file"],
  ["enum", "enum"],
  ["枚举", "enum"],
]);

/**
 * 解析 Markdown 测试文件。
 * @param {string} text 文件内容
 * @param {string} filePath 文件路径（用于标题同名校验与报错定位）
 * @param {{ requireTitleMatch?: boolean }} [options]
 */
