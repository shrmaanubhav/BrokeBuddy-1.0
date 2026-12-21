import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { describeBudget, periodRange, todayInIndia, validateBudgetInput } from "../src/services/budget.service.js";
import { createBudgetHandlers } from "../src/controllers/budget.controller.js";
import { ValidationError } from "../src/services/transaction.validation.js";
import { parseToolArgs } from "../src/internal/toolArgs.js";
import { proposeDeleteBudgetTool, proposeSetBudgetTool } from "../src/internal/tools/budgets.js";
import { DEFAULT_TOOLS } from "../src/internal/app.js";

describe("budget periods", () => {
  test("weeks run Monday to Sunday", () => {
    assert.deepEqual(periodRange("WEEKLY", "2026-12-21"), { start: "2026-12-21", end: "2026-12-27" }); // a Monday
    assert.deepEqual(periodRange("WEEKLY", "2026-12-27"), { start: "2026-12-21", end: "2026-12-27" }); // its Sunday
    assert.deepEqual(periodRange("WEEKLY", "2026-12-31"), { start: "2026-12-28", end: "2027-01-03" }); // across the year
  });

  test("months are calendar months", () => {
    assert.deepEqual(periodRange("MONTHLY", "2026-12-21"), { start: "2026-12-01", end: "2026-12-31" });
    assert.deepEqual(periodRange("MONTHLY", "2028-02-10"), { start: "2028-02-01", end: "2028-02-29" }); // leap year
    assert.deepEqual(periodRange("MONTHLY", "2027-02-28"), { start: "2027-02-01", end: "2027-02-28" });
  });

  test("today is the Indian date", () => {
    assert.equal(todayInIndia(new Date("2026-12-21T18:29:00Z")), "2026-12-21");
    assert.equal(todayInIndia(new Date("2026-12-21T18:31:00Z")), "2026-12-22"); // past midnight in India
  });
});

describe("validateBudgetInput", () => {
  test("accepts any case, and no category means all spending", () => {
    assert.deepEqual(validateBudgetInput({ period: "monthly", category: "dining", amount: 5000 }), { period: "MONTHLY", category: "DINING", amount: 5000 });
    assert.deepEqual(validateBudgetInput({ period: "WEEKLY", amount: "1500.50" }), { period: "WEEKLY", category: null, amount: 1500.5 });
    assert.equal(validateBudgetInput({ period: "WEEKLY", category: "", amount: 1 }).category, null);
  });

  test("rejects bad periods, categories, amounts and unknown fields", () => {
    for (const [data, field] of [
      [{ period: "DAILY", amount: 1 }, "period"],
      [{ period: "WEEKLY", category: "RENT", amount: 1 }, "category"],
      [{ period: "WEEKLY", amount: 0 }, "amount"],
      [{ period: "WEEKLY", amount: 10.555 }, "amount"],
      [{ period: "WEEKLY", amount: 10, userId: "x" }, "userId"],
    ]) {
      assert.throws(() => validateBudgetInput(data), (e) => e instanceof ValidationError && field in e.fields, JSON.stringify(data));
    }
  });

  test("wording", () => {
    assert.equal(describeBudget({ period: "MONTHLY", category: "DINING" }), "monthly Dining budget");
    assert.equal(describeBudget({ period: "WEEKLY", category: null }), "weekly budget for all spending");
  });
});

describe("budget tools", () => {
  const services = (existing = null) => {
    const proposals = [];
    return {
      proposals,
      services: {
        budgets: { find: async () => existing },
        actions: { propose: async (userId, requestId, proposal) => proposals.push({ userId, requestId, ...proposal }) },
      },
    };
  };
  const run = (tool, args, s) => tool.handler("user-1", parseToolArgs(args, tool.params), { services: s, requestId: "rid" });

  test("setting a new budget and changing an existing one", async () => {
    const fresh = services();
    await run(proposeSetBudgetTool, { period: "monthly", category: "DINING", amount: 5000 }, fresh.services);
    assert.deepEqual(fresh.proposals[0], {
      userId: "user-1",
      requestId: "rid",
      kind: "UPSERT_BUDGET",
      payload: { period: "MONTHLY", category: "DINING", amount: 5000 },
      summary: "Set a monthly Dining budget of ₹5,000.00",
    });

    const change = services({ amount: 4000 });
    await run(proposeSetBudgetTool, { period: "weekly", amount: 2500 }, change.services);
    assert.equal(change.proposals[0].summary, "Change the weekly budget for all spending from ₹4,000.00 to ₹2,500.00");
  });

  test("deleting a budget that doesn't exist proposes nothing", async () => {
    const none = services();
    const result = await run(proposeDeleteBudgetTool, { period: "weekly", category: "TRAVEL" }, none.services);
    assert.equal(result.proposed, false);
    assert.equal(none.proposals.length, 0);
  });
});

describe("budget routes", () => {
  const respond = () => ({
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  });

  test("everything is for the logged-in user", async () => {
    const calls = [];
    const handlers = createBudgetHandlers({
      status: async (userId) => (calls.push(["status", userId]), []),
      set: async (userId, data) => (calls.push(["set", userId, data]), { id: "b1" }),
      remove: async (userId, id) => calls.push(["remove", userId, id]),
    });
    const user = { id: "user-1" };

    await handlers.list({ user }, respond());
    await handlers.set({ user, body: { period: "WEEKLY", amount: 10 } }, respond());
    await handlers.remove({ user, params: { id: "cmxueoknn00034wasi887pus1" } }, respond());

    assert.deepEqual(calls, [
      ["status", "user-1"],
      ["set", "user-1", { period: "WEEKLY", amount: 10 }],
      ["remove", "user-1", "cmxueoknn00034wasi887pus1"],
    ]);
  });

  test("validation errors are 400 with fields; unknown budgets 404", async () => {
    const handlers = createBudgetHandlers({
      set: async () => { throw new ValidationError({ amount: "bad" }); },
      remove: async () => { throw new Error("BUDGET_NOT_FOUND"); },
    });

    const bad = respond();
    await handlers.set({ user: { id: "u" }, body: {} }, bad);
    assert.equal(bad.statusCode, 400);
    assert.deepEqual(bad.body.fields, { amount: "bad" });

    const missing = respond();
    await handlers.remove({ user: { id: "u" }, params: { id: "cmxueoknn00034wasi887pus1" } }, missing);
    assert.equal(missing.statusCode, 404);

    const malformed = respond();
    await handlers.remove({ user: { id: "u" }, params: { id: "../x" } }, malformed);
    assert.equal(malformed.statusCode, 404);
  });
});

test("propose_* tools need the propose scope; every other tool only reads", () => {
  for (const tool of DEFAULT_TOOLS) {
    assert.equal(tool.scope, tool.name.startsWith("propose_") ? "propose" : "read", tool.name);
  }
  assert.ok(DEFAULT_TOOLS.some((tool) => tool.name === "propose_set_budget"));
});
