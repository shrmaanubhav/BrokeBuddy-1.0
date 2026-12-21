// Proposed changes and their confirmation, against a real PostgreSQL.
import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";

import prisma from "../../src/lib/prisma.js";
import { createInternalApp } from "../../src/internal/app.js";
import { SCOPES, mintToolContext } from "../../src/internal/toolContext.js";
import { conversationService as conversations } from "../../src/services/conversation.service.js";
import * as transactionService from "../../src/services/transaction.service.js";
import {
  ACTION_TTL_MS,
  ActionError,
  createPendingActionService,
  pendingActionService as actions,
} from "../../src/services/pendingAction.service.js";

let alice;
let bob;
let server;
let base;

before(async () => {
  alice = await prisma.user.create({ data: { name: "Alice A", email: "alice-a@example.test", googleId: "g-alice-a" } });
  bob = await prisma.user.create({ data: { name: "Bob A", email: "bob-a@example.test", googleId: "g-bob-a" } });
  await new Promise((resolve) => {
    server = createInternalApp({ log: {} }).listen(0, "127.0.0.1", resolve);
  });
  base = `http://127.0.0.1:${server.address().port}/internal/tools`;
});

beforeEach(async () => {
  await prisma.transaction.deleteMany({ where: { userId: { in: [alice.id, bob.id] } } });
  await prisma.pendingAction.deleteMany({ where: { userId: { in: [alice.id, bob.id] } } });
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await prisma.user.deleteMany({ where: { id: { in: [alice.id, bob.id] } } });
  await prisma.$disconnect();
});

/** Propose through the real tool API, as the agent would. */
const proposeViaTool = async (user, requestId, args, tool = "propose_create_transaction") => {
  const res = await fetch(`${base}/${tool}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "X-Internal-Token": process.env.INTERNAL_API_TOKEN,
      "X-Tool-Context": mintToolContext({ userId: user.id, requestId, scopes: [SCOPES.READ, SCOPES.PROPOSE] }),
    },
    body: JSON.stringify({ args }),
  });
  return { status: res.status, body: await res.json() };
};

/** A chat turn that proposed something: conversation saved, action linked. */
const proposedInChat = async (user, args, requestId = `rid-${Math.random()}`, toolName = undefined) => {
  const tool = await proposeViaTool(user, requestId, args, toolName);
  assert.equal(tool.status, 200, JSON.stringify(tool.body));
  const conversationId = await conversations.addTurn(user.id, null, { query: "add it", response: "Please confirm." });
  const action = await actions.attachToConversation(user.id, requestId, conversationId);
  return { action, conversationId, tool: tool.body.result };
};

const ADD_DOMINOS = { amount: 250, date: "2026-12-21", payee: "Dominos", category: "DINING", notes: "lunch" };
const countTx = (user) => prisma.transaction.count({ where: { userId: user.id } });

describe("propose, then confirm", () => {
  test("proposing saves no transaction", async () => {
    const { action, tool } = await proposedInChat(alice, ADD_DOMINOS);

    assert.equal(await countTx(alice), 0);
    assert.equal(action.status, "PENDING");
    assert.equal(tool.saved, false);
    assert.equal(action.summary, 'Add ₹250.00 spent at Dominos on 21 Dec 2026 (Dining, "lunch")');
  });

  test("confirming creates exactly the previewed transaction and records it in the chat", async () => {
    const { action, conversationId } = await proposedInChat(alice, ADD_DOMINOS);

    const result = await actions.confirm(alice.id, action.id);

    const [tx] = await prisma.transaction.findMany({ where: { userId: alice.id } });
    assert.deepEqual(
      { amount: tx.amount, debited: tx.debited, date: tx.transactionDate.toISOString(), merchant: tx.merchant, category: tx.category, notes: tx.notes, source: tx.source },
      { amount: 250, debited: true, date: "2026-12-21T00:00:00.000Z", merchant: "Dominos", category: "DINING", notes: "lunch", source: "MANUAL" }
    );
    assert.equal(result.status, "done");
    assert.equal(result.transactionId, tx.id);
    assert.equal(result.message, 'Added ₹250.00 spent at Dominos on 21 Dec 2026 (Dining, "lunch").');

    const history = await conversations.history(alice.id, conversationId);
    assert.equal(history.at(-1).content, result.message);
    assert.equal(history.at(-1).fromApp, true); // BUD may rely on it
    assert.equal(history.at(-2).fromApp, undefined); // the model's own reply is not
  });

  test("an action can only be confirmed once, even by two clicks at the same moment", async () => {
    const { action } = await proposedInChat(alice, ADD_DOMINOS);

    const results = await Promise.allSettled([actions.confirm(alice.id, action.id), actions.confirm(alice.id, action.id), actions.confirm(alice.id, action.id)]);

    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal(await countTx(alice), 1);
    await assert.rejects(actions.confirm(alice.id, action.id), (e) => e.code === "ACTION_ALREADY_CONFIRMED");
  });

  test("another user can't confirm or cancel it", async () => {
    const { action } = await proposedInChat(alice, ADD_DOMINOS);

    await assert.rejects(actions.confirm(bob.id, action.id), (e) => e instanceof ActionError && e.code === "ACTION_NOT_FOUND");
    await assert.rejects(actions.cancel(bob.id, action.id), (e) => e.code === "ACTION_NOT_FOUND");
    assert.equal(await countTx(alice), 0);
    assert.equal(await countTx(bob), 0);
    assert.equal((await prisma.pendingAction.findUnique({ where: { id: action.id } })).status, "PENDING");
  });

  test("an expired action can't be confirmed", async () => {
    const { action } = await proposedInChat(alice, ADD_DOMINOS);
    const later = createPendingActionService({ now: () => new Date(Date.now() + ACTION_TTL_MS + 1000) });

    await assert.rejects(later.confirm(alice.id, action.id), (e) => e.code === "ACTION_EXPIRED");
    assert.equal(await countTx(alice), 0);
    assert.equal((await prisma.pendingAction.findUnique({ where: { id: action.id } })).status, "EXPIRED");
  });

  test("cancelling: nothing is saved, the chat says so, and it can't be confirmed afterwards", async () => {
    const { action, conversationId } = await proposedInChat(alice, ADD_DOMINOS);

    assert.equal((await actions.cancel(alice.id, action.id)).message, "Cancelled. Nothing was changed.");
    await assert.rejects(actions.confirm(alice.id, action.id), (e) => e.code === "ACTION_CANCELLED");
    assert.equal(await countTx(alice), 0);
    assert.equal((await conversations.history(alice.id, conversationId)).at(-1).content, "Cancelled. Nothing was changed.");
  });

  test("a newer proposal in the same chat replaces the older one", async () => {
    const first = await proposedInChat(alice, ADD_DOMINOS, "rid-first");
    await proposeViaTool(alice, "rid-second", { ...ADD_DOMINOS, amount: 300 });
    await conversations.addTurn(alice.id, first.conversationId, { query: "make it 300", response: "Please confirm." });
    const second = await actions.attachToConversation(alice.id, "rid-second", first.conversationId);

    await assert.rejects(actions.confirm(alice.id, first.action.id), (e) => e.code === "ACTION_CANCELLED");
    await actions.confirm(alice.id, second.id);
    const [tx] = await prisma.transaction.findMany({ where: { userId: alice.id } });
    assert.equal(tx.amount, 300);
  });

  test("a request's proposal can't be attached to another user's conversation", async () => {
    const bobsConversation = await conversations.addTurn(bob.id, null, { query: "hi", response: "hello" });
    await proposeViaTool(alice, "rid-x", ADD_DOMINOS);

    // Bob's request id doesn't match Alice's proposal, and Alice's lookup is scoped to Alice.
    assert.equal(await actions.attachToConversation(bob.id, "rid-x", bobsConversation), null);
  });

  test("if carrying it out fails, nothing is saved and the action is marked failed", async () => {
    const { action, conversationId } = await proposedInChat(alice, ADD_DOMINOS);
    const broken = createPendingActionService({
      transactions: {
        createTransaction: async () => {
          throw new Error("db down");
        },
      },
    });

    await assert.rejects(broken.confirm(alice.id, action.id), (e) => e.code === "ACTION_FAILED");
    assert.equal(await countTx(alice), 0);
    assert.equal((await prisma.pendingAction.findUnique({ where: { id: action.id } })).status, "FAILED");
    assert.match((await conversations.history(alice.id, conversationId)).at(-1).content, /couldn't be made, so nothing was changed/);
  });

  test("invalid proposals are refused by the tool with the web app's messages", async () => {
    const { status, body } = await proposeViaTool(alice, "rid-bad", { amount: 10.555, date: "2026-12-21" });

    assert.equal(status, 422);
    assert.ok("amount" in body.error.fields);
    assert.equal(await prisma.pendingAction.count({ where: { userId: alice.id } }), 0);
  });
});

/* ---------- Task 3.2: change, delete, categorise ---------- */

const addTx = (user, data) =>
  prisma.transaction.create({
    data: {
      userId: user.id,
      amount: 100,
      debited: true,
      transactionDate: new Date("2026-12-10T00:00:00Z"),
      category: "OTHER",
      source: "MANUAL",
      ...data,
    },
  });

/** Propose with `tool`; returns the linked action and the tool's result. */
const proposeWith = async (user, toolName, args) => {
  const requestId = `rid-${Math.random()}`;
  const res = await proposeViaTool(user, requestId, args, toolName);
  const conversationId = await conversations.addTurn(user.id, null, { query: "q", response: "Please confirm." });
  const action = await actions.attachToConversation(user.id, requestId, conversationId);
  return { status: res.status, body: res.body, result: res.body.result, action, conversationId };
};

const reload = (tx) => prisma.transaction.findUnique({ where: { id: tx.id } });

describe("changing one transaction", () => {
  test("a manual transaction: preview, then exactly that change on Confirm", async () => {
    const tx = await addTx(alice, { merchant: "Dominos", amount: 250 });

    const { result, action } = await proposeWith(alice, "propose_update_transaction", { transaction_id: tx.id, amount: 300, category: "DINING" });

    assert.equal(result.proposed, true);
    assert.equal(action.summary, "Change ₹250.00 spent at Dominos on 10 Dec 2026 (Other): amount ₹300, category Other → Dining");
    assert.equal((await reload(tx)).amount, 250); // nothing yet

    const done = await actions.confirm(alice.id, action.id);
    const after = await reload(tx);
    assert.deepEqual([after.amount, after.category, after.merchant], [300, "DINING", "Dominos"]);
    assert.equal(done.message, "Updated: ₹300.00 spent at Dominos on 10 Dec 2026 (Dining).");
  });

  test("an email-imported transaction: category and notes yes, amount no", async () => {
    const tx = await addTx(alice, { merchant: "Swiggy", source: "EMAIL", upiId: "swiggy@upi" });

    const refused = await proposeWith(alice, "propose_update_transaction", { transaction_id: tx.id, amount: 1 });
    assert.equal(refused.result.proposed, false);
    assert.match(refused.result.reason, /Only its category and notes/);
    assert.equal(refused.action, null);

    const { action } = await proposeWith(alice, "propose_update_transaction", { transaction_id: tx.id, category: "DINING", notes: "team lunch" });
    await actions.confirm(alice.id, action.id);
    const after = await reload(tx);
    assert.deepEqual([after.category, after.notes, after.amount], ["DINING", "team lunch", 100]);
  });

  test("the web app's PATCH rule is the same: email rows take category and notes only", async () => {
    const tx = await addTx(alice, { source: "EMAIL" });

    await transactionService.updateTransaction(alice.id, tx.id, { category: "TRAVEL" });
    assert.equal((await reload(tx)).category, "TRAVEL");
    await assert.rejects(transactionService.updateTransaction(alice.id, tx.id, { amount: 5 }), { message: "EMAIL_TRANSACTION_READ_ONLY" });
  });

  test("if the transaction changed after the preview, Confirm changes nothing", async () => {
    const tx = await addTx(alice, { merchant: "Dominos" });
    const { action, conversationId } = await proposeWith(alice, "propose_update_transaction", { transaction_id: tx.id, category: "DINING" });

    await transactionService.updateTransaction(alice.id, tx.id, { notes: "edited on the web" });

    await assert.rejects(actions.confirm(alice.id, action.id), (e) => e.code === "ACTION_STALE");
    assert.equal((await reload(tx)).category, "OTHER");
    assert.equal((await prisma.pendingAction.findUnique({ where: { id: action.id } })).status, "FAILED");
    assert.match((await conversations.history(alice.id, conversationId)).at(-1).content, /changed \(or was deleted\) after BUD's preview/);
  });

  test("another user's transaction can't be targeted", async () => {
    const bobs = await addTx(bob, { merchant: "Secret" });

    for (const [tool, args] of [
      ["propose_update_transaction", { transaction_id: bobs.id, category: "DINING" }],
      ["propose_delete_transaction", { transaction_id: bobs.id }],
    ]) {
      const { status, body } = await proposeViaTool(alice, "rid-bob", args, tool);
      assert.equal(status, 422, tool);
      assert.ok("transaction_id" in body.error.fields);
    }
    assert.equal(await prisma.pendingAction.count({ where: { userId: alice.id } }), 0);
    assert.equal((await reload(bobs)).category, "OTHER");
  });
});

describe("deleting one transaction", () => {
  test("a manual transaction is deleted only on Confirm", async () => {
    const tx = await addTx(alice, { merchant: "Uber", amount: 180, category: "TRAVEL" });

    const { action } = await proposeWith(alice, "propose_delete_transaction", { transaction_id: tx.id });
    assert.equal(action.summary, "Delete ₹180.00 spent at Uber on 10 Dec 2026 (Travel)");
    assert.ok(await reload(tx));

    const done = await actions.confirm(alice.id, action.id);
    assert.equal(await reload(tx), null);
    assert.equal(done.message, "Deleted ₹180.00 spent at Uber on 10 Dec 2026 (Travel).");
  });

  test("an email-imported transaction can't be deleted", async () => {
    const tx = await addTx(alice, { source: "EMAIL" });

    const { result, action } = await proposeWith(alice, "propose_delete_transaction", { transaction_id: tx.id });

    assert.equal(result.proposed, false);
    assert.equal(action, null);
    assert.ok(await reload(tx));
  });

  test("a transaction edited after the preview isn't deleted", async () => {
    const tx = await addTx(alice, { merchant: "Uber" });
    const { action } = await proposeWith(alice, "propose_delete_transaction", { transaction_id: tx.id });

    await transactionService.updateTransaction(alice.id, tx.id, { amount: 999 });

    await assert.rejects(actions.confirm(alice.id, action.id), (e) => e.code === "ACTION_STALE");
    assert.equal((await reload(tx)).amount, 999);
  });

  test("a transaction already deleted on the web: Confirm says so", async () => {
    const tx = await addTx(alice, { merchant: "Uber" });
    const { action } = await proposeWith(alice, "propose_delete_transaction", { transaction_id: tx.id });

    await transactionService.deleteTransaction(alice.id, tx.id);

    await assert.rejects(actions.confirm(alice.id, action.id), (e) => e.code === "ACTION_STALE");
  });
});

describe("categorising many transactions", () => {
  test("only that payee's transactions (email-imported too) change, all at once", async () => {
    const a = await addTx(alice, { merchant: "Swiggy", amount: 200, source: "EMAIL", upiId: "swiggy@upi" });
    const b = await addTx(alice, { merchant: "Swiggy", amount: 150, transactionDate: new Date("2026-11-02T00:00:00Z") });
    const already = await addTx(alice, { merchant: "Swiggy", amount: 99, category: "DINING" });
    const other = await addTx(alice, { merchant: "Zomato", amount: 300 });
    const bobs = await addTx(bob, { merchant: "Swiggy", amount: 50 });

    const { result, action } = await proposeWith(alice, "propose_categorise_transactions", { payee: "Swiggy", category: "DINING" });

    assert.equal(result.transactions, 2);
    assert.equal(action.summary, "Set the category to Dining for 2 transactions with Swiggy (₹350.00 in all)");

    const done = await actions.confirm(alice.id, action.id);
    assert.equal(done.message, "Updated the category of 2 transactions.");
    assert.deepEqual(
      await Promise.all([a, b, already, other, bobs].map(async (tx) => (await reload(tx)).category)),
      ["DINING", "DINING", "DINING", "OTHER", "OTHER"]
    );
  });

  test("a period and the current category narrow it down", async () => {
    const nov = await addTx(alice, { merchant: "Swiggy", transactionDate: new Date("2026-11-15T00:00:00Z") });
    const dec = await addTx(alice, { merchant: "Swiggy", transactionDate: new Date("2026-12-15T00:00:00Z") });
    const shopping = await addTx(alice, { merchant: "Swiggy", category: "SHOPPING", transactionDate: new Date("2026-12-16T00:00:00Z") });

    const { action } = await proposeWith(alice, "propose_categorise_transactions", {
      payee: "Swiggy",
      from_category: "OTHER",
      category: "DINING",
      start_date: "2026-12-01",
      end_date: "2026-12-31",
    });
    await actions.confirm(alice.id, action.id);

    assert.deepEqual(
      await Promise.all([nov, dec, shopping].map(async (tx) => (await reload(tx)).category)),
      ["OTHER", "DINING", "SHOPPING"]
    );
  });

  test("if one of them changed after the preview, none change", async () => {
    const a = await addTx(alice, { merchant: "Swiggy" });
    const b = await addTx(alice, { merchant: "Swiggy" });
    const { action } = await proposeWith(alice, "propose_categorise_transactions", { payee: "Swiggy", category: "DINING" });

    await transactionService.updateTransaction(alice.id, b.id, { notes: "edited" });

    await assert.rejects(actions.confirm(alice.id, action.id), (e) => e.code === "ACTION_STALE");
    assert.equal((await reload(a)).category, "OTHER");
    assert.equal((await reload(b)).category, "OTHER");
  });

  test("updateTransactions only touches the user's own rows", async () => {
    const bobs = await addTx(bob, { merchant: "Swiggy" });
    const target = { id: bobs.id, updatedAt: bobs.updatedAt.toISOString() };

    await assert.rejects(transactionService.updateTransactions(alice.id, [target], { category: "DINING" }));
    assert.equal((await reload(bobs)).category, "OTHER");
  });

  test("it needs a payee or a current category, and an exact payee name", async () => {
    await addTx(alice, { merchant: "Swiggy" });

    const unfiltered = await proposeViaTool(alice, "rid-all", { category: "DINING" }, "propose_categorise_transactions");
    assert.equal(unfiltered.status, 422);

    const typo = await proposeWith(alice, "propose_categorise_transactions", { payee: "Swigy", category: "DINING" });
    assert.equal(typo.result.payee_found, false);
    assert.equal(typo.action, null);
  });
});
