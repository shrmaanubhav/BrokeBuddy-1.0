// Analytics against a real PostgreSQL (npm run test:db). Every figure here is
// worked out by hand from the rows below, so the tests check the sums, date
// boundaries and payee grouping that Prisma and Postgres actually produce.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";

import prisma from "../../src/lib/prisma.js";
import { analyticsService as analytics } from "../../src/services/analytics.service.js";
import { createInternalApp } from "../../src/internal/app.js";
import { mintToolContext } from "../../src/internal/toolContext.js";

let alice;
let bob;

const row = (userId, amount, date, { debited = true, merchant = null, upiId = null, category = "OTHER" } = {}) => ({
  userId,
  amount,
  debited,
  merchant,
  upiId,
  category,
  source: "MANUAL",
  transactionDate: new Date(`${date}T00:00:00.000Z`),
});

before(async () => {
  await prisma.transaction.deleteMany();
  await prisma.nickname.deleteMany();
  await prisma.user.deleteMany();

  alice = await prisma.user.create({ data: { name: "Alice", email: "alice@example.test", googleId: "g-alice" } });
  bob = await prisma.user.create({ data: { name: "Bob", email: "bob@example.test", googleId: "g-bob" } });

  const a = alice.id;
  await prisma.transaction.createMany({
    data: [
      // November
      row(a, 500, "2026-11-30", { merchant: "Swiggy", upiId: "swiggy@icici", category: "DINING" }),
      row(a, 2000, "2026-11-15", { upiId: "rahul.k@okaxis" }),
      row(a, 40000, "2026-11-01", { debited: false, merchant: "ACME PAYROLL" }),
      // December
      row(a, 320.5, "2026-12-01", { merchant: "Swiggy", upiId: "swiggy@icici", category: "DINING" }),
      row(a, 450, "2026-12-18", { merchant: "Swiggy", upiId: "swiggy@icici", category: "DINING" }),
      row(a, 0.1, "2026-12-02", { merchant: "Tea Stall", category: "DINING" }),
      row(a, 0.2, "2026-12-02", { merchant: "Tea Stall", category: "DINING" }),
      row(a, 1299, "2026-12-10", { merchant: "Amazon", category: "SHOPPING" }),
      row(a, 210, "2026-12-07", { merchant: "Uber", category: "TRAVEL" }),
      row(a, 1000, "2026-12-12", { upiId: "rahul.k@okaxis" }),
      row(a, 600, "2026-12-14", { upiId: "rahul99@ybl" }),
      row(a, 500, "2026-12-20", { merchant: "ASHA VERMA", upiId: "asha@okhdfc" }),
      row(a, 750, "2026-12-31", { debited: false, merchant: "ASHA VERMA", upiId: "asha@okhdfc" }),
      row(a, 99, "2027-01-01", { merchant: "Swiggy", upiId: "swiggy@icici", category: "DINING" }),
      // Bob: same payee names and dates, very different amounts.
      row(bob.id, 77777, "2026-12-18", { merchant: "Swiggy", upiId: "swiggy@icici", category: "DINING" }),
      row(bob.id, 55555, "2026-12-12", { upiId: "rahul.k@okaxis" }),
      row(bob.id, 4444, "2026-12-05", { merchant: "Hidden Bakery" }),
    ],
  });

  // Alice calls both of Rahul's UPI IDs "Rahul": one payee.
  await prisma.nickname.createMany({
    data: [
      { userId: a, upiId: "rahul.k@okaxis", nickname: "Rahul" },
      { userId: a, upiId: "rahul99@ybl", nickname: "Rahul" },
      { userId: bob.id, upiId: "rahul.k@okaxis", nickname: "Rahul" },
    ],
  });
});

after(() => prisma.$disconnect());

const DEC = { startDate: "2026-12-01", endDate: "2026-12-31" };

describe("getSummary", () => {
  test("December: inclusive of the 1st and the 31st, excluding Nov 30 and Jan 1", async () => {
    // 320.5 + 450 + 0.1 + 0.2 + 1299 + 210 + 1000 + 600 + 500
    assert.deepEqual(await analytics.getSummary(alice.id, DEC), {
      spent: 4379.8,
      received: 750,
      net: -3629.8,
      spentCount: 9,
      receivedCount: 1,
      days: 31,
      averageSpentPerDay: 141.28,
    });
  });

  test("a single day", async () => {
    const result = await analytics.getSummary(alice.id, { startDate: "2026-12-02", endDate: "2026-12-02" });

    assert.equal(result.spent, 0.3);
    assert.equal(result.spentCount, 2);
  });

  test("all time", async () => {
    const result = await analytics.getSummary(alice.id, {});

    assert.equal(result.spent, 6978.8);
    assert.equal(result.received, 40750);
    assert.equal(result.days, undefined);
  });

  test("by category", async () => {
    assert.equal((await analytics.getSummary(alice.id, { ...DEC, category: "DINING" })).spent, 770.8);
  });

  test("by payee: both of Rahul's UPI IDs, matched case-insensitively", async () => {
    assert.equal((await analytics.getSummary(alice.id, { ...DEC, payee: "rahul" })).spent, 1600);
    assert.equal((await analytics.getSummary(alice.id, { payee: "Rahul" })).spent, 3600);
  });

  test("by payee with a typo: not found (the model must call find_payees first)", async () => {
    assert.deepEqual(await analytics.getSummary(alice.id, { payee: "Swigy" }), { payeeFound: false });
  });

  test("Bob's rows never count for Alice, and the other way round", async () => {
    assert.equal((await analytics.getSummary(alice.id, { ...DEC, payee: "Swiggy" })).spent, 770.5);
    assert.equal((await analytics.getSummary(bob.id, DEC)).spent, 137776);
  });
});

test("a payee only another user has is 'not found', not ₹0", async () => {
  assert.deepEqual(await analytics.getSummary(alice.id, { payee: "Hidden Bakery" }), { payeeFound: false });
  assert.deepEqual((await analytics.findPayees(alice.id, "Hidden Bakery")).matches, []);
  assert.equal((await analytics.getSummary(bob.id, { payee: "Hidden Bakery" })).spent, 4444);
});

describe("findPayees", () => {
  test("typos, nicknames and partial names", async () => {
    const swiggy = await analytics.findPayees(alice.id, "swigy");
    assert.deepEqual(swiggy.matches.map((m) => [m.payee, m.match]), [["Swiggy", "similar"]]);
    assert.equal(swiggy.matches[0].transactions, 4);
    assert.equal(swiggy.matches[0].spent, 1369.5);
    assert.equal(swiggy.matches[0].lastDate, "2027-01-01");

    const rahul = await analytics.findPayees(alice.id, "Rahul");
    assert.deepEqual(rahul.matches.map((m) => [m.payee, m.match, m.transactions]), [["Rahul", "exact", 3]]);

    assert.deepEqual((await analytics.findPayees(alice.id, "asha")).matches.map((m) => m.payee), ["ASHA VERMA"]);
  });

  test("only the user's own payees", async () => {
    assert.deepEqual((await analytics.findPayees(bob.id, "amazon")).matches, []);
  });
});

describe("breakdowns", () => {
  test("category breakdown for December, largest first, with shares", async () => {
    const result = await analytics.getCategoryBreakdown(alice.id, { ...DEC, direction: "spent" });

    assert.equal(result.total, 4379.8);
    assert.deepEqual(
      result.categories.map((c) => [c.category, c.amount, c.transactions]),
      [
        ["OTHER", 2100, 3],
        ["SHOPPING", 1299, 1],
        ["DINING", 770.8, 4],
        ["TRAVEL", 210, 1],
      ]
    );
    assert.equal(result.categories[0].share, 47.95);
  });

  test("payee breakdown merges nicknamed UPI IDs and lists the rest as others", async () => {
    const result = await analytics.getPayeeBreakdown(alice.id, DEC, { limit: 2 });

    assert.deepEqual(result.payees.map((p) => [p.payee, p.amount, p.transactions]), [
      ["Rahul", 1600, 2],
      ["Amazon", 1299, 1],
    ]);
    assert.deepEqual(result.others, { payees: 4, amount: 1480.8 });
    assert.equal(result.total, 4379.8);
  });

  test("received breakdown", async () => {
    const result = await analytics.getPayeeBreakdown(alice.id, { direction: "received" });

    assert.deepEqual(result.payees.map((p) => [p.payee, p.amount]), [
      ["ACME PAYROLL", 40000],
      ["ASHA VERMA", 750],
    ]);
  });
});

describe("getTopTransactions", () => {
  test("largest spends in December", async () => {
    const result = await analytics.getTopTransactions(alice.id, DEC, { limit: 3 });

    assert.deepEqual(result.transactions.map((t) => [t.payee, t.amount, t.date]), [
      ["Amazon", 1299, "2026-12-10"],
      ["Rahul", 1000, "2026-12-12"],
      ["Rahul", 600, "2026-12-14"],
    ]);
  });

  test("smallest, for one payee", async () => {
    const result = await analytics.getTopTransactions(alice.id, { payee: "Swiggy" }, { order: "smallest", limit: 2 });

    assert.deepEqual(result.transactions.map((t) => t.amount), [99, 320.5]);
  });
});

describe("comparePeriods", () => {
  test("November against December", async () => {
    const result = await analytics.comparePeriods(
      alice.id,
      { startDate: "2026-11-01", endDate: "2026-11-30" },
      DEC
    );

    assert.equal(result.first.spent, 2500);
    assert.equal(result.second.spent, 4379.8);
    assert.deepEqual(result.change.spent, { amount: 1879.8, percent: 75.19 });
    // -98.125 rounds half up.
    assert.deepEqual(result.change.received, { amount: -39250, percent: -98.12 });
  });

  test("percent is null when the first period is zero", async () => {
    const result = await analytics.comparePeriods(
      alice.id,
      { startDate: "2026-10-01", endDate: "2026-10-31" },
      DEC
    );

    assert.equal(result.change.spent.percent, null);
  });
});

describe("getTrend", () => {
  test("weeks start on Monday, are cut to the range, and empty weeks are zero", async () => {
    const result = await analytics.getTrend(alice.id, DEC, { granularity: "week" });

    assert.deepEqual(result.periods, [
      { from: "2026-12-01", to: "2026-12-06", spent: 320.8, received: 0 },
      { from: "2026-12-07", to: "2026-12-13", spent: 2509, received: 0 },
      { from: "2026-12-14", to: "2026-12-20", spent: 1550, received: 0 },
      { from: "2026-12-21", to: "2026-12-27", spent: 0, received: 0 },
      { from: "2026-12-28", to: "2026-12-31", spent: 0, received: 750 },
    ]);
  });

  test("months across a year boundary, for one payee", async () => {
    const result = await analytics.getTrend(
      alice.id,
      { startDate: "2026-11-15", endDate: "2027-01-31", payee: "Swiggy" },
      { granularity: "month" }
    );

    assert.deepEqual(result.periods.map((p) => [p.from, p.to, p.spent]), [
      ["2026-11-15", "2026-11-30", 500],
      ["2026-12-01", "2026-12-31", 770.5],
      ["2027-01-01", "2027-01-31", 99],
    ]);
  });
});

describe("over HTTP, through the internal tool API", () => {
  let server;
  let base;

  before(async () => {
    await new Promise((resolve) => {
      server = createInternalApp({ log: {} }).listen(0, "127.0.0.1", resolve);
    });
    base = `http://127.0.0.1:${server.address().port}/internal/tools`;
  });

  after(() => new Promise((resolve) => server.close(resolve)));

  const call = async (user, name, args) => {
    const res = await fetch(`${base}/${name}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "X-Internal-Token": process.env.INTERNAL_API_TOKEN,
        "X-Tool-Context": mintToolContext({ userId: user.id, requestId: "db-test" }),
      },
      body: JSON.stringify({ args }),
    });
    return { status: res.status, body: await res.json() };
  };

  test("find a payee, then use the exact name", async () => {
    const found = await call(alice, "find_payees", { name: "swigy" });
    const payee = found.body.result.matches[0].payee;

    const { status, body } = await call(alice, "get_spending_summary", { payee, start_date: "2026-12-01", end_date: "2026-12-31" });

    assert.equal(status, 200);
    assert.equal(body.result.total_spent, 770.5);
    assert.equal(body.result.spent_transactions, 2);
  });

  test("the same call for Bob gives Bob's numbers", async () => {
    const { body } = await call(bob, "get_spending_summary", { payee: "Swiggy", start_date: "2026-12-01", end_date: "2026-12-31" });

    assert.equal(body.result.total_spent, 77777);
  });

  test("search_transactions agrees with the analytics totals", async () => {
    const { body } = await call(alice, "search_transactions", { direction: "spent", start_date: "2026-12-01", end_date: "2026-12-31" });

    assert.equal(body.result.count, 9);
    assert.equal(body.result.total_spent, 4379.8);
  });

  test("every analytics tool answers for a December question", async () => {
    const dec = { start_date: "2026-12-01", end_date: "2026-12-31" };
    const calls = {
      get_category_breakdown: dec,
      get_payee_breakdown: dec,
      get_top_transactions: dec,
      compare_periods: { first_start: "2026-11-01", first_end: "2026-11-30", second_start: "2026-12-01", second_end: "2026-12-31" },
      get_spending_trend: { ...dec, granularity: "week" },
    };
    for (const [name, args] of Object.entries(calls)) {
      const { status, body } = await call(alice, name, args);
      assert.equal(status, 200, `${name}: ${JSON.stringify(body)}`);
    }
  });
});
