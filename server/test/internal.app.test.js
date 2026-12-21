import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";

import { createInternalApp } from "../src/internal/app.js";
import { SCOPES, mintToolContext } from "../src/internal/toolContext.js";

const INTERNAL = process.env.INTERNAL_API_TOKEN;

describe("internal tool API over HTTP", () => {
  let server;
  let base;
  const logs = [];
  const searches = [];

  before(async () => {
    const services = {
      transactions: {
        searchTransactions: async (userId, filters) => {
          searches.push({ userId, filters });
          return [];
        },
        getTransactionById: async () => null,
      },
      nicknames: { getUserNicknamesMap: async () => ({}) },
    };
    const failing = {
      name: "always_fails",
      scope: SCOPES.READ,
      description: "test tool",
      params: {},
      handler: async () => {
        throw new Error("db down: secret detail");
      },
    };
    const writer = { name: "write_thing", scope: "write", description: "test tool", params: {}, handler: async () => ({}) };

    const { DEFAULT_TOOLS } = await import("../src/internal/app.js");
    const app = createInternalApp({
      tools: [...DEFAULT_TOOLS, failing, writer],
      services,
      log: { info: (line) => logs.push(line), error: () => {} },
    });
    await new Promise((resolve) => {
      server = app.listen(0, "127.0.0.1", resolve);
    });
    base = `http://127.0.0.1:${server.address().port}/internal/tools`;
  });

  after(() => new Promise((resolve) => server.close(resolve)));

  const call = async (name, args, { internal = INTERNAL, context = mintToolContext({ userId: "user-1", requestId: "rid-7" }) } = {}) => {
    const headers = { "content-type": "application/json" };
    if (internal) headers["X-Internal-Token"] = internal;
    if (context) headers["X-Tool-Context"] = context;
    const res = await fetch(`${base}/${name}`, { method: "POST", headers, body: JSON.stringify({ args }) });
    return { status: res.status, body: await res.json() };
  };

  test("lists tool definitions for the model", async () => {
    const res = await fetch(base, { headers: { "X-Internal-Token": INTERNAL } });
    const { tools } = await res.json();

    assert.equal(res.status, 200);
    const search = tools.find((tool) => tool.name === "search_transactions");
    assert.equal(search.parameters.additionalProperties, false);
    assert.ok(search.description.length > 20);
    assert.ok(!JSON.stringify(tools).includes("handler"));
  });

  test("runs a tool for the user named in the tool context", async () => {
    const { status, body } = await call("search_transactions", { text: "zepto" });

    assert.equal(status, 200);
    assert.deepEqual(body.result, { count: 0, total_spent: 0, total_received: 0, transactions: [], truncated: false });
    assert.equal(searches.at(-1).userId, "user-1");
  });

  test("a user id in the arguments is refused, not used", async () => {
    const { status, body } = await call("search_transactions", { userId: "user-2" });

    assert.equal(status, 422);
    assert.deepEqual(body.error.fields, { userId: "is not an argument of this tool" });
  });

  test("without the internal token: 401, even for the definitions", async () => {
    assert.equal((await call("search_transactions", {}, { internal: null })).status, 401);
    assert.equal((await call("search_transactions", {}, { internal: "x".repeat(48) })).status, 401);
    assert.equal((await fetch(base)).status, 401);
  });

  test("without a valid tool context: 401", async () => {
    assert.equal((await call("search_transactions", {}, { context: null })).body.error.code, "TOOL_CONTEXT_INVALID");
    assert.equal((await call("search_transactions", {}, { context: "forged.token.value" })).status, 401);
  });

  test("unknown tool: 404", async () => {
    const { status, body } = await call("delete_everything", {});

    assert.equal(status, 404);
    assert.equal(body.error.code, "UNKNOWN_TOOL");
  });

  test("a read-only context can't propose changes", async () => {
    const { status, body } = await call("propose_create_transaction", { amount: 250, date: "2026-12-21" });

    assert.equal(status, 403);
    assert.equal(body.error.code, "TOOL_NOT_ALLOWED");
  });

  test("no tool can carry out a change: there is none to call", async () => {
    const res = await fetch(base, { headers: { "X-Internal-Token": INTERNAL } });
    const names = (await res.json()).tools.map((tool) => tool.name);

    for (const name of names) {
      assert.ok(!/confirm|execute|apply|delete_|create_transaction$|update_/.test(name) || name.startsWith("propose_"), name);
    }
  });

  test("a read-only context can't run a write tool", async () => {
    const { status, body } = await call("write_thing", {});

    assert.equal(status, 403);
    assert.equal(body.error.code, "TOOL_NOT_ALLOWED");
  });

  test("invalid arguments: 422 with a message per field, for the model to fix", async () => {
    const { status, body } = await call("search_transactions", { start_date: "2026-02-31", limit: 100 });

    assert.equal(status, 422);
    assert.deepEqual(Object.keys(body.error.fields).sort(), ["limit", "start_date"]);
  });

  test("a failing tool is a 500 without internal details", async () => {
    const { status, body } = await call("always_fails", {});

    assert.equal(status, 500);
    assert.deepEqual(body, { error: { code: "TOOL_FAILED", message: "The tool failed" } });
  });

  test("malformed JSON: 400", async () => {
    const res = await fetch(`${base}/search_transactions`, {
      method: "POST",
      headers: { "content-type": "application/json", "X-Internal-Token": INTERNAL },
      body: "{not json",
    });

    assert.equal(res.status, 400);
  });

  test("logs say which tool ran and how, but never the arguments", async () => {
    await call("search_transactions", { text: "very private search" });

    const line = logs.at(-1);
    assert.match(line, /rid=rid-7 tool=search_transactions status=200 outcome=ok ms=\d+/);
    assert.ok(!logs.join("\n").includes("very private search"));
  });

  test("refuses to start without a strong internal token", () => {
    assert.throws(() => createInternalApp({ internalToken: "short" }), /INTERNAL_API_TOKEN/);
    assert.throws(() => createInternalApp({ internalToken: "" }), /INTERNAL_API_TOKEN/);
  });
});
