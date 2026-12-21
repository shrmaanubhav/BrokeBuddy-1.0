import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { insightRanges } from "../src/services/insights.service.js";
import { createInsightsHandlers } from "../src/controllers/insights.controller.js";
import { ValidationError } from "../src/services/transaction.validation.js";

describe("insightRanges", () => {
  test("the current month runs to today and compares with the same days of last month", () => {
    assert.deepEqual(insightRanges("2026-12", "2026-12-21"), {
      month: "2026-12",
      isCurrent: true,
      period: { startDate: "2026-12-01", endDate: "2026-12-21" },
      previous: { startDate: "2026-11-01", endDate: "2026-11-21" },
      trend: { startDate: "2026-07-01", endDate: "2026-12-21" },
    });
  });

  test("a past month is whole and compares with the whole month before", () => {
    const r = insightRanges("2026-03", "2026-12-21");
    assert.equal(r.isCurrent, false);
    assert.deepEqual(r.period, { startDate: "2026-03-01", endDate: "2026-03-31" });
    assert.deepEqual(r.previous, { startDate: "2026-02-01", endDate: "2026-02-28" });
    assert.deepEqual(r.trend, { startDate: "2025-10-01", endDate: "2026-03-31" });
  });

  test("31 March so far is compared with all of February, not past its end", () => {
    assert.deepEqual(insightRanges("2028-03", "2028-03-31").previous, { startDate: "2028-02-01", endDate: "2028-02-29" });
  });

  test("January goes back into the previous year", () => {
    const r = insightRanges("2027-01", "2027-01-05");
    assert.deepEqual(r.previous, { startDate: "2026-12-01", endDate: "2026-12-05" });
    assert.equal(r.trend.startDate, "2026-08-01");
  });

  test("bad or future months are refused", () => {
    for (const month of ["2026-13", "2026-1", "26-12", "2026-12-01", "", null, "2026-00"]) {
      assert.throws(() => insightRanges(month, "2026-12-21"), ValidationError, String(month));
    }
    assert.throws(() => insightRanges("2027-01", "2026-12-21"), /VALIDATION_ERROR/);
  });
});

describe("GET /api/insights handler", () => {
  const call = async (service, query) => {
    const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
    await createInsightsHandlers(service).monthly({ user: { id: "user-1" }, query }, res);
    return res;
  };

  test("uses the logged-in user, never a query field", async () => {
    let seen;
    const res = await call({ monthly: async (userId, month) => { seen = { userId, month }; return { ok: true }; } }, { month: "2026-11", userId: "someone-else" });
    assert.deepEqual(seen, { userId: "user-1", month: "2026-11" });
    assert.deepEqual(res.body, { ok: true });
  });

  test("400 for a bad month, including arrays", async () => {
    const service = { monthly: async (_, month) => insightRanges(month, "2026-12-21") };
    assert.equal((await call(service, { month: "2026-13" })).statusCode, 400);
    assert.equal((await call(service, { month: ["2026-11", "2026-10"] })).statusCode, 400);
  });

  test("500 hides the error", async () => {
    const original = console.error;
    console.error = () => {};
    try {
      const res = await call({ monthly: async () => { throw new Error("db down: secret"); } }, {});
      assert.equal(res.statusCode, 500);
      assert.deepEqual(res.body, { message: "Failed to load insights" });
    } finally {
      console.error = original;
    }
  });
});
