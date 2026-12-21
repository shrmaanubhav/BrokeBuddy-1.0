import test from "node:test";
import assert from "node:assert/strict";

import { compactINR, formatINR, monthOptions, niceScale, rangeLabel, shortMonth, spendingChange } from "./insights.js";

test("month picker goes back across the year", () => {
  const opts = monthOptions("2026-02", 4);
  assert.deepEqual(opts.map((o) => o.value), ["2026-02", "2026-01", "2025-12", "2025-11"]);
  assert.equal(opts[2].label, "December 2025");
  assert.equal(shortMonth("2026-07"), "Jul");
  assert.equal(shortMonth("2026-07", true), "Jul 26");
});

test("money and ranges", () => {
  assert.equal(formatINR(123456.4), "₹1,23,456");
  assert.equal(formatINR(-500), "−₹500");
  assert.equal(formatINR(500, { sign: true }), "+₹500");
  assert.equal(rangeLabel({ startDate: "2026-11-01", endDate: "2026-11-21" }), "1–21 Nov");
  assert.equal(compactINR(1500), "₹1.5k");
  assert.equal(compactINR(250000), "₹2.5L");
  assert.equal(compactINR(400), "₹400");
});

test("spending change wording", () => {
  const previous = { startDate: "2026-11-01", endDate: "2026-11-21" };
  assert.deepEqual(spendingChange({ change: { spent: { amount: 3000, percent: 300 } }, previous }), { tone: "up", text: "▲ 300% (₹3,000) vs 1–21 Nov" });
  assert.deepEqual(spendingChange({ change: { spent: { amount: -250, percent: -5.26 } }, previous }), { tone: "down", text: "▼ 5.3% (₹250) vs 1–21 Nov" });
  assert.equal(spendingChange({ change: { spent: { amount: 0, percent: 0 } }, previous }).tone, "flat");
  assert.deepEqual(spendingChange({ change: { spent: { amount: 800, percent: null } }, previous }), { tone: "none", text: "Nothing spent 1–21 Nov" });
});

test("axis scale is round and covers the max", () => {
  assert.deepEqual(niceScale(8000), { top: 10000, ticks: [0, 5000, 10000] });
  assert.deepEqual(niceScale(950), { top: 1000, ticks: [0, 500, 1000] });
  assert.equal(niceScale(0).top, 1000);
  const s = niceScale(54321);
  assert.ok(s.top >= 54321 && s.ticks.at(-1) === s.top);
});
