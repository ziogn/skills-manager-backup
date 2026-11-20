#!/usr/bin/env node
// 本地 mock 服务：仅用于 examples/ 示例，不连接任何真实业务系统。
// 启动：node examples/mock-server.mjs
// 端口：MOCK_PORT（默认 8787），监听 127.0.0.1。
import http from "node:http";

const PORT = Number(process.env.MOCK_PORT || 8787);
const HOST = process.env.MOCK_HOST || "127.0.0.1";
const TOKEN = "mock-token-0001";
let orderSeq = 0;

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "X-Mock-Server": "zapi",
  });
  res.end(body);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
    });
    req.on("end", () => {
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

function readRaw(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
    });
    req.on("end", () => resolve(raw));
    req.on("error", reject);
  });
}

function readBuffer(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

/** 极简 multipart 解析：只取字段名、文件名与大小，够示例断言用。 */
function parseMultipart(buffer, boundary) {
  const raw = buffer.toString("latin1");
  const fields = {};
  const files = [];
  for (const part of raw.split(`--${boundary}`)) {
    const split = part.indexOf("\r\n\r\n");
    if (split < 0) continue;
    const head = part.slice(0, split);
    const body = part.slice(split + 4, part.lastIndexOf("\r\n"));
    const name = /name="([^"]*)"/.exec(head);
    if (!name) continue;
    const filename = /filename="([^"]*)"/.exec(head);
    if (filename) {
      files.push({ name: name[1], filename: filename[1], size: Buffer.byteLength(body, "latin1") });
    } else {
      fields[name[1]] = Buffer.from(body, "latin1").toString("utf8");
    }
  }
  return { fields, files };
}

function authorized(req) {
  return req.headers.token === TOKEN;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || HOST}`);
  const pathname = url.pathname;
  try {
    if (req.method === "POST" && pathname === "/api/auth/login") {
      const body = await readJson(req);
      if (!body.username || !body.password) {
        sendJson(res, 400, { code: 400, message: "username/password 不能为空" });
        return;
      }
      sendJson(res, 200, {
        code: 0,
        message: "ok",
        data: { token: TOKEN, user: { id: 1, name: "张三" } },
      });
      return;
    }

    // 表单端点：验证接口文档「param 参数」按 application/x-www-form-urlencoded 发送。
    if (req.method === "POST" && pathname === "/api/form/echo") {
      const raw = await readRaw(req);
      const params = new URLSearchParams(raw);
      sendJson(res, 200, {
        code: 0,
        message: "ok",
        data: {
          echo: params.get("name"),
          contentType: req.headers["content-type"] || "",
          keys: [...params.keys()],
        },
      });
      return;
    }

    // 上传端点：验证接口文档「param 参数」按 multipart/form-data 发送、file 类型参数读本地文件。
    if (req.method === "POST" && pathname === "/api/upload") {
      const contentType = req.headers["content-type"] || "";
      const boundary = /boundary=(.+)$/.exec(contentType);
      if (!boundary) {
        sendJson(res, 400, { code: 400, message: "缺少 multipart boundary" });
        return;
      }
      const { fields, files } = parseMultipart(await readBuffer(req), boundary[1]);
      sendJson(res, 200, {
        code: 0,
        message: "ok",
        data: { fields, files, contentType },
      });
      return;
    }

    if (req.method === "GET" && pathname === "/api/health") {
      sendJson(res, 200, { code: 0, message: "ok", data: { status: "UP" } });
      return;
    }

    // 开关端点：验证条件步骤按接口结果走不同分支（beta 关闭、stable 开启）。
    if (req.method === "GET" && /^\/api\/flags\/[\w-]+$/.test(pathname)) {
      const name = pathname.split("/").pop();
      const flags = { beta: false, stable: true };
      if (!(name in flags)) {
        sendJson(res, 404, { code: 404, message: "flag not found" });
        return;
      }
      sendJson(res, 200, { code: 0, message: "ok", data: { name, enabled: flags[name] } });
      return;
    }

    if (req.method === "GET" && /^\/api\/users\/\d+$/.test(pathname)) {
      if (!authorized(req)) {
        sendJson(res, 401, { code: 401, message: "unauthorized" });
        return;
      }
      const id = Number(pathname.split("/").pop());
      sendJson(res, 200, {
        code: 0,
        message: "ok",
        data: { id, name: "张三", email: "zhangsan@example.com" },
      });
      return;
    }

    if (req.method === "GET" && pathname === "/api/orders") {
      if (!authorized(req)) {
        sendJson(res, 401, { code: 401, message: "unauthorized" });
        return;
      }
      const pageNum = Number(url.searchParams.get("pageNum") || 1);
      const pageSize = Number(url.searchParams.get("pageSize") || 10);
      sendJson(res, 200, {
        code: 0,
        message: "ok",
        data: {
          pageNum,
          pageSize,
          total: 2,
          records: [
            { orderId: "A001", value: 10 },
            { orderId: "A002", value: 20 },
          ],
        },
      });
      return;
    }

    if (req.method === "POST" && pathname === "/api/orders") {
      if (!authorized(req)) {
        sendJson(res, 401, { code: 401, message: "unauthorized" });
        return;
      }
      const body = await readJson(req);
      orderSeq += 1;
      sendJson(res, 200, {
        code: 0,
        message: "ok",
        data: {
          orderId: `ORD-${String(orderSeq).padStart(4, "0")}`,
          userId: body.userId,
          amount: body.amount,
          remark: body.remark ?? null,
        },
      });
      return;
    }

    sendJson(res, 404, { code: 404, message: "not found" });
  } catch (err) {
    sendJson(res, 500, { code: 500, message: err.message });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`mock server: http://${HOST}:${PORT}`);
  console.log("仅用于 examples/ 示例，不连接任何真实业务系统。");
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
  });
}
