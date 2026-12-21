import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import express from "express";

import {
  DEV_USER_ID,
  LIMITS,
  createDevChatRouter,
  isDevChatEnabled,
  localOnly,
  validateDevChatBody,
} from "../src/routes/devChat.routes.js";
import { AssistantError } from "../src/services/parser.service.js";
import { fakeResponse } from "./helpers.js";

describe("when the dev chat route exists", () => {
  test("only with DEV_CHAT_ENABLED=true outside production", () => {
    assert.equal(isDevChatEnabled({ DEV_CHAT_ENABLED: "true", NODE_ENV: "development" }), true);
    assert.equal(isDevChatEnabled({ DEV_CHAT_ENABLED: "true" }), true);
  });

  test("never in production, even with the flag", () => {
    assert.equal(isDevChatEnabled({ DEV_CHAT_ENABLED: "true", NODE_ENV: "production" }), false);
  });

  test("off by default and for anything but exactly 'true'", () => {
    for (const value of [undefined, "", "false", "1", "TRUE", "yes"]) {
      assert.equal(isDevChatEnabled({ DEV_CHAT_ENABLED: value, NODE_ENV: "development" }), false, String(value));
    }
  });
});

describe("localOnly", () => {
  const run = (remoteAddress) => {
    const res = fakeResponse();
    let passed = false;
    localOnly({ socket: { remoteAddress } }, res, () => (passed = true));
    return { passed, res };
  };

  test("lets requests from this machine through", () => {
    for (const address of ["127.0.0.1", "::1", "::ffff:127.0.0.1"]) {
      assert.equal(run(address).passed, true, address);
    }
  });

  test("refuses any other address, including Docker and LAN", () => {
    for (const address of ["172.18.0.3", "192.168.1.20", "10.0.0.5", "::ffff:172.18.0.1", undefined]) {
      const { passed, res } = run(address);
      assert.equal(passed, false, String(address));
      assert.equal(res.statusCode, 403);
    }
  });
});

describe("validateDevChatBody", () => {
  test("accepts the web app's dev payload", () => {
    assert.equal(validateDevChatBody({ query: "hi", transactions: [{ id: "a" }], nicknames: { "a@upi": "A" } }), null);
    assert.equal(validateDevChatBody({ query: "hi" }), null);
  });

  test("rejects malformed mock data", () => {
    assert.ok(validateDevChatBody(null));
    assert.ok(validateDevChatBody([]));
    assert.ok(validateDevChatBody({ transactions: "x" }));
    assert.ok(validateDevChatBody({ transactions: [1, 2] }));
    assert.ok(validateDevChatBody({ nicknames: [] }));
    assert.ok(validateDevChatBody({ nicknames: { "a@upi": 5 } }));
  });

  test("caps the amount of mock data", () => {
    const many = Array.from({ length: LIMITS.transactions + 1 }, (_, i) => ({ id: String(i) }));
    assert.match(validateDevChatBody({ transactions: many }), /At most/);
  });
});

describe("POST /api/dev/chat over HTTP", () => {
  let server;
  let base;
  const seen = [];
  let failWith = null;

  before(async () => {
    const parser = {
      chat: async (payload, options) => {
        seen.push({ payload, options });
        if (failWith) throw failWith;
        return { response: "ok" };
      },
      // The default engine is the agent; dev chat must never use it (no database user).
      agentChat: async () => {
        throw new Error("dev chat must use the legacy engine");
      },
    };

    const app = express();
    app.use(express.json());
    app.use("/api/dev/chat", createDevChatRouter({ parser }));
    await new Promise((resolve) => {
      server = app.listen(0, "127.0.0.1", resolve);
    });
    base = `http://127.0.0.1:${server.address().port}/api/dev/chat`;
  });

  after(() => new Promise((resolve) => server.close(resolve)));

  const post = async (body) => {
    const res = await fetch(base, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };

  test("goes through the real chat path with the browser's mock data", async () => {
    const result = await post({
      query: "  how much did I pay Swiggy Food?  ",
      context: { page: "dashboard" },
      transactions: [
        { id: "t1", amount: 320, debited: true, merchant: "Swiggy", upiId: "swiggy@upi", transactionDate: "2026-12-18T10:15:00.000Z", category: "Food", notes: "secret" },
      ],
      nicknames: { "swiggy@upi": "Swiggy Food" },
    });

    assert.equal(result.status, 200);
    // Legacy engine, nothing stored: no conversation, no Confirm card.
    assert.deepEqual(result.body, { response: "ok", conversationId: null, pendingAction: null });

    const { payload, options } = seen.at(-1);
    assert.equal(payload.query, "how much did I pay Swiggy Food?");
    assert.deepEqual(payload.context, { page: "dashboard" });
    assert.equal(payload.transactions[0].displayName, "Swiggy Food", "nickname resolved by the real payee rule");
    assert.ok(!("notes" in payload.transactions[0]), "same field allow-list as /api/chat");
    assert.match(options.requestId, /^[0-9a-f-]{36}$/);
  });

  test("an empty query is a 400 from the shared chat handler", async () => {
    const result = await post({ query: "   ", transactions: [] });

    assert.equal(result.status, 400);
    assert.equal(result.body.message, "Query is required");
  });

  test("bad mock data is a 400 before Python is called", async () => {
    const before = seen.length;
    const result = await post({ query: "hi", transactions: "nope" });

    assert.equal(result.status, 400);
    assert.equal(seen.length, before);
  });

  test("assistant failures are reported like /api/chat", async (t) => {
    t.mock.method(console, "warn", () => {});
    failWith = new AssistantError("ASSISTANT_BUSY");
    try {
      const result = await post({ query: "hi" });

      assert.equal(result.status, 503);
      assert.equal(result.body.code, "ASSISTANT_BUSY");
    } finally {
      failWith = null;
    }
  });

  test("the dev user id is fixed, never taken from the request", async () => {
    // The chat handler reads req.user; a body field must not override it.
    await post({ query: "hi", user: { id: "victim" }, userId: "victim" });

    assert.ok(!JSON.stringify(seen.at(-1).payload).includes("victim"));
    assert.equal(DEV_USER_ID, "dev-mode-user");
  });
});
