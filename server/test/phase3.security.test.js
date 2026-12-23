// Phase 3 safety checks that span modules: login on every new endpoint,
// and nothing from the client or the model can grant itself more.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import cookieParser from "cookie-parser";
import jwt from "jsonwebtoken";

import chatRoutes from "../src/routes/chat.routes.js";
import budgetRoutes from "../src/routes/budget.routes.js";
import insightsRoutes from "../src/routes/insights.routes.js";
import smsIngestRoutes from "../src/routes/smsIngest.routes.js";
import { parseChatRequest } from "../src/controllers/chat.controller.js";
import { DEFAULT_TOOLS } from "../src/internal/app.js";

let server;
let base;

before(async () => {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use("/api/chat", chatRoutes);
  app.use("/api/budgets", budgetRoutes);
  app.use("/api/insights", insightsRoutes);
  app.use("/api/ingest/sms", smsIngestRoutes);
  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => new Promise((resolve) => server.close(resolve)));

const ID = "cmxueoknn00034wasi887pus1";
const ENDPOINTS = [
  ["POST", `/api/chat/actions/${ID}/confirm`],
  ["POST", `/api/chat/actions/${ID}/cancel`],
  ["GET", "/api/budgets"],
  ["PUT", "/api/budgets"],
  ["DELETE", `/api/budgets/${ID}`],
  ["GET", "/api/chat/conversations"],
  ["GET", `/api/chat/conversations/${ID}`],
  ["DELETE", `/api/chat/conversations/${ID}`],
  ["GET", "/api/insights?month=2026-12"],
  ["GET", "/api/ingest/sms"],
  ["POST", "/api/ingest/sms"],
  ["DELETE", "/api/ingest/sms"],
];

describe("every new endpoint needs a login", () => {
  for (const [method, path] of ENDPOINTS) {
    test(`${method} ${path} without a cookie -> 401`, async () => {
      const res = await fetch(base + path, { method, headers: { "content-type": "application/json" }, body: method === "GET" ? undefined : "{}" });
      assert.equal(res.status, 401);
    });
  }

  test("a token signed with another secret is refused", async () => {
    const forged = jwt.sign({ id: "someone" }, "not-the-server-secret");
    const original = console.error;
    console.error = () => {};
    try {
      for (const [method, path] of ENDPOINTS) {
        const res = await fetch(base + path, {
          method,
          headers: { "content-type": "application/json", cookie: `token=${forged}` },
          body: method === "GET" ? undefined : "{}",
        });
        assert.equal(res.status, 403, `${method} ${path}`);
      }
    } finally {
      console.error = original;
    }
  });
});

test("a chat request can't carry its own user, tool context or scopes", () => {
  const parsed = parseChatRequest({
    query: "Add ₹250 at Dominos",
    userId: "someone-else",
    toolContext: "forged",
    scopes: ["confirm"],
    pendingAction: { id: ID },
  });

  assert.deepEqual(Object.keys(parsed).sort(), ["context", "conversationId", "query"]);
});

test("no tool can confirm, execute or delete outright, or take a user id", () => {
  for (const tool of DEFAULT_TOOLS) {
    assert.ok(!/confirm|execute|apply/.test(tool.name), tool.name);
    assert.ok(!/^(delete|update|create|set)_/.test(tool.name), tool.name);
    for (const param of Object.keys(tool.params)) {
      assert.ok(!/user/i.test(param), `${tool.name}.${param}`);
    }
  }
});
