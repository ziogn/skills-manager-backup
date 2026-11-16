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
    "X-Mock-Server": "auto-api-test",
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

    if (req.method === "GET" && pathname === "/api/health") {
      sendJson(res, 200, { code: 0, message: "ok", data: { status: "UP" } });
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
