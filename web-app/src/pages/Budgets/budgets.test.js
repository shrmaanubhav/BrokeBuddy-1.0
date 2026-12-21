import test from "node:test";
import assert from "node:assert/strict";

import { barWidth, budgetLabel, budgetStatusText, budgetTone, formatINR, sortBudgets } from "./budgets.js";

test("labels", () => {
  assert.equal(budgetLabel({ period: "MONTHLY", category: "DINING" }), "Monthly · Dining");
  assert.equal(budgetLabel({ period: "WEEKLY", category: null }), "Weekly · All spending");
  assert.equal(formatINR(123456.5), "₹1,23,456.5");
});

test("tone and bar", () => {
  assert.equal(budgetTone({ percentUsed: 45 }), "ok");
  assert.equal(budgetTone({ percentUsed: 80 }), "warning");
  assert.equal(budgetTone({ percentUsed: 100, over: false }), "warning");
  assert.equal(budgetTone({ percentUsed: 130, over: true }), "over");
  assert.equal(barWidth({ percentUsed: 130 }), 100);
  assert.equal(barWidth({ percentUsed: -5 }), 0);
});

test("status text", () => {
  assert.equal(budgetStatusText({ remaining: 550, daysLeft: 7 }), "₹550 left · 7 days left");
  assert.equal(budgetStatusText({ remaining: -120, over: true, daysLeft: 3 }), "₹120 over · 3 days left");
  assert.equal(budgetStatusText({ remaining: 10, daysLeft: 1 }), "₹10 left · last day");
});

test("order: monthly first, overall before categories", () => {
  const sorted = sortBudgets([
    { period: "WEEKLY", category: null },
    { period: "MONTHLY", category: "TRAVEL" },
    { period: "MONTHLY", category: null },
    { period: "MONTHLY", category: "DINING" },
  ]);
  assert.deepEqual(sorted.map(budgetLabel), ["Monthly · All spending", "Monthly · Dining", "Monthly · Travel", "Weekly · All spending"]);
});
