import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { payeeMatchRank, round2, trendPeriodCount } from "../src/services/analytics.service.js";
import { parseToolArgs, ToolArgumentError } from "../src/internal/toolArgs.js";
import {
  MAX_TREND_PERIODS,
  analyticsTools,
  comparePeriodsTool,
  findPayeesTool,
  spendingSummaryTool,
  spendingTrendTool,
  topTransactionsTool,
} from "../src/internal/tools/analytics.js";

describe("payeeMatchRank", () => {
  test("exact, partial, typo and no match", () => {
    assert.equal(payeeMatchRank("swiggy", "Swiggy"), 3);
    assert.equal(payeeMatchRank("  SWIGGY ", "swiggy"), 3);
    assert.equal(payeeMatchRank("asha", "ASHA VERMA"), 2);
    assert.equal(payeeMatchRank("swigy", "Swiggy"), 1);
    assert.equal(payeeMatchRank("zomto", "Zomato"), 1);
    assert.equal(payeeMatchRank("verma", "ASHA VERMA"), 2);
    assert.equal(payeeMatchRank("rahul", "rahul-k@okaxis"), 2);
    assert.equal(payeeMatchRank("uber", "Swiggy"), 0);
    assert.equal(payeeMatchRank("zepto", "Zomato"), 0);
  });

  test("very short names only match exactly or as part of a name", () => {
    assert.equal(payeeMatchRank("ab", "Abhishek"), 2);
    assert.equal(payeeMatchRank("xy", "ab"), 0);
    assert.equal(payeeMatchRank("", "Swiggy"), 0);
  });
});

describe("trendPeriodCount", () => {
  test("days, Monday-start weeks and calendar months", () => {
    assert.equal(trendPeriodCount("2026-12-01", "2026-12-31", "day"), 31);
    // 2026-12-01 is a Tuesday: weeks start Nov 30, Dec 7, 14, 21, 28.
    assert.equal(trendPeriodCount("2026-12-01", "2026-12-31", "week"), 5);
    assert.equal(trendPeriodCount("2026-12-07", "2026-12-13", "week"), 1);
    assert.equal(trendPeriodCount("2026-01-15", "2026-12-02", "month"), 12);
    assert.equal(trendPeriodCount("2025-12-31", "2026-01-01", "month"), 2);
  });
});

test("round2 rounds to paise without float noise", () => {
  assert.equal(round2(0.1 + 0.2), 0.3);
  assert.equal(round2(1.005), 1.01);
  assert.equal(round2(2.675), 2.68);
});

/** Analytics service stub that records calls. */
const stub = (overrides = {}) => {
  const calls = [];
  const record = (name, value) => async (...args) => {
    calls.push({ name, args });
    return typeof value === "function" ? value(...args) : value;
  };
  return {
    calls,
    services: {
      analytics: {
        findPayees: record("findPayees", { matches: [], more: 0 }),
        getSummary: record("getSummary", { spent: 100, received: 0, net: -100, spentCount: 1, receivedCount: 0 }),
        getTopTransactions: record("getTopTransactions", { transactions: [] }),
        comparePeriods: record("comparePeriods", {
          first: { spent: 100, received: 0, net: -100, spentCount: 1, receivedCount: 0 },
          second: { spent: 150, received: 0, net: -150, spentCount: 2, receivedCount: 0 },
          change: { spent: { amount: 50, percent: 50 }, received: { amount: 0, percent: null } },
        }),
        getTrend: record("getTrend", { granularity: "month", periods: [] }),
        ...overrides,
      },
    },
  };
};

const run = (tool, args, services) => tool.handler("user-1", parseToolArgs(args, tool.params), { services });

describe("analytics tools", () => {
  test("every tool is read-only and has a real description", () => {
    for (const tool of analyticsTools) {
      assert.equal(tool.scope, "read", tool.name);
      assert.ok(tool.description.length > 40, tool.name);
      assert.ok(!("user_id" in tool.params) && !("userId" in tool.params), tool.name);
    }
  });

  test("the user comes from the context, arguments map onto service filters", async () => {
    const { services, calls } = stub();

    await run(spendingSummaryTool, { start_date: "2026-12-01", end_date: "2026-12-19", category: "DINING", payee: "Swiggy" }, services);

    assert.deepEqual(calls[0].args, [
      "user-1",
      { startDate: "2026-12-01", endDate: "2026-12-19", category: "DINING", payee: "Swiggy", direction: undefined },
    ]);
  });

  test("an unknown payee says so and points at find_payees, rather than reporting ₹0", async () => {
    const { services } = stub({ getSummary: async () => ({ payeeFound: false }) });

    const result = await run(spendingSummaryTool, { payee: "Nobody" }, services);

    assert.equal(result.payee_found, false);
    assert.match(result.message, /find_payees/);
    assert.ok(!("total_spent" in result));
  });

  test("backwards periods are refused before any query", async () => {
    const { services, calls } = stub();

    await assert.rejects(run(spendingSummaryTool, { start_date: "2026-12-19", end_date: "2026-12-01" }, services), ToolArgumentError);
    await assert.rejects(
      run(comparePeriodsTool, { first_start: "2026-11-01", first_end: "2026-11-30", second_start: "2026-12-19", second_end: "2026-12-01" }, services),
      (error) => "second_end" in error.fields
    );
    assert.equal(calls.length, 0);
  });

  test("a trend with too many periods is refused with a fix the model can apply", async () => {
    const { services, calls } = stub();

    await assert.rejects(
      run(spendingTrendTool, { start_date: "2026-01-01", end_date: "2026-12-31", granularity: "day" }, services),
      (error) => /365 periods/.test(error.fields.granularity) && error.fields.granularity.includes(String(MAX_TREND_PERIODS))
    );
    assert.equal(calls.length, 0);

    await run(spendingTrendTool, { start_date: "2026-01-01", end_date: "2026-12-31", granularity: "month" }, services);
    assert.equal(calls.length, 1);
  });

  test("defaults: top transactions are the 5 largest spends", async () => {
    const { services, calls } = stub();

    await run(topTransactionsTool, {}, services);

    assert.equal(calls[0].args[1].direction, "spent");
    assert.deepEqual(calls[0].args[2], { order: "largest", limit: 5 });
  });

  test("compare_periods reports both periods and the change", async () => {
    const { services } = stub();

    const result = await run(comparePeriodsTool, { first_start: "2026-11-01", first_end: "2026-11-30", second_start: "2026-12-01", second_end: "2026-12-19" }, services);

    assert.equal(result.first.start_date, "2026-11-01");
    assert.equal(result.second.total_spent, 150);
    assert.deepEqual(result.change.spent, { amount: 50, percent: 50 });
  });

  test("find_payees needs a name", () => {
    assert.throws(() => parseToolArgs({}, findPayeesTool.params), ToolArgumentError);
  });
});
