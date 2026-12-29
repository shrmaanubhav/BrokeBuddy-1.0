import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";

import prisma from "../src/lib/prisma.js";
import * as transactionService from "../src/services/transaction.service.js";
import { ValidationError } from "../src/services/transaction.validation.js";

/*
 * The service is run against a stubbed Prisma client that records every call.
 * DATABASE_URL in setup-env.js points at a closed port, so anything that got
 * past the stub would fail rather than touch a real database.
 */

let calls;
let originals;

const MANUAL_ROW = { id: "t1", userId: "user-1", source: "MANUAL" };
const EMAIL_ROW = { id: "t2", userId: "user-1", source: "EMAIL" };

beforeEach(() => {
  calls = [];
  originals = { transaction: prisma.transaction, nickname: prisma.nickname };

  const record = (name, result) => async (args) => {
    calls.push({ name, args });
    return typeof result === "function" ? result(args) : result;
  };

  prisma.transaction = {
    create: record("transaction.create", (args) => ({ id: "new", ...args.data })),
    findFirst: record("transaction.findFirst", (args) =>
      [MANUAL_ROW, EMAIL_ROW].find((row) => row.id === args.where.id && row.userId === args.where.userId) ?? null
    ),
    update: record("transaction.update", (args) => ({ ...MANUAL_ROW, ...args.data })),
    findMany: record("transaction.findMany", []),
  };
  prisma.nickname = { findMany: record("nickname.findMany", []) };
});

afterEach(() => {
  prisma.transaction = originals.transaction;
  prisma.nickname = originals.nickname;
});

describe("createTransaction", () => {
  test("invalid input is rejected without touching the database", async () => {
    await assert.rejects(
      transactionService.createTransaction("user-1", { amount: -5, debited: true, transactionDate: "2026-12-10" }),
      ValidationError
    );

    assert.deepEqual(calls, []);
  });

  test("valid input is stored normalised, as MANUAL, for the authenticated user", async () => {
    await transactionService.createTransaction("user-1", {
      source: "EMAIL",
      userId: "someone-else",
      amount: "120.50",
      debited: true,
      transactionDate: "2026-12-10",
      merchant: "  Dominos ",
      upiId: " Shop@YBL ",
    });

    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0], {
      name: "transaction.create",
      args: {
        data: {
          amount: 120.5,
          debited: true,
          transactionDate: new Date("2026-12-10T00:00:00.000Z"),
          category: "OTHER",
          merchant: "Dominos",
          notes: null,
          upiId: "shop@ybl",
          userId: "user-1",
          source: "MANUAL",
        },
      },
    });
  });
});

describe("updateTransaction", () => {
  test("invalid input is rejected before the transaction is even looked up", async () => {
    await assert.rejects(
      transactionService.updateTransaction("user-1", "t1", { transactionDate: "2026-02-31" }),
      ValidationError
    );

    assert.deepEqual(calls, []);
  });

  test("only the fields sent are updated", async () => {
    await transactionService.updateTransaction("user-1", "t1", { notes: "  dinner ", amount: 80 });

    const update = calls.find((call) => call.name === "transaction.update");
    assert.deepEqual(update.args, { where: { id: "t1" }, data: { notes: "dinner", amount: 80 } });
  });

  test("clearing a text field no longer crashes", async () => {
    // Before: data.notes.trim() threw a TypeError on null -> 500.
    await transactionService.updateTransaction("user-1", "t1", { notes: null });

    const update = calls.find((call) => call.name === "transaction.update");
    assert.deepEqual(update.args.data, { notes: null });
  });

  test("another user's transaction is not found", async () => {
    await assert.rejects(
      transactionService.updateTransaction("user-2", "t1", { amount: 10 }),
      { message: "TRANSACTION_NOT_FOUND" }
    );
    assert.ok(!calls.some((call) => call.name === "transaction.update"));
  });

  test("email-imported transactions: amount, date, direction and payee stay read-only", async () => {
    for (const data of [{ amount: 10 }, { transactionDate: "2026-12-01" }, { debited: false }, { merchant: "X" }, { category: "DINING", amount: 10 }]) {
      await assert.rejects(transactionService.updateTransaction("user-1", "t2", data), { message: "EMAIL_TRANSACTION_READ_ONLY" }, JSON.stringify(data));
    }
    assert.ok(!calls.some((call) => call.name === "transaction.update"));
  });

  test("email-imported transactions: category and notes can change", async () => {
    await transactionService.updateTransaction("user-1", "t2", { category: "DINING", notes: "team lunch" });

    const update = calls.find((call) => call.name === "transaction.update");
    // The user's choice: no longer the app's suggestion.
    assert.deepEqual(update.args.data, { category: "DINING", notes: "team lunch", categoryAuto: false });
  });

  test("changing only the notes keeps a suggested category marked as suggested", async () => {
    await transactionService.updateTransaction("user-1", "t2", { notes: "team lunch" });

    const update = calls.find((call) => call.name === "transaction.update");
    assert.deepEqual(update.args.data, { notes: "team lunch" });
  });
});

describe("searchTransactions", () => {
  test("invalid filters are rejected without touching the database", async () => {
    await assert.rejects(
      transactionService.searchTransactions("user-1", { startDate: "not-a-date" }),
      ValidationError
    );

    assert.deepEqual(calls, []);
  });

  test("valid filters build the same query as before, scoped to the user", async () => {
    await transactionService.searchTransactions("user-1", {
      startDate: "2026-12-01",
      endDate: "2026-12-10",
      category: "DINING",
      debited: "true",
    });

    const findMany = calls.find((call) => call.name === "transaction.findMany");
    assert.deepEqual(findMany.args.where, {
      userId: "user-1",
      transactionDate: {
        gte: new Date("2026-12-01T00:00:00.000Z"),
        lte: new Date("2026-12-10T00:00:00.000Z"),
      },
      category: "DINING",
      debited: true,
    });
  });

  test("an empty startDate from the web form means no date filter", async () => {
    await transactionService.searchTransactions("user-1", { startDate: "", query: "zepto" });

    const findMany = calls.find((call) => call.name === "transaction.findMany");
    assert.ok(!("transactionDate" in findMany.args.where));
    assert.equal(findMany.args.where.OR.length, 3);
  });
});
