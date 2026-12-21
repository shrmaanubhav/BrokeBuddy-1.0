import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { parseToolArgs } from "../src/internal/toolArgs.js";
import { proposeCreateTransactionTool as tool } from "../src/internal/tools/actions.js";
import { ActionError, describeTransaction, toClientAction } from "../src/services/pendingAction.service.js";
import { createActionHandlers } from "../src/controllers/chat.controller.js";
import { ValidationError } from "../src/services/transaction.validation.js";

const stubServices = (sameDay = []) => {
  const proposals = [];
  return {
    proposals,
    services: {
      transactions: { searchTransactions: async () => sameDay },
      nicknames: { getUserNicknamesMap: async () => ({}) },
      actions: {
        propose: async (userId, requestId, proposal) => {
          proposals.push({ userId, requestId, ...proposal });
          return { id: "act-secret-id", ...proposal };
        },
      },
    },
  };
};

const run = (args, services) => tool.handler("user-1", parseToolArgs(args, tool.params), { services, requestId: "rid-1" });

describe("propose_create_transaction", () => {
  test("proposes, saves nothing, and keeps the action id from the model", async () => {
    const { services, proposals } = stubServices();

    const result = await run({ amount: 250, date: "2026-12-21", payee: "Dominos", category: "DINING", notes: "lunch" }, services);

    assert.equal(tool.scope, "propose");
    assert.deepEqual(proposals[0], {
      userId: "user-1",
      requestId: "rid-1",
      kind: "CREATE_TRANSACTION",
      payload: {
        amount: 250,
        debited: true,
        transactionDate: "2026-12-21",
        category: "DINING",
        merchant: "Dominos",
        notes: "lunch",
        upiId: null,
      },
      summary: 'Add ₹250.00 spent at Dominos on 21 Dec 2026 (Dining, "lunch")',
    });
    assert.equal(result.saved, false);
    assert.match(result.instructions, /Never say it was added/);
    assert.ok(!JSON.stringify(result).includes("act-secret-id"));
  });

  test("the web app's validation applies (a ValidationError goes back to the model)", async () => {
    const { services, proposals } = stubServices();

    await assert.rejects(run({ amount: 10.555, date: "2026-12-21" }, services), ValidationError);
    assert.equal(proposals.length, 0);
  });

  test("income and the default category", async () => {
    const { services, proposals } = stubServices();

    await run({ amount: 1500, direction: "received", date: "2026-12-20", payee: "Asha" }, services);

    assert.equal(proposals[0].payload.debited, false);
    assert.equal(proposals[0].payload.category, "OTHER");
    assert.equal(proposals[0].summary, "Add ₹1,500.00 received from Asha on 20 Dec 2026 (Other)");
  });

  test("a same-day transaction with the same amount is flagged as a possible duplicate", async () => {
    const { services } = stubServices([
      { amount: 250, debited: true, merchant: "Dominos", upiId: null },
      { amount: 99, debited: true, merchant: "Uber", upiId: null },
    ]);

    const result = await run({ amount: 250, date: "2026-12-21", payee: "Dominos" }, services);

    assert.deepEqual(result.possible_duplicates, [{ payee: "Dominos", amount: 250, date: "2026-12-21" }]);
  });

  test("an amount and a date are required; no user id can be given", () => {
    assert.throws(() => parseToolArgs({ date: "2026-12-21" }, tool.params), (e) => "amount" in e.fields);
    assert.throws(() => parseToolArgs({ amount: 5 }, tool.params), (e) => "date" in e.fields);
    assert.throws(() => parseToolArgs({ amount: 5, date: "2026-12-21", userId: "x" }, tool.params), (e) => "userId" in e.fields);
  });
});

test("describeTransaction and toClientAction", () => {
  assert.equal(
    describeTransaction({ amount: 1234567.5, debited: true, merchant: null, transactionDate: new Date("2026-12-21"), category: "SHOPPING" }),
    "₹12,34,567.50 spent on 21 Dec 2026 (Shopping)"
  );
  assert.deepEqual(
    toClientAction({ id: "a1", kind: "CREATE_TRANSACTION", summary: "Add …", expiresAt: new Date("2026-12-21T10:00:00Z"), payload: { secret: 1 }, userId: "u" }),
    { id: "a1", kind: "CREATE_TRANSACTION", summary: "Add …", expiresAt: "2026-12-21T10:00:00.000Z" }
  );
  assert.equal(toClientAction(null), null);
});

describe("confirm and cancel routes", () => {
  const respond = () => ({
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  });
  const ID = "cmxueoknn00034wasi887pus1";

  test("confirm is for the logged-in user's action", async () => {
    const calls = [];
    const handlers = createActionHandlers({
      confirm: async (userId, id) => {
        calls.push([userId, id]);
        return { status: "done", message: "Added ₹250.00 …" };
      },
    });
    const res = respond();

    await handlers.confirm({ params: { id: ID }, user: { id: "user-1" } }, res);

    assert.deepEqual(calls, [["user-1", ID]]);
    assert.deepEqual(res.body, { status: "done", message: "Added ₹250.00 …" });
  });

  for (const [code, status] of [
    ["ACTION_NOT_FOUND", 404],
    ["ACTION_EXPIRED", 410],
    ["ACTION_ALREADY_CONFIRMED", 409],
    ["ACTION_CANCELLED", 409],
    ["ACTION_FAILED", 422],
  ]) {
    test(`${code} -> ${status}`, async () => {
      const handlers = createActionHandlers({
        confirm: async () => {
          throw new ActionError(code, "msg");
        },
      });
      const res = respond();

      await handlers.confirm({ params: { id: ID }, user: { id: "user-1" } }, res);

      assert.equal(res.statusCode, status);
      assert.equal(res.body.code, code);
    });
  }

  test("a malformed id never reaches the service", async () => {
    let called = false;
    const handlers = createActionHandlers({ cancel: async () => (called = true) });
    const res = respond();

    await handlers.cancel({ params: { id: "../x" }, user: { id: "user-1" } }, res);

    assert.equal(res.statusCode, 404);
    assert.equal(called, false);
  });

  test("unexpected errors say nothing was changed, without details", async () => {
    const handlers = createActionHandlers({
      confirm: async () => {
        throw new Error("db password wrong");
      },
    });
    const res = respond();
    const original = console.error;
    console.error = () => {};
    try {
      await handlers.confirm({ params: { id: ID }, user: { id: "user-1" } }, res);
    } finally {
      console.error = original;
    }

    assert.equal(res.statusCode, 500);
    assert.ok(!JSON.stringify(res.body).includes("password"));
    assert.match(res.body.message, /Nothing was changed/);
  });
});

import { MAX_BULK, proposeCategoriseTransactionsTool as categorise, proposeUpdateTransactionTool as update } from "../src/internal/tools/actions.js";

describe("propose_categorise_transactions limits", () => {
  const withRows = (rows, count = rows.length) => {
    const proposals = [];
    return {
      proposals,
      services: {
        analytics: { findTransactions: async () => ({ count, rows }) },
        actions: { propose: async (...args) => proposals.push(args) },
      },
    };
  };
  const call = (args, services) => categorise.handler("user-1", parseToolArgs(args, categorise.params), { services, requestId: "rid" });
  const row = (i, category = "OTHER") => ({ id: `t${i}`, amount: 10, category, updatedAt: new Date("2026-12-01") });

  test(`more than ${MAX_BULK} matches: nothing is proposed`, async () => {
    const rows = Array.from({ length: MAX_BULK + 1 }, (_, i) => row(i));
    const { services, proposals } = withRows(rows, 140);

    const result = await call({ payee: "Swiggy", category: "DINING" }, services);

    assert.equal(result.proposed, false);
    assert.match(result.reason, /140 transactions/);
    assert.equal(proposals.length, 0);
  });

  test("rows already in the category are left out; none left means no proposal", async () => {
    const { services, proposals } = withRows([row(1, "DINING")]);

    const result = await call({ payee: "Swiggy", category: "DINING" }, services);

    assert.equal(result.proposed, false);
    assert.equal(proposals.length, 0);
  });
});

test("propose_update_transaction needs something to change", async () => {
  const services = { transactions: { getTransactionById: async () => ({ id: "t1", source: "MANUAL" }) } };

  await assert.rejects(
    update.handler("user-1", parseToolArgs({ transaction_id: "t1" }, update.params), { services, requestId: "rid" }),
    (e) => "transaction_id" in e.fields
  );
});
