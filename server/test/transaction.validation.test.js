import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
  LIMITS,
  ValidationError,
  parseIsoDate,
  validateSearchFilters,
  validateTransactionInput,
} from "../src/services/transaction.validation.js";

/** What the web app's "Add transaction" form sends today. */
const webCreatePayload = () => ({
  source: "MANUAL",
  merchant: "Dominos",
  amount: 249.5,
  debited: true,
  transactionDate: "2026-12-10",
  category: "DINING",
  notes: undefined,
});

/** Run fn, expect a ValidationError, and return its fields. */
const fieldsOf = (fn) => {
  try {
    fn();
  } catch (error) {
    assert.ok(error instanceof ValidationError, `expected ValidationError, got ${error}`);
    return error.fields;
  }
  assert.fail("expected a ValidationError");
};

describe("create: what the web app sends today", () => {
  test("is accepted and normalised", () => {
    assert.deepEqual(validateTransactionInput(webCreatePayload()), {
      amount: 249.5,
      debited: true,
      transactionDate: new Date("2026-12-10T00:00:00.000Z"),
      category: "DINING",
      merchant: "Dominos",
      notes: null,
      upiId: null,
    });
  });

  test("income (debited false) is accepted", () => {
    assert.equal(validateTransactionInput({ ...webCreatePayload(), debited: false }).debited, false);
  });

  test("source from the client is ignored, never trusted", () => {
    assert.ok(!("source" in validateTransactionInput({ ...webCreatePayload(), source: "EMAIL" })));
  });

  test("unknown fields are dropped", () => {
    const result = validateTransactionInput({ ...webCreatePayload(), userId: "someone-else", id: "x" });

    assert.ok(!("userId" in result));
    assert.ok(!("id" in result));
  });
});

describe("create: required fields", () => {
  test("every missing required field is reported at once", () => {
    const fields = fieldsOf(() => validateTransactionInput({}));

    assert.deepEqual(Object.keys(fields).sort(), ["amount", "debited", "transactionDate"]);
  });

  test("category defaults to OTHER and text fields to null", () => {
    const result = validateTransactionInput({ amount: 10, debited: true, transactionDate: "2026-12-10" });

    assert.equal(result.category, "OTHER");
    assert.equal(result.merchant, null);
    assert.equal(result.notes, null);
    assert.equal(result.upiId, null);
  });

  for (const body of [null, "text", 42, [], undefined]) {
    test(`a body of ${JSON.stringify(body) ?? "undefined"} is rejected`, () => {
      assert.ok("body" in fieldsOf(() => validateTransactionInput(body)));
    });
  }
});

describe("amount", () => {
  for (const amount of [1, 0.01, 19.99, 0.29, 1.1, "250", "250.75", LIMITS.maxAmount]) {
    test(`accepts ${JSON.stringify(amount)}`, () => {
      const result = validateTransactionInput({ ...webCreatePayload(), amount });
      assert.equal(result.amount, Number(amount));
    });
  }

  for (const amount of [0, -5, "-5", 0.001, 1.005, "abc", "", " ", "1e3", "0x10", NaN, Infinity, null, true, {}, [], LIMITS.maxAmount + 1]) {
    test(`rejects ${typeof amount === "number" ? String(amount) : JSON.stringify(amount)}`, () => {
      assert.ok("amount" in fieldsOf(() => validateTransactionInput({ ...webCreatePayload(), amount })));
    });
  }
});

describe("debited", () => {
  for (const debited of ["true", "false", 1, 0, null, "yes"]) {
    test(`rejects ${JSON.stringify(debited)} (must be a real boolean)`, () => {
      assert.ok("debited" in fieldsOf(() => validateTransactionInput({ ...webCreatePayload(), debited })));
    });
  }
});

describe("transactionDate", () => {
  for (const [value, iso] of [
    ["2026-12-10", "2026-12-10T00:00:00.000Z"],
    ["2026-12-10T10:30:00.000Z", "2026-12-10T10:30:00.000Z"],
    ["2026-12-10T10:30:00+05:30", "2026-12-10T05:00:00.000Z"],
    ["2028-02-29", "2028-02-29T00:00:00.000Z"],
  ]) {
    test(`accepts ${value}`, () => {
      assert.equal(validateTransactionInput({ ...webCreatePayload(), transactionDate: value }).transactionDate.toISOString(), iso);
    });
  }

  // new Date() turns 2026-02-31 into 3 March and parses "12/10/2026" in the
  // server's timezone; both are rejected.
  for (const value of ["2026-02-31", "2027-02-29", "2026-13-01", "2026-00-10", "12/10/2026", "10-Dec-2026", "yesterday", "", null, 1765324800000]) {
    test(`rejects ${JSON.stringify(value)}`, () => {
      assert.ok("transactionDate" in fieldsOf(() => validateTransactionInput({ ...webCreatePayload(), transactionDate: value })));
    });
  }

  test("parseIsoDate returns null for impossible dates", () => {
    assert.equal(parseIsoDate("2026-02-31"), null);
    assert.equal(parseIsoDate("2026-04-31T00:00:00Z"), null);
  });
});

describe("category", () => {
  for (const category of ["DINING", "TRAVEL", "SHOPPING", "BILLS", "SUBSCRIPTIONS", "OTHER"]) {
    test(`accepts ${category}`, () => {
      assert.equal(validateTransactionInput({ ...webCreatePayload(), category }).category, category);
    });
  }

  for (const category of ["dining", "FOOD", "", null, 3]) {
    test(`rejects ${JSON.stringify(category)}`, () => {
      assert.ok("category" in fieldsOf(() => validateTransactionInput({ ...webCreatePayload(), category })));
    });
  }
});

describe("text fields", () => {
  test("are trimmed; upiId is lower-cased", () => {
    const result = validateTransactionInput({
      ...webCreatePayload(),
      merchant: "  Dominos  ",
      notes: "  pizza night ",
      upiId: " Shop@YBL ",
    });

    assert.equal(result.merchant, "Dominos");
    assert.equal(result.notes, "pizza night");
    assert.equal(result.upiId, "shop@ybl");
  });

  test("blank or null become null", () => {
    const result = validateTransactionInput({ ...webCreatePayload(), merchant: "   ", notes: null, upiId: "" });

    assert.equal(result.merchant, null);
    assert.equal(result.notes, null);
    assert.equal(result.upiId, null);
  });

  for (const [field, max] of [["merchant", LIMITS.merchant], ["notes", LIMITS.notes], ["upiId", LIMITS.upiId]]) {
    test(`${field}: ${max} characters accepted, ${max + 1} rejected`, () => {
      validateTransactionInput({ ...webCreatePayload(), [field]: "a".repeat(max) });
      assert.ok(field in fieldsOf(() => validateTransactionInput({ ...webCreatePayload(), [field]: "a".repeat(max + 1) })));
    });

    test(`${field}: non-text is rejected`, () => {
      assert.ok(field in fieldsOf(() => validateTransactionInput({ ...webCreatePayload(), [field]: { $ne: "" } })));
    });
  }
});

describe("update (partial)", () => {
  test("only fields that are present are returned", () => {
    assert.deepEqual(validateTransactionInput({ amount: "99.5" }, { partial: true }), { amount: 99.5 });
  });

  test("an empty update is allowed and changes nothing", () => {
    assert.deepEqual(validateTransactionInput({}, { partial: true }), {});
  });

  test("text fields can be cleared", () => {
    assert.deepEqual(validateTransactionInput({ notes: "", merchant: null }, { partial: true }), {
      notes: null,
      merchant: null,
    });
  });

  test("present fields are still validated", () => {
    const fields = fieldsOf(() =>
      validateTransactionInput({ amount: -1, transactionDate: "2026-02-31", category: "FOOD", debited: "no" }, { partial: true })
    );

    assert.deepEqual(Object.keys(fields).sort(), ["amount", "category", "debited", "transactionDate"]);
  });

  test("a null date is rejected rather than ignored", () => {
    assert.ok("transactionDate" in fieldsOf(() => validateTransactionInput({ transactionDate: null }, { partial: true })));
  });
});

describe("search filters", () => {
  test("what the web app sends is accepted", () => {
    assert.deepEqual(validateSearchFilters({ startDate: "2026-12-01", endDate: "2026-12-10", query: " zepto " }), {
      startDate: new Date("2026-12-01T00:00:00.000Z"),
      endDate: new Date("2026-12-10T00:00:00.000Z"),
      query: "zepto",
    });
  });

  test("empty or missing filters mean no filter", () => {
    assert.deepEqual(validateSearchFilters({ startDate: "", endDate: undefined, query: "  " }), {});
    assert.deepEqual(validateSearchFilters(), {});
  });

  test("debited accepts true/false as booleans or strings", () => {
    assert.deepEqual(validateSearchFilters({ debited: "true" }), { debited: true });
    assert.deepEqual(validateSearchFilters({ debited: "false" }), { debited: false });
    assert.deepEqual(validateSearchFilters({ debited: false }), { debited: false });
  });

  test("category and source must be known values", () => {
    assert.deepEqual(validateSearchFilters({ category: "BILLS", source: "EMAIL" }), { category: "BILLS", source: "EMAIL" });
    assert.deepEqual(validateSearchFilters({ source: "SMS" }), { source: "SMS" });

    const fields = fieldsOf(() => validateSearchFilters({ category: "FOOD", source: "FAX" }));
    assert.deepEqual(Object.keys(fields).sort(), ["category", "source"]);
  });

  test("invalid values are reported, not silently dropped", () => {
    const fields = fieldsOf(() =>
      validateSearchFilters({ startDate: "2026-02-31", endDate: "soon", debited: "maybe", query: "a".repeat(LIMITS.searchQuery + 1) })
    );

    assert.deepEqual(Object.keys(fields).sort(), ["debited", "endDate", "query", "startDate"]);
  });

  test("repeated query parameters (arrays) are rejected", () => {
    const fields = fieldsOf(() => validateSearchFilters({ query: ["a", "b"], startDate: ["2026-12-01", "2026-12-02"] }));

    assert.deepEqual(Object.keys(fields).sort(), ["query", "startDate"]);
  });
});
