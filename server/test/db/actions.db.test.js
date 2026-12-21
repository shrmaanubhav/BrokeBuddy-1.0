// Proposed changes and their confirmation, against a real PostgreSQL.
import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";

import prisma from "../../src/lib/prisma.js";
import { createInternalApp } from "../../src/internal/app.js";
import { SCOPES, mintToolContext } from "../../src/internal/toolContext.js";
import { conversationService as conversations } from "../../src/services/conversation.service.js";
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
const proposeViaTool = async (user, requestId, args) => {
  const res = await fetch(`${base}/propose_create_transaction`, {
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
const proposedInChat = async (user, args, requestId = `rid-${Math.random()}`) => {
  const tool = await proposeViaTool(user, requestId, args);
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
