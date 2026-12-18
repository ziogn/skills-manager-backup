export class TestFileError extends Error {
  constructor(message, { file = null, line = null } = {}) {
    super(message);
    this.name = "TestFileError";
    this.file = file;
    this.line = line;
  }

  format() {
    const parts = [];
    if (this.file) parts.push(this.file);
    if (this.line != null) parts.push(`第 ${this.line + 1} 行`);
    return parts.length > 0 ? `${parts.join(" ")}：${this.message}` : this.message;
  }
}
