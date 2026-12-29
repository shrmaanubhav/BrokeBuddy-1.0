// Suggested categories for imported transactions: brand matching, the user's
// own earlier choices, and what is left alone. The real query runs in
// test/db/categorySuggest.db.test.js.
import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { brandCategory, createCategorySuggester, normaliseName } from "../src/services/categorySuggest.service.js";

describe("normaliseName", () => {
  test("lower case, punctuation gone, spaces collapsed", () => {
    assert.equal(normaliseName("  Chai-Point  Pvt. Ltd "), "chai point pvt ltd");
    assert.equal(normaliseName(null), "");
  });
});

describe("brandCategory", () => {
  const cases = {
    "SWIGGY": "DINING",
    "Zomato Ltd": "DINING",
    "SWIGGYINSTAMART": "SHOPPING",
    "Swiggy Instamart": "SHOPPING",
    "ZEPTO MARKETPLACE": "SHOPPING",
    "BLINKIT": "SHOPPING",
    "AMAZON PAY INDIA": "SHOPPING",
    "amazonpay": "SHOPPING",
    "Uber India": "TRAVEL",
    "IRCTC": "TRAVEL",
    "INDIAN OIL PETROL PUMP": "TRAVEL",
    "HP Fuel Station": "TRAVEL",
    "NETFLIX COM": "SUBSCRIPTIONS",
    "Google Play": "SUBSCRIPTIONS",
    "AIRTEL PAYMENTS": "BILLS",
    "Jio Prepaid Recharge": "BILLS",
  };
  for (const [merchant, category] of Object.entries(cases)) {
    test(`${merchant} -> ${category}`, () => assert.equal(brandCategory({ merchant }), category));
  }

  test("the UPI ID's handle counts too", () => {
    assert.equal(brandCategory({ merchant: null, upiId: "swiggy.stores@axb" }), "DINING");
    assert.equal(brandCategory({ merchant: "ASHA VERMA", upiId: "netflixupi@hdfcbank" }), "SUBSCRIPTIONS");
  });

  test("short names only match whole words", () => {
    assert.equal(brandCategory({ merchant: "Coca Cola Store" }), null); // not "ola"
    assert.equal(brandCategory({ merchant: "Public Works" }), null); // not "lic"
    assert.equal(brandCategory({ merchant: "Suber Traders" }), null); // not "uber"
    assert.equal(brandCategory({ merchant: "LIC of India" }), "BILLS");
  });

  test("people and unknown shops get nothing", () => {
    assert.equal(brandCategory({ merchant: "ASHA VERMA" }), null);
    assert.equal(brandCategory({ merchant: "" }), null);
    assert.equal(brandCategory({}), null);
  });
});

describe("suggest", () => {
  const spend = (overrides = {}) => ({ userId: "u-1", amount: 100, debited: true, merchant: "Chai Point", upiId: null, ...overrides });

  const suggesterWith = (chosen = []) => {
    const queries = [];
    const db = {
      transaction: {
        findMany: async (args) => {
          queries.push(args);
          return chosen;
        },
      },
    };
    return { suggester: createCategorySuggester({ db }), queries };
  };

  test("the user's own latest choice for the payee comes first", async () => {
    const { suggester, queries } = suggesterWith([
      { upiId: null, merchant: "CHAI POINT", category: "DINING" }, // newest
      { upiId: null, merchant: "Chai Point", category: "SHOPPING" },
    ]);
    const [row] = await suggester.suggest("u-1", [spend()]);
    assert.equal(row.category, "DINING");
    assert.equal(row.categoryAuto, true);

    // Only this user's own choices: spends, not guessed, not OTHER.
    const { where } = queries[0];
    assert.equal(where.userId, "u-1");
    assert.equal(where.debited, true);
    assert.equal(where.categoryAuto, false);
    assert.deepEqual(where.category, { not: "OTHER" });
    assert.deepEqual(where.OR, [{ merchant: { equals: "Chai Point", mode: "insensitive" } }]);
  });

  test("a choice beats the brand list", async () => {
    const { suggester } = suggesterWith([{ upiId: null, merchant: "Swiggy", category: "SHOPPING" }]);
    const [row] = await suggester.suggest("u-1", [spend({ merchant: "SWIGGY" })]);
    assert.equal(row.category, "SHOPPING");
  });

  test("matching by UPI ID before the name", async () => {
    const { suggester, queries } = suggesterWith([
      { upiId: "asha@okaxis", merchant: "Asha", category: "BILLS" },
      { upiId: null, merchant: "ASHA VERMA", category: "DINING" },
    ]);
    const [row] = await suggester.suggest("u-1", [spend({ merchant: "ASHA VERMA", upiId: "Asha@OKAXIS" })]);
    assert.equal(row.category, "BILLS");
    assert.deepEqual(queries[0].where.OR[0], { upiId: { in: ["asha@okaxis"] } });
  });

  test("the brand list when there is no choice", async () => {
    const { suggester } = suggesterWith();
    const [row] = await suggester.suggest("u-1", [spend({ merchant: "ZOMATO" })]);
    assert.deepEqual([row.category, row.categoryAuto], ["DINING", true]);
  });

  test("nothing to go on: the row is unchanged (stays OTHER)", async () => {
    const { suggester } = suggesterWith();
    const input = spend({ merchant: "ASHA VERMA" });
    const [row] = await suggester.suggest("u-1", [input]);
    assert.deepEqual(row, input);
  });

  test("money received is never guessed, and needs no lookup", async () => {
    const { suggester, queries } = suggesterWith([{ upiId: null, merchant: "Swiggy", category: "DINING" }]);
    const input = spend({ merchant: "SWIGGY", debited: false });
    const [row] = await suggester.suggest("u-1", [input]);
    assert.deepEqual(row, input);
    assert.equal(queries.length, 0);
  });

  test("one lookup per batch, each payee once", async () => {
    const { suggester, queries } = suggesterWith();
    await suggester.suggest("u-1", [spend(), spend(), spend({ merchant: "Swiggy" })]);
    assert.equal(queries.length, 1);
    assert.equal(queries[0].where.OR.length, 2);
  });

  test("rows without a payee skip the lookup", async () => {
    const { suggester, queries } = suggesterWith();
    const rows = await suggester.suggest("u-1", [spend({ merchant: null })]);
    assert.equal(queries.length, 0);
    assert.equal(rows[0].category, undefined);
  });
});
