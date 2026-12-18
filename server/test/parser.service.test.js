import { test, describe, before, after, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";

import { importFresh, startFakePython } from "./helpers.js";

const TOKEN = process.env.INTERNAL_API_TOKEN;

describe("startup", () => {
  let saved;
  beforeEach(() => (saved = process.env.INTERNAL_API_TOKEN));
  afterEach(() => (process.env.INTERNAL_API_TOKEN = saved));

  for (const [label, value] of [["missing", undefined], ["too short", "short"]]) {
    test(`refuses to load with ${label} INTERNAL_API_TOKEN`, async () => {
      if (value === undefined) delete process.env.INTERNAL_API_TOKEN;
      else process.env.INTERNAL_API_TOKEN = value;

      await assert.rejects(importFresh("services/parser.service.js"), /INTERNAL_API_TOKEN must be set/);
    });
  }
});

describe("calls to the Python service", () => {
  let python;
  let parser;

  before(async () => {
    python = await startFakePython(({ url, body }) => {
      if (url === "/expense") return { status: 200, body: { Transactions: [{ COST: 1 }, { COST: 2 }] } };
      if (body.query === "busy") return { status: 503, body: { error: "LLM_UNAVAILABLE" } };
      if (body.query === "boom") return { status: 500, body: { error: "ASSISTANT_ERROR" } };
      if (body.query === "unauth") return { status: 401, body: { detail: "Unauthorized" } };
      return { status: 200, body: { response: `ok: ${body.query}` } };
    });
    process.env.PYTHON_API_URL = python.url;
    parser = await importFresh("services/parser.service.js");
  });

  after(() => python.close());

  test("chat returns Python's body and sends the token and request id", async () => {
    const data = await parser.chat({ query: "hello" }, { requestId: "rid-123" });
    const sent = python.requests.at(-1);

    assert.deepEqual(data, { response: "ok: hello" });
    assert.equal(sent.headers["x-internal-token"], TOKEN);
    assert.equal(sent.headers["x-request-id"], "rid-123");
  });

  test("Gmail parsing returns transactions and sends the token", async (t) => {
    t.mock.method(console, "log", () => {});

    const transactions = await parser.parseExpenses({ userId: "u1" });

    assert.equal(transactions.length, 2);
    assert.equal(python.requests.at(-1).headers["x-internal-token"], TOKEN);
  });

  for (const [query, code] of [
    ["busy", "ASSISTANT_BUSY"],
    ["boom", "ASSISTANT_ERROR"],
    ["unauth", "INTERNAL_AUTH_FAILED"],
  ]) {
    test(`Python answering "${query}" becomes ${code}`, async () => {
      await assert.rejects(parser.chat({ query }), (err) => {
        assert.ok(err instanceof parser.AssistantError);
        assert.equal(err.code, code);
        return true;
      });
    });
  }
});

describe("when Python is down", () => {
  let parser;

  before(async () => {
    process.env.PYTHON_API_URL = "http://127.0.0.1:9"; // nothing listens
    parser = await importFresh("services/parser.service.js");
  });

  test("chat fails with ASSISTANT_UNAVAILABLE", async () => {
    await assert.rejects(parser.chat({ query: "hi" }), { code: "ASSISTANT_UNAVAILABLE" });
  });

  test("Gmail parsing still throws PARSER_UNAVAILABLE for existing callers", async (t) => {
    t.mock.method(console, "error", () => {});

    await assert.rejects(parser.parseExpenses({ userId: "u1" }), { message: "PARSER_UNAVAILABLE" });
  });
});

describe("classifyFailure", () => {
  let classifyFailure;
  before(async () => ({ classifyFailure } = await importFresh("services/parser.service.js")));

  test("axios timeouts become ASSISTANT_TIMEOUT", () => {
    assert.equal(classifyFailure({ code: "ECONNABORTED" }), "ASSISTANT_TIMEOUT");
    assert.equal(classifyFailure({ code: "ETIMEDOUT" }), "ASSISTANT_TIMEOUT");
  });

  test("no response becomes ASSISTANT_UNAVAILABLE", () => {
    assert.equal(classifyFailure({ code: "ECONNREFUSED" }), "ASSISTANT_UNAVAILABLE");
  });

  test("status codes map to their reasons", () => {
    assert.equal(classifyFailure({ response: { status: 401 } }), "INTERNAL_AUTH_FAILED");
    assert.equal(classifyFailure({ response: { status: 503 } }), "ASSISTANT_BUSY");
    assert.equal(classifyFailure({ response: { status: 500 } }), "ASSISTANT_ERROR");
    assert.equal(classifyFailure({ response: { status: 422 } }), "ASSISTANT_ERROR");
  });
});
