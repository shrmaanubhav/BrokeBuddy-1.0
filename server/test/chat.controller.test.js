import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { createChatHandler } from "../src/controllers/chat.controller.js";
import { AssistantError } from "../src/services/parser.service.js";
import { fakeResponse } from "./helpers.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Run the handler with a stubbed chat service; console output is captured. */
const runChat = async (t, body, serviceBehaviour) => {
  const calls = [];
  const logs = [];
  const service = {
    chat: async (...args) => {
      calls.push(args);
      return serviceBehaviour();
    },
  };

  t.mock.method(console, "warn", (...args) => logs.push(["warn", args.join(" ")]));
  t.mock.method(console, "error", (...args) => logs.push(["error", args.join(" ")]));

  const res = fakeResponse();
  await createChatHandler(service)({ body, user: { id: "user-1" } }, res);

  return { res, calls, logs };
};

describe("chat controller", () => {
  test("empty query is rejected without calling the service", async (t) => {
    const { res, calls } = await runChat(t, { query: "   " }, () => ({}));

    assert.equal(res.statusCode, 400);
    assert.equal(calls.length, 0);
  });

  test("success returns Python's body", async (t) => {
    const { res } = await runChat(t, { query: "hi" }, () => ({ response: "hello" }));

    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, { response: "hello" });
  });

  test("service gets the user id from auth, the trimmed query, context and a request id", async (t) => {
    const { calls } = await runChat(
      t,
      { query: "  hi  ", context: { page: "dashboard" }, userId: "attacker" },
      () => ({ response: "ok" })
    );

    const [userId, query, context, options] = calls[0];
    assert.equal(userId, "user-1");
    assert.equal(query, "hi");
    assert.deepEqual(context, { page: "dashboard" });
    assert.match(options.requestId, UUID);
  });

  for (const [code, status, message] of [
    ["ASSISTANT_TIMEOUT", 504, "BUD took too long"],
    ["ASSISTANT_BUSY", 503, "BUD is busy"],
    ["ASSISTANT_UNAVAILABLE", 503, "BUD is unavailable"],
    ["ASSISTANT_ERROR", 500, "Failed to process chat request"],
    ["INTERNAL_AUTH_FAILED", 500, "Failed to process chat request"],
  ]) {
    test(`${code} -> ${status} with code and request id, logged with that id`, async (t) => {
      const { res, logs } = await runChat(t, { query: "x" }, () => {
        throw new AssistantError(code, { status: 999 });
      });

      assert.equal(res.statusCode, status);
      assert.equal(res.body.code, code);
      assert.ok(res.body.message.startsWith(message), res.body.message);
      assert.match(res.body.requestId, UUID);
      assert.ok(logs.some(([, line]) => line.includes(res.body.requestId)));
    });
  }

  test("a token mismatch between services is logged as an error", async (t) => {
    const { logs } = await runChat(t, { query: "x" }, () => {
      throw new AssistantError("INTERNAL_AUTH_FAILED");
    });

    assert.ok(logs.some(([level]) => level === "error"));
  });

  test("other errors (e.g. database) return 500 without a misleading code", async (t) => {
    const { res } = await runChat(t, { query: "x" }, () => {
      const err = new Error("db down");
      err.code = "P1001"; // Prisma errors carry a code too
      throw err;
    });

    assert.equal(res.statusCode, 500);
    assert.ok(!("code" in res.body));
    assert.match(res.body.requestId, UUID);
  });
});
