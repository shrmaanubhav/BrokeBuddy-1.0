// SMS uploads from the phone: field checks and the endpoint's responses.
// The real inserts are in test/db/smsIngest.db.test.js.
import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { SMS_LIMITS, createSmsIngestService, toSmsTransaction } from "../src/services/smsIngest.service.js";
import { createSmsIngestHandlers } from "../src/controllers/smsIngest.controller.js";
import { fakeResponse } from "./helpers.js";

// 23 Dec 2026, 20:00 UTC = 24 Dec 01:30 in India.
const NOW = new Date("2026-12-23T20:00:00Z");

const item = (overrides = {}) => ({
  reference: "636512345678",
  amount: 250.5,
  debited: true,
  date: "2026-12-20",
  merchant: "Chai Point",
  upiId: "ChaiPoint@YBL",
  ...overrides,
});

describe("toSmsTransaction", () => {
  test("a good item becomes an SMS row", () => {
    assert.deepEqual(toSmsTransaction(item(), "u-1", NOW).row, {
      userId: "u-1",
      source: "SMS",
      upiReference: "636512345678",
      amount: 250.5,
      debited: true,
      transactionDate: new Date("2026-12-20T00:00:00Z"),
      merchant: "Chai Point",
      upiId: "chaipoint@ybl",
    });
  });

  test("merchant and UPI ID are optional", () => {
    const { row } = toSmsTransaction(item({ merchant: undefined, upiId: undefined }), "u-1", NOW);
    assert.equal(row.merchant, null);
    assert.equal(row.upiId, null);
  });

  test("category, notes, source and user can't come from the phone", () => {
    const { row } = toSmsTransaction(
      item({ category: "SHOPPING", notes: "hi", source: "MANUAL", userId: "someone-else", body: "Rs 250 debited…" }),
      "u-1",
      NOW
    );
    assert.equal(row.userId, "u-1");
    assert.equal(row.source, "SMS");
    assert.equal("category" in row, false);
    assert.equal("notes" in row, false);
    assert.equal("body" in row, false);
  });

  test("today in India is allowed even when it's still yesterday in UTC", () => {
    assert.ok(toSmsTransaction(item({ date: "2026-12-24" }), "u-1", NOW).row);
    assert.equal(toSmsTransaction(item({ date: "2026-12-25" }), "u-1", NOW).errors.date, "Date can't be in the future.");
  });

  test(`at most ${SMS_LIMITS.maxAgeDays} days old`, () => {
    assert.ok(toSmsTransaction(item({ date: "2024-12-25" }), "u-1", NOW).row);
    assert.match(toSmsTransaction(item({ date: "2024-12-23" }), "u-1", NOW).errors.date, /within the last/);
  });

  const bad = {
    "no reference": [{ reference: undefined }, "reference"],
    "empty reference": [{ reference: "  " }, "reference"],
    "reference with spaces": [{ reference: "abc def" }, "reference"],
    "reference too long": [{ reference: "x".repeat(65) }, "reference"],
    "numeric reference": [{ reference: 636512345678 }, "reference"],
    "zero amount": [{ amount: 0 }, "amount"],
    "negative amount": [{ amount: -5 }, "amount"],
    "amount as words": [{ amount: "lots" }, "amount"],
    "three decimals": [{ amount: 1.005 }, "amount"],
    "debited as text": [{ debited: "yes" }, "debited"],
    "no date": [{ date: undefined }, "date"],
    "impossible date": [{ date: "2026-02-31" }, "date"],
    "date with time": [{ date: "2026-12-20T10:00:00Z" }, "date"],
    "merchant too long": [{ merchant: "m".repeat(201) }, "merchant"],
    "merchant not text": [{ merchant: 7 }, "merchant"],
  };

  for (const [name, [overrides, field]] of Object.entries(bad)) {
    test(`refused: ${name}`, () => {
      const { row, errors } = toSmsTransaction(item(overrides), "u-1", NOW);
      assert.equal(row, undefined);
      assert.ok(errors[field], `expected an error on ${field}, got ${JSON.stringify(errors)}`);
    });
  }

  for (const value of [null, "text", 5, ["a"]]) {
    test(`refused: item ${JSON.stringify(value)}`, () => {
      assert.ok(toSmsTransaction(value, "u-1", NOW).errors.item);
    });
  }
});

describe("ingest", () => {
  const serviceWith = (count) => {
    const calls = [];
    const service = createSmsIngestService({
      now: () => NOW,
      db: { transaction: { createMany: async (args) => (calls.push(args), { count }), findMany: async () => [] } },
    });
    return { service, calls };
  };

  test("stored rows carry the suggested category", async () => {
    const calls = [];
    const service = createSmsIngestService({
      now: () => NOW,
      db: { transaction: { createMany: async (args) => (calls.push(args), { count: 1 }) } },
      categories: { suggest: async (_userId, rows) => rows.map((row) => ({ ...row, category: "BILLS", categoryAuto: true })) },
    });
    await service.ingest("u-1", [item()]);
    assert.equal(calls[0].data[0].category, "BILLS");
    assert.equal(calls[0].data[0].categoryAuto, true);
  });

  test("good rows are stored, bad ones reported by index, duplicates counted", async () => {
    const { service, calls } = serviceWith(1);
    const result = await service.ingest("u-1", [item(), item({ reference: "r2" }), item({ amount: 0, reference: "r3" })]);

    assert.equal(calls.length, 1);
    assert.equal(calls[0].skipDuplicates, true);
    assert.equal(calls[0].data.length, 2);
    assert.deepEqual(result.accepted, ["636512345678", "r2"]);
    assert.equal(result.inserted, 1);
    assert.equal(result.duplicates, 1);
    assert.deepEqual(result.rejected.map((r) => [r.index, r.reference, Object.keys(r.errors)]), [[2, "r3", ["amount"]]]);
  });

  test("nothing valid -> no database call", async () => {
    const { service, calls } = serviceWith(0);
    const result = await service.ingest("u-1", [item({ amount: -1 })]);
    assert.equal(calls.length, 0);
    assert.deepEqual(result.accepted, []);
    assert.equal(result.rejected.length, 1);
  });
});

describe("handlers", () => {
  const run = async (handler, body) => {
    const res = fakeResponse();
    await handler({ body, user: { id: "u-1" } }, res);
    return res;
  };

  test("POST passes the logged-in user and the list", async () => {
    const seen = [];
    const handlers = createSmsIngestHandlers({ ingest: async (userId, items) => (seen.push([userId, items.length]), { inserted: 1 }) });
    const res = await run(handlers.ingest, { transactions: [item()], userId: "someone-else" });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(seen, [["u-1", 1]]);
  });

  for (const body of [{}, null, { transactions: [] }, { transactions: "x" }, { transactions: { 0: item() } }]) {
    test(`POST without a list -> 400: ${JSON.stringify(body)?.slice(0, 40)}`, async () => {
      const handlers = createSmsIngestHandlers({ ingest: async () => assert.fail("should not be called") });
      assert.equal((await run(handlers.ingest, body)).statusCode, 400);
    });
  }

  test(`POST with more than ${SMS_LIMITS.maxBatch} -> 413`, async () => {
    const handlers = createSmsIngestHandlers({ ingest: async () => assert.fail("should not be called") });
    const res = await run(handlers.ingest, { transactions: Array.from({ length: SMS_LIMITS.maxBatch + 1 }, () => item()) });
    assert.equal(res.statusCode, 413);
  });

  test("errors -> 500 without details", async () => {
    const original = console.error;
    console.error = () => {};
    try {
      const fail = async () => {
        throw new Error("password=hunter2");
      };
      const handlers = createSmsIngestHandlers({ ingest: fail, summary: fail, removeAll: fail });
      for (const name of ["ingest", "summary", "removeAll"]) {
        const res = await run(handlers[name], { transactions: [item()] });
        assert.equal(res.statusCode, 500);
        assert.doesNotMatch(JSON.stringify(res.body), /hunter2/);
      }
    } finally {
      console.error = original;
    }
  });
});
