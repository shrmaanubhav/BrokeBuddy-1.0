import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";

import prisma from "../src/lib/prisma.js";
import {
  createSyncService,
  legacyTruncatedUpiId,
  toEmailTransaction,
} from "../src/services/transaction-sync.service.js";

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
  let existingStale; // [{ upiReference, upiId }] rows still holding a cut-off UPI ID
  let existingNicknames; // { upiId: nickname }

  beforeEach(() => {
    calls = [];
    existingUnnamed = [];
    existingStale = [];
    existingNicknames = {};
    originals = {
      user: prisma.user,
      transaction: prisma.transaction,
      nickname: prisma.nickname,
      $transaction: prisma.$transaction,
    };

    const record = (name, result) => async (args) => {
      calls.push({ name, args });
      return typeof result === "function" ? result(args) : result;
    };

    prisma.user = {
      findUnique: record("user.findUnique", { email: "u@example.com", bankSenderEmail: "alerts@bank.example" }),
    };
    prisma.transaction = {
      createMany: record("transaction.createMany", (args) => ({
        count: args.data.length - existingUnnamed.length - existingStale.length,
      })),
      // Two lookups: rows missing a merchant, and rows holding a cut-off UPI ID.
      findMany: record("transaction.findMany", ({ where }) =>
        where.merchant === null
          ? existingUnnamed.map((upiReference) => ({ upiReference }))
          : existingStale.filter(
              (row) => where.upiReference.in.includes(row.upiReference) && where.upiId.in.includes(row.upiId)
            )
      ),
      updateMany: (args) => ({ name: "transaction.updateMany", args }),
    };
    prisma.nickname = {
      findMany: record("nickname.findMany", ({ where }) =>
        Object.entries(existingNicknames)
          .filter(([upiId]) => where.upiId.in.includes(upiId))
          .map(([upiId, nickname]) => ({ upiId, nickname }))
      ),
      createMany: record("nickname.createMany", (args) => ({ count: args.data.length })),
    };
    prisma.$transaction = record("$transaction", (operations) => {
      for (const operation of operations) calls.push(operation);
      return operations.map(() => ({ count: 1 }));
    });
  });

  afterEach(() => Object.assign(prisma, originals));

  // Category suggestions are tested in categorySuggest.test.js; here they're off
  // unless a test passes a suggester.
  const keepCategories = { suggest: async (_userId, rows) => rows };
  const sync = (rows, categories = keepCategories) =>
    createSyncService({ parser: { parseExpenses: async () => rows }, categories }).syncUserData("user-1");

  test("new transactions get suggested categories before they're stored", async () => {
    const seen = [];
    const categories = {
      suggest: async (userId, rows) => {
        seen.push(userId);
        return rows.map((row) => ({ ...row, category: "DINING", categoryAuto: true }));
      },
    };
    await sync([parsed()], categories);

    assert.deepEqual(seen, ["user-1"]);
    const created = calls.find((call) => call.name === "transaction.createMany").args;
    assert.deepEqual(created.data.map((row) => [row.category, row.categoryAuto]), [["DINING", true]]);
  });

  test("new transactions are stored with their payee name", async () => {
    const result = await sync([parsed(), parsed({ UPI_REFERENCE: "222", MERCHANT: null })]);

    const created = calls.find((call) => call.name === "transaction.createMany").args;
    assert.deepEqual(created.data.map((row) => row.merchant), ["ASHA VERMA", null]);
    assert.equal(created.skipDuplicates, true);
    assert.deepEqual(result, { inserted: 2, skipped: 0, total: 2, namesAdded: 0, upiIdsRepaired: 0 });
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
    assert.deepEqual(await sync([]), { inserted: 0, skipped: 0, total: 0, namesAdded: 0, upiIdsRepaired: 0 });
    assert.ok(!calls.some((call) => call.name === "transaction.createMany"));
  });

  describe("UPI IDs cut at the first '-' by the old parser", () => {
    const hyphenated = (overrides = {}) =>
      parsed({ UPI_ID: "RAHUL-K@OKAXIS", UPI_REFERENCE: "333", MERCHANT: "RAHUL K", ...overrides });

    test("the stored ID is corrected on this user's email transactions", async () => {
      existingStale = [{ upiReference: "333", upiId: "rahul" }];

      const result = await sync([hyphenated()]);

      const update = calls.find(
        (call) => call.name === "transaction.updateMany" && call.args.data.upiId
      ).args;
      assert.deepEqual(update, {
        where: { userId: "user-1", source: "EMAIL", upiReference: "333", upiId: "rahul" },
        data: { upiId: "rahul-k@okaxis" },
      });
      assert.equal(result.upiIdsRepaired, 1);
    });

    test("a nickname on the cut-off ID is copied to the full ID and kept on the old one", async () => {
      existingStale = [{ upiReference: "333", upiId: "rahul" }];
      existingNicknames = { rahul: "Rahul from work" };

      await sync([hyphenated()]);

      const created = calls.find((call) => call.name === "nickname.createMany").args;
      assert.deepEqual(created, {
        data: [{ userId: "user-1", upiId: "rahul-k@okaxis", nickname: "Rahul from work" }],
        skipDuplicates: true,
      });
      assert.ok(!calls.some((call) => call.name.startsWith("nickname.delete")), "old nickname is not removed");
    });

    test("a nickname already on the full ID is never replaced", async () => {
      existingStale = [{ upiReference: "333", upiId: "rahul" }];
      existingNicknames = { rahul: "Old name", "rahul-k@okaxis": "Rahul K" };

      await sync([hyphenated()]);

      assert.ok(!calls.some((call) => call.name === "nickname.createMany"));
    });

    test("two people sharing a cut-off ID both keep the nickname", async () => {
      existingStale = [
        { upiReference: "333", upiId: "rahul" },
        { upiReference: "444", upiId: "rahul" },
      ];
      existingNicknames = { rahul: "Rahul" };

      const result = await sync([
        hyphenated(),
        hyphenated({ UPI_ID: "RAHUL-P@YBL", UPI_REFERENCE: "444" }),
      ]);

      const created = calls.find((call) => call.name === "nickname.createMany").args.data;
      assert.deepEqual(created.map((row) => row.upiId).sort(), ["rahul-k@okaxis", "rahul-p@ybl"]);
      assert.equal(result.upiIdsRepaired, 2);
    });

    test("IDs without a hyphen cause no repair queries", async () => {
      await sync([parsed()]);

      assert.ok(!calls.some((call) => call.name === "transaction.findMany" && call.args.where.upiId));
      assert.ok(!calls.some((call) => call.name.startsWith("nickname.")));
    });

    test("an already-correct row is left alone", async () => {
      // The lookup only matches rows still holding the cut-off ID; none here.
      const result = await sync([hyphenated()]);

      assert.ok(!calls.some((call) => call.name === "transaction.updateMany" && call.args.data.upiId));
      assert.equal(result.upiIdsRepaired, 0);
    });
  });
});

describe("legacyTruncatedUpiId", () => {
  test("gives the ID the old parser stored", () => {
    assert.equal(legacyTruncatedUpiId("rahul-k@okaxis"), "rahul");
    assert.equal(legacyTruncatedUpiId("a.b_c-d@okhdfcbank"), "a.b_c");
  });

  test("null when the old parser didn't change the ID", () => {
    for (const id of ["shop9@ptys", "9876543210@ybl", null, undefined, "", "-x@ybl", "a@b-c"]) {
      assert.equal(legacyTruncatedUpiId(id), null, String(id));
    }
  });
});
