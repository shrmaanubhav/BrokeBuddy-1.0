import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { ToolArgumentError, parseToolArgs, toJsonSchema } from "../src/internal/toolArgs.js";
import { MAX_ROWS, getTransactionTool, searchTransactionsTool } from "../src/internal/tools/transactions.js";

const fieldsOf = (fn) => {
  try {
    fn();
  } catch (error) {
    assert.ok(error instanceof ToolArgumentError, `expected ToolArgumentError, got ${error}`);
    return error.fields;
  }
  assert.fail("expected a ToolArgumentError");
};

describe("parseToolArgs", () => {
  const params = searchTransactionsTool.params;

  test("an argument the tool doesn't have is refused (seen live from gpt-oss-120b)", () => {
    const fields = fieldsOf(() => parseToolArgs({ start_date: "2026-12-01", userId: "someone-else" }, params));

    assert.deepEqual(fields, { userId: "is not an argument of this tool" });
  });

  test("defaults apply and text is trimmed", () => {
    assert.deepEqual(parseToolArgs({ text: "  zepto " }, params), { text: "zepto", limit: 10 });
  });

  test("no arguments at all is fine for a tool with only optional ones", () => {
    assert.deepEqual(parseToolArgs(undefined, params), { limit: 10 });
  });

  test("every problem is reported together", () => {
    const fields = fieldsOf(() =>
      parseToolArgs(
        { category: "FOOD", start_date: "2026-02-31", min_amount: "100", limit: 500, direction: "out" },
        params
      )
    );

    assert.deepEqual(Object.keys(fields).sort(), ["category", "direction", "limit", "min_amount", "start_date"]);
  });

  test("dates must be plain calendar dates", () => {
    for (const value of ["2026-12-01T00:00:00Z", "01/12/2026", "2026-13-01", "yesterday"]) {
      assert.ok("start_date" in fieldsOf(() => parseToolArgs({ start_date: value }, params)), value);
    }
  });

  test("required arguments", () => {
    assert.deepEqual(fieldsOf(() => parseToolArgs({}, getTransactionTool.params)), { id: "is required" });
  });

  test("non-object arguments are refused", () => {
    for (const args of ["x", 5, [], true]) {
      assert.ok("arguments" in fieldsOf(() => parseToolArgs(args, params)));
    }
  });
});

describe("toJsonSchema", () => {
  test("the model sees the same rules that are enforced", () => {
    const schema = toJsonSchema(searchTransactionsTool.params);

    assert.equal(schema.additionalProperties, false);
    assert.deepEqual(schema.required, []);
    assert.deepEqual(schema.properties.direction.enum, ["spent", "received", null]);
    assert.equal(schema.properties.limit.maximum, MAX_ROWS);
    assert.equal(schema.properties.start_date.format, "date");
    assert.deepEqual(toJsonSchema(getTransactionTool.params).required, ["id"]);
  });

  test("optional arguments accept null (gpt-oss sends it; Groq rejects calls that don't match)", () => {
    const schema = toJsonSchema(searchTransactionsTool.params);

    assert.deepEqual(schema.properties.text.type, ["string", "null"]);
    assert.deepEqual(schema.properties.direction.type, ["string", "null"]);
    assert.ok(schema.properties.direction.enum.includes(null));
    assert.equal(toJsonSchema(getTransactionTool.params).properties.id.type, "string");
    assert.deepEqual(parseToolArgs({ text: null, direction: null, limit: null }, searchTransactionsTool.params), { limit: 10 });
  });
});

/** Services that record what they were asked, returning fixed rows. */
const stubServices = (rows, nicknames = {}) => {
  const seen = {};
  return {
    seen,
    services: {
      transactions: {
        searchTransactions: async (userId, filters) => {
          Object.assign(seen, { userId, filters });
          return rows;
        },
        getTransactionById: async (userId, id) => {
          Object.assign(seen, { userId, id });
          return rows.find((row) => row.id === id && row.userId === userId) ?? null;
        },
      },
      nicknames: {
        getUserNicknamesMap: async (userId) => {
          seen.nicknamesFor = userId;
          return nicknames;
        },
      },
    },
  };
};

const row = (id, amount, debited, date, extra = {}) => ({
  id,
  userId: "user-1",
  amount,
  debited,
  transactionDate: new Date(`${date}T00:00:00.000Z`),
  category: "DINING",
  merchant: "Swiggy",
  upiId: "swiggy@upi",
  source: "EMAIL",
  notes: "late dinner",
  upiReference: "ref",
  ...extra,
});

const run = (tool, args, services) => tool.handler("user-1", parseToolArgs(args, tool.params), { services });

describe("search_transactions", () => {
  const rows = [
    row("t1", 320, true, "2026-12-18"),
    row("t2", 1200, true, "2026-12-10", { merchant: null, upiId: "rahul-k@okaxis" }),
    row("t3", 40000, false, "2026-12-01", { merchant: "Salary", category: "OTHER" }),
  ];

  test("maps arguments onto the existing search service, for the context's user", async () => {
    const { services, seen } = stubServices(rows);

    await run(searchTransactionsTool, { text: "swiggy", category: "DINING", direction: "spent", start_date: "2026-12-01", end_date: "2026-12-18" }, services);

    assert.equal(seen.userId, "user-1");
    assert.equal(seen.nicknamesFor, "user-1");
    assert.deepEqual(seen.filters, {
      query: "swiggy",
      category: "DINING",
      debited: true,
      startDate: "2026-12-01",
      endDate: "2026-12-18T23:59:59.999Z",
    });
  });

  test("returns sums over every match, but only `limit` rows", async () => {
    const { services } = stubServices(rows);

    const result = await run(searchTransactionsTool, { limit: 1 }, services);

    assert.equal(result.count, 3);
    assert.equal(result.total_spent, 1520);
    assert.equal(result.total_received, 40000);
    assert.equal(result.transactions.length, 1);
    assert.equal(result.truncated, true);
  });

  test("rows carry the payee name the user sees, and no internal fields", async () => {
    const { services } = stubServices(rows, { "rahul-k@okaxis": "Rahul" });

    const result = await run(searchTransactionsTool, {}, services);

    assert.deepEqual(result.transactions[1], {
      id: "t2",
      date: "2026-12-10",
      amount: 1200,
      direction: "spent",
      category: "DINING",
      payee: "Rahul",
      source: "EMAIL",
    });
    const sent = JSON.stringify(result);
    for (const hidden of ["user-1", "late dinner", "upiReference"]) {
      assert.ok(!sent.includes(hidden), `${hidden} should not be in tool results`);
    }
  });

  test("amount range filters rows and sums", async () => {
    const { services } = stubServices(rows);

    const result = await run(searchTransactionsTool, { min_amount: 300, max_amount: 1500 }, services);

    assert.deepEqual(result.transactions.map((tx) => tx.id), ["t1", "t2"]);
    assert.equal(result.total_received, 0);
  });

  test("sums are rounded to paise", async () => {
    const { services } = stubServices([row("a", 0.1, true, "2026-12-01"), row("b", 0.2, true, "2026-12-01")]);

    assert.equal((await run(searchTransactionsTool, {}, services)).total_spent, 0.3);
  });

  test("backwards ranges are refused", async () => {
    const { services } = stubServices(rows);

    await assert.rejects(run(searchTransactionsTool, { start_date: "2026-12-10", end_date: "2026-12-01" }, services), (error) => {
      assert.deepEqual(error.fields, { end_date: "must not be before start_date" });
      return true;
    });
    await assert.rejects(run(searchTransactionsTool, { min_amount: 500, max_amount: 100 }, services), ToolArgumentError);
  });
});

describe("get_transaction", () => {
  const rows = [row("t1", 320, true, "2026-12-18"), row("other", 999, true, "2026-12-18", { userId: "user-2" })];

  test("returns the user's own transaction with notes", async () => {
    const { services } = stubServices(rows);

    const result = await run(getTransactionTool, { id: "t1" }, services);

    assert.equal(result.found, true);
    assert.equal(result.transaction.notes, "late dinner");
    assert.equal(result.transaction.payee, "Swiggy");
    assert.ok(!("userId" in result.transaction));
  });

  test("another user's transaction is simply not found", async () => {
    const { services, seen } = stubServices(rows);

    assert.deepEqual(await run(getTransactionTool, { id: "other" }, services), { found: false });
    assert.equal(seen.userId, "user-1");
  });
});
