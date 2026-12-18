/** 单个步骤执行期的错误：与解析期的 TestFileError 区分开。 */
export class StepError extends Error {
  constructor(message) {
    super(message);
    this.name = "StepError";
  }
}
