import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";

import prisma from "../src/lib/prisma.js";
import { createSyncService, toEmailTransaction } from "../src/services/transaction-sync.service.js";

// What the Python /expense route returns for one alert. Values are made up.
const parsed = (overrides = {}) => ({
  COST: 125,
  UPI_ID: " TESTSHOP9@PTYS ",
  UPI_REFERENCE: " 111122223333 ",
  MERCHANT: " ASHA VERMA ",
  DEBITED: true,
  date: "10-Dec-2026",
  ...overrides,
});

describe("toEmailTransaction", () => {
  test("the payee name from the alert becomes the merchant", () => {
    assert.deepEqual(toEmailTransaction(parsed(), "user-1"), {
      userId: "user-1",
      source: "EMAIL",
      amount: 125,
      debited: true,
      transactionDate: new Date("2026-12-10T00:00:00.000Z"),
      upiReference: "111122223333",
      upiId: "testshop9@ptys",
      merchant: "ASHA VERMA",
    });
  });

  for (const MERCHANT of [null, undefined, "", "   ", 42]) {
    test(`no usable name (${JSON.stringify(MERCHANT)}) gives a null merchant`, () => {
      assert.equal(toEmailTransaction(parsed({ MERCHANT }), "user-1").merchant, null);
    });
  }

  test("an older Python service without MERCHANT still syncs", () => {
    const { MERCHANT, ...old } = parsed();

    assert.equal(toEmailTransaction(old, "user-1").merchant, null);
    assert.equal(toEmailTransaction(old, "user-1").upiId, "testshop9@ptys");
  });
});

describe("syncUserData", () => {
  let calls;
  let originals;
  let existingUnnamed;

  beforeEach(() => {
    calls = [];
    existingUnnamed = [];
    originals = { user: prisma.user, transaction: prisma.transaction, $transaction: prisma.$transaction };

    const record = (name, result) => async (args) => {
      calls.push({ name, args });
      return typeof result === "function" ? result(args) : result;
    };

    prisma.user = {
      findUnique: record("user.findUnique", { email: "u@example.com", bankSenderEmail: "alerts@bank.example" }),
    };
    prisma.transaction = {
      createMany: record("transaction.createMany", (args) => ({ count: args.data.length - existingUnnamed.length })),
      findMany: record("transaction.findMany", () => existingUnnamed.map((upiReference) => ({ upiReference }))),
      updateMany: (args) => ({ name: "transaction.updateMany", args }),
    };
    prisma.$transaction = record("$transaction", (operations) => {
      for (const operation of operations) calls.push(operation);
      return operations.map(() => ({ count: 1 }));
    });
  });

  afterEach(() => Object.assign(prisma, originals));

  const sync = (rows) =>
    createSyncService({ parser: { parseExpenses: async () => rows } }).syncUserData("user-1");

  test("new transactions are stored with their payee name", async () => {
    const result = await sync([parsed(), parsed({ UPI_REFERENCE: "222", MERCHANT: null })]);

    const created = calls.find((call) => call.name === "transaction.createMany").args;
    assert.deepEqual(created.data.map((row) => row.merchant), ["ASHA VERMA", null]);
    assert.equal(created.skipDuplicates, true);
    assert.deepEqual(result, { inserted: 2, skipped: 0, total: 2, namesAdded: 0 });
  });

  test("transactions synced before names were read get their name filled in", async () => {
    existingUnnamed = ["111122223333"];

    const result = await sync([parsed()]);

    const lookup = calls.find((call) => call.name === "transaction.findMany").args;
    assert.deepEqual(lookup.where, {
      userId: "user-1",
      source: "EMAIL",
      merchant: null,
      upiReference: { in: ["111122223333"] },
    });

    const update = calls.find((call) => call.name === "transaction.updateMany").args;
    assert.deepEqual(update, {
      where: { userId: "user-1", source: "EMAIL", upiReference: "111122223333", merchant: null },
      data: { merchant: "ASHA VERMA" },
    });
    assert.equal(result.namesAdded, 1);
  });

  test("an existing merchant is never overwritten", async () => {
    // findMany only returns rows whose merchant is still null; here none are.
    const result = await sync([parsed()]);

    assert.ok(!calls.some((call) => call.name === "transaction.updateMany"));
    assert.ok(!calls.some((call) => call.name === "$transaction"));
    assert.equal(result.namesAdded, 0);
  });

  test("alerts without a name cause no extra queries", async () => {
    await sync([parsed({ MERCHANT: null })]);

    assert.ok(!calls.some((call) => call.name === "transaction.findMany"));
  });

  test("updates are limited to this user's email transactions", async () => {
    existingUnnamed = ["111122223333"];

    await sync([parsed()]);

    for (const call of calls.filter((c) => c.name.startsWith("transaction.") && c.name !== "transaction.createMany")) {
      assert.equal(call.args.where.userId, "user-1");
      assert.equal(call.args.where.source, "EMAIL");
    }
  });

  test("nothing parsed: nothing written", async () => {
    assert.deepEqual(await sync([]), { inserted: 0, skipped: 0, total: 0, namesAdded: 0 });
    assert.ok(!calls.some((call) => call.name === "transaction.createMany"));
  });
});
