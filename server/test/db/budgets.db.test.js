// Budgets against a real PostgreSQL: storage, spending per period, BUD's proposals.
import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";

import prisma from "../../src/lib/prisma.js";
import { createInternalApp } from "../../src/internal/app.js";
import { SCOPES, mintToolContext } from "../../src/internal/toolContext.js";
import { budgetService, createBudgetService } from "../../src/services/budget.service.js";
import { conversationService as conversations } from "../../src/services/conversation.service.js";
import { pendingActionService as actions } from "../../src/services/pendingAction.service.js";

let alice;
let bob;
let server;
let base;
// Monday 21 Dec 2026, 10:00 in India.
const budgets = createBudgetService({ now: () => new Date("2026-12-21T04:30:00Z") });

before(async () => {
  alice = await prisma.user.create({ data: { name: "Alice B", email: "alice-b@example.test", googleId: "g-alice-b" } });
  bob = await prisma.user.create({ data: { name: "Bob B", email: "bob-b@example.test", googleId: "g-bob-b" } });
  await new Promise((resolve) => {
    server = createInternalApp({ log: {} }).listen(0, "127.0.0.1", resolve);
  });
  base = `http://127.0.0.1:${server.address().port}/internal/tools`;
});

beforeEach(async () => {
  for (const model of [prisma.transaction, prisma.budget, prisma.pendingAction]) {
    await model.deleteMany({ where: { userId: { in: [alice.id, bob.id] } } });
  }
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await prisma.user.deleteMany({ where: { id: { in: [alice.id, bob.id] } } });
  await prisma.$disconnect();
});

const spend = (user, amount, date, category = "DINING", extra = {}) =>
  prisma.transaction.create({
    data: { userId: user.id, amount, debited: true, transactionDate: new Date(`${date}T00:00:00Z`), category, source: "MANUAL", ...extra },
  });

const callTool = async (user, tool, args, requestId = `rid-${Math.random()}`) => {
  const res = await fetch(`${base}/${tool}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "X-Internal-Token": process.env.INTERNAL_API_TOKEN,
      "X-Tool-Context": mintToolContext({ userId: user.id, requestId, scopes: [SCOPES.READ, SCOPES.PROPOSE] }),
    },
    body: JSON.stringify({ args }),
  });
  return { status: res.status, body: await res.json(), requestId };
};

const proposeInChat = async (user, tool, args) => {
  const { body, requestId } = await callTool(user, tool, args);
  const conversationId = await conversations.addTurn(user.id, null, { query: "q", response: "Please confirm." });
  return { result: body.result, action: await actions.attachToConversation(user.id, requestId, conversationId) };
};

describe("storing budgets", () => {
  test("one budget per period and scope; setting again replaces the amount", async () => {
    await budgetService.set(alice.id, { period: "MONTHLY", amount: 20000 });
    await budgetService.set(alice.id, { period: "MONTHLY", amount: 25000 }); // overall again
    await budgetService.set(alice.id, { period: "MONTHLY", category: "DINING", amount: 5000 });
    await budgetService.set(alice.id, { period: "WEEKLY", amount: 4000 });

    const rows = await prisma.budget.findMany({ where: { userId: alice.id }, orderBy: [{ period: "asc" }, { scopeKey: "asc" }] });
    assert.deepEqual(rows.map((b) => [b.period, b.category, b.amount]), [
      ["WEEKLY", null, 4000],
      ["MONTHLY", null, 25000],
      ["MONTHLY", "DINING", 5000],
    ]);
  });

  test("two overall budgets can't exist even if written at the same moment", async () => {
    await Promise.allSettled([1, 2, 3].map((n) => budgetService.set(alice.id, { period: "WEEKLY", amount: n * 100 })));
    assert.equal(await prisma.budget.count({ where: { userId: alice.id } }), 1);
  });

  test("another user's budget can't be deleted", async () => {
    const bobs = await budgetService.set(bob.id, { period: "WEEKLY", amount: 100 });

    await assert.rejects(budgetService.remove(alice.id, bobs.id), { message: "BUDGET_NOT_FOUND" });
    assert.equal(await prisma.budget.count({ where: { userId: bob.id } }), 1);
  });
});

describe("budget status", () => {
  test("spending this week and this month, by scope, from the database", async () => {
    await budgets.set(alice.id, { period: "WEEKLY", amount: 1000 });
    await budgets.set(alice.id, { period: "MONTHLY", category: "DINING", amount: 500 });
    await budgets.set(bob.id, { period: "WEEKLY", category: "TRAVEL", amount: 1 }); // not Alice's
    await spend(alice, 300, "2026-12-21"); // this week, dining
    await spend(alice, 200, "2026-12-20"); // last Sunday: this month, not this week
    await spend(alice, 150, "2026-12-21", "TRAVEL"); // this week, not dining
    await spend(alice, 99, "2026-11-30"); // last month
    await spend(alice, 5000, "2026-12-21", "OTHER", { debited: false }); // income doesn't count
    await spend(bob, 9999, "2026-12-21"); // another user

    const statuses = await budgets.status(alice.id);
    assert.equal(statuses.length, 2);
    const [weekly, dining] = statuses;

    assert.deepEqual(
      { spent: weekly.spent, remaining: weekly.remaining, percent: weekly.percentUsed, over: weekly.over, start: weekly.startDate, end: weekly.endDate, daysLeft: weekly.daysLeft },
      { spent: 450, remaining: 550, percent: 45, over: false, start: "2026-12-21", end: "2026-12-27", daysLeft: 7 }
    );
    assert.deepEqual(
      { spent: dining.spent, remaining: dining.remaining, over: dining.over, start: dining.startDate, end: dining.endDate, daysLeft: dining.daysLeft },
      { spent: 500, remaining: 0, over: false, start: "2026-12-01", end: "2026-12-31", daysLeft: 11 }
    );

    await spend(alice, 0.01, "2026-12-31");
    const [, over] = await budgets.status(alice.id);
    assert.equal(over.over, true);
  });

  test("the tool returns the same, and says when there are none", async () => {
    const none = await callTool(alice, "get_budget_status", {});
    assert.deepEqual(none.body.result.budgets, []);
    assert.match(none.body.result.message, /no budgets yet/);

    await budgetService.set(alice.id, { period: "MONTHLY", amount: 100 });
    const some = await callTool(alice, "get_budget_status", { period: "monthly" });
    assert.equal(some.body.result.budgets[0].budget, "monthly budget for all spending");
    assert.equal(some.body.result.budgets[0].limit, 100);
  });
});

describe("budgets through BUD", () => {
  test("propose, then Confirm saves exactly that budget", async () => {
    const { result, action } = await proposeInChat(alice, "propose_set_budget", { period: "monthly", category: "DINING", amount: 5000 });

    assert.equal(result.saved, false);
    assert.equal(await prisma.budget.count({ where: { userId: alice.id } }), 0);
    assert.equal(action.summary, "Set a monthly Dining budget of ₹5,000.00");

    const done = await actions.confirm(alice.id, action.id);
    const [budget] = await prisma.budget.findMany({ where: { userId: alice.id } });
    assert.deepEqual([budget.period, budget.category, budget.amount], ["MONTHLY", "DINING", 5000]);
    assert.equal(done.message, "Saved: monthly Dining budget of ₹5,000.00.");
  });

  test("changing one shows the old and new amount", async () => {
    await budgetService.set(alice.id, { period: "WEEKLY", amount: 3000 });

    const { action } = await proposeInChat(alice, "propose_set_budget", { period: "weekly", amount: 2500 });
    assert.equal(action.summary, "Change the weekly budget for all spending from ₹3,000.00 to ₹2,500.00");
    await actions.confirm(alice.id, action.id);
    assert.equal((await budgetService.find(alice.id, "WEEKLY")).amount, 2500);
  });

  test("delete, only on Confirm, and not if it changed after the preview", async () => {
    await budgetService.set(alice.id, { period: "WEEKLY", amount: 3000 });
    const first = await proposeInChat(alice, "propose_delete_budget", { period: "weekly" });
    assert.equal(first.action.summary, "Delete the weekly budget for all spending of ₹3,000.00");

    await budgetService.set(alice.id, { period: "WEEKLY", amount: 3500 }); // changed on the web
    await assert.rejects(actions.confirm(alice.id, first.action.id), (e) => e.code === "ACTION_STALE");
    assert.equal((await budgetService.find(alice.id, "WEEKLY")).amount, 3500);

    const second = await proposeInChat(alice, "propose_delete_budget", { period: "weekly" });
    assert.equal((await actions.confirm(alice.id, second.action.id)).message, "Deleted the weekly budget for all spending of ₹3,500.00.");
    assert.equal(await budgetService.find(alice.id, "WEEKLY"), null);
  });

  test("invalid amounts are refused before anything is proposed", async () => {
    const { status, body } = await callTool(alice, "propose_set_budget", { period: "monthly", amount: 10.555 });
    assert.equal(status, 422);
    assert.ok("amount" in body.error.fields);
    assert.equal(await prisma.pendingAction.count({ where: { userId: alice.id } }), 0);
  });
});
