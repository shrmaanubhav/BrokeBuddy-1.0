// The Insights endpoint against a real PostgreSQL: figures, ranges, isolation.
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";

import prisma from "../../src/lib/prisma.js";
import { createInsightsService } from "../../src/services/insights.service.js";

let alice;
let bob;
// Monday 21 Dec 2026, 10:00 in India.
const insights = createInsightsService({ now: () => new Date("2026-12-21T04:30:00Z") });

before(async () => {
  alice = await prisma.user.create({ data: { name: "Alice I", email: "alice-i@example.test", googleId: "g-alice-i" } });
  bob = await prisma.user.create({ data: { name: "Bob I", email: "bob-i@example.test", googleId: "g-bob-i" } });
});

beforeEach(async () => {
  await prisma.transaction.deleteMany({ where: { userId: { in: [alice.id, bob.id] } } });
});

after(async () => {
  await prisma.user.deleteMany({ where: { id: { in: [alice.id, bob.id] } } });
  await prisma.$disconnect();
});

const tx = (user, amount, date, category, merchant, debited = true) =>
  prisma.transaction.create({
    data: { userId: user.id, amount, debited, transactionDate: new Date(`${date}T00:00:00Z`), category, merchant, source: "MANUAL" },
  });

test("this month: totals, same-days comparison, categories, payees, largest, trend", async () => {
  await tx(alice, 1200, "2026-12-03", "DINING", "Swiggy");
  await tx(alice, 300, "2026-12-20", "DINING", "Zomato");
  await tx(alice, 2500, "2026-12-10", "SHOPPING", "Amazon");
  await tx(alice, 50000, "2026-12-01", "OTHER", "Employer", false);
  await tx(alice, 999, "2026-12-22", "DINING", "Swiggy"); // after today: not counted
  await tx(alice, 1000, "2026-11-15", "DINING", "Swiggy"); // same days last month
  await tx(alice, 7000, "2026-11-25", "TRAVEL", "IndiGo"); // after the 21st: not compared
  await tx(alice, 400, "2026-07-02", "TRAVEL", "Uber");
  await tx(alice, 999, "2026-06-30", "TRAVEL", "Uber"); // before the 6-month trend
  await tx(bob, 88888, "2026-12-05", "DINING", "Swiggy");

  const r = await insights.monthly(alice.id);
  assert.equal(r.month, "2026-12");
  assert.equal(r.isCurrent, true);
  assert.equal(r.summary.spent, 4000);
  assert.equal(r.summary.received, 50000);
  assert.equal(r.summary.days, 21);
  assert.equal(r.previous.spent, 1000);
  assert.equal(r.previous.endDate, "2026-11-21");
  assert.deepEqual(r.change.spent, { amount: 3000, percent: 300 });
  assert.deepEqual(
    r.categories.map((c) => [c.category, c.amount, c.share]),
    [["SHOPPING", 2500, 62.5], ["DINING", 1500, 37.5]],
  );
  assert.deepEqual(r.payees.list.map((p) => [p.payee, p.amount]), [["Amazon", 2500], ["Swiggy", 1200], ["Zomato", 300]]);
  assert.deepEqual(r.largest.map((t) => t.amount), [2500, 1200, 300]);
  assert.deepEqual(r.trend, [
    { month: "2026-07", spent: 400, received: 0 },
    { month: "2026-08", spent: 0, received: 0 },
    { month: "2026-09", spent: 0, received: 0 },
    { month: "2026-10", spent: 0, received: 0 },
    { month: "2026-11", spent: 8000, received: 0 },
    { month: "2026-12", spent: 4000, received: 50000 },
  ]);
});

test("a past month is whole; an empty one is all zeros, not an error", async () => {
  await tx(alice, 1000, "2026-11-15", "DINING", "Swiggy");
  await tx(alice, 7000, "2026-11-25", "TRAVEL", "IndiGo");

  const nov = await insights.monthly(alice.id, "2026-11");
  assert.equal(nov.isCurrent, false);
  assert.equal(nov.summary.spent, 8000);
  assert.equal(nov.summary.days, 30);
  assert.equal(nov.previous.spent, 0);
  assert.equal(nov.change.spent.percent, null);

  const empty = await insights.monthly(alice.id, "2026-05");
  assert.equal(empty.summary.spent, 0);
  assert.deepEqual(empty.categories, []);
  assert.deepEqual(empty.payees.list, []);
  assert.deepEqual(empty.largest, []);
  assert.equal(empty.trend.length, 6);
});

test("only the user's own transactions", async () => {
  await tx(bob, 88888, "2026-12-05", "DINING", "Swiggy");
  const r = await insights.monthly(alice.id);
  assert.equal(r.summary.spent, 0);
  assert.deepEqual(r.payees.list, []);
  assert.deepEqual(r.largest, []);
  assert.ok(r.trend.every((p) => p.spent === 0));
});
