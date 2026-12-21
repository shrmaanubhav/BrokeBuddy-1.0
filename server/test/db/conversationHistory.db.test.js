// Listing, reloading and deleting BUD conversations, against a real PostgreSQL.
import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";

import prisma from "../../src/lib/prisma.js";
import { ConversationNotFoundError, conversationService as conversations } from "../../src/services/conversation.service.js";
import { createPendingActionService, pendingActionService as actions } from "../../src/services/pendingAction.service.js";
import { createConversationHandlers } from "../../src/controllers/chat.controller.js";

let alice;
let bob;

before(async () => {
  alice = await prisma.user.create({ data: { name: "Alice H", email: "alice-h@example.test", googleId: "g-alice-h" } });
  bob = await prisma.user.create({ data: { name: "Bob H", email: "bob-h@example.test", googleId: "g-bob-h" } });
});

beforeEach(async () => {
  await prisma.conversation.deleteMany({ where: { userId: { in: [alice.id, bob.id] } } });
  await prisma.pendingAction.deleteMany({ where: { userId: { in: [alice.id, bob.id] } } });
});

after(async () => {
  await prisma.user.deleteMany({ where: { id: { in: [alice.id, bob.id] } } });
  await prisma.$disconnect();
});

const respond = () => ({
  statusCode: 200,
  body: null,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});
const handlers = createConversationHandlers();
const call = async (name, user, id) => {
  const res = respond();
  await handlers[name]({ user: { id: user.id }, params: { id } }, res);
  return res;
};

describe("conversation history", () => {
  test("the list has only the user's conversations, most recent first", async () => {
    const older = await conversations.addTurn(alice.id, null, { query: "How much on Swiggy?", response: "₹990." });
    const newer = await conversations.addTurn(alice.id, null, { query: "Top payees in November", response: "Swiggy, Uber." });
    await conversations.addTurn(bob.id, null, { query: "Bob's secret", response: "…" });
    await conversations.addTurn(alice.id, older, { query: "and in October?", response: "₹400." }); // bumps it to the top

    const res = await call("list", alice);

    assert.deepEqual(res.body.conversations.map((c) => [c.id, c.title]), [
      [older, "How much on Swiggy?"],
      [newer, "Top payees in November"],
    ]);
  });

  test("a conversation reloads in full, with app notes and a waiting Confirm card", async () => {
    const id = await conversations.addTurn(alice.id, null, { query: "Add ₹250 at Dominos", response: "Please confirm." });
    await conversations.addMessage(alice.id, id, "Cancelled. Nothing was changed.");
    await conversations.addTurn(alice.id, id, { query: "Add ₹300 instead", response: "Please confirm." });
    const action = await actions.propose(alice.id, "rid-1", {
      kind: "CREATE_TRANSACTION",
      payload: { amount: 300, debited: true, transactionDate: "2026-12-21" },
      summary: "Add ₹300.00 spent at Dominos on 21 Dec 2026 (Other)",
    });
    await actions.attachToConversation(alice.id, "rid-1", id);

    const res = await call("get", alice, id);
    const { conversation } = res.body;

    assert.equal(res.statusCode, 200);
    assert.deepEqual(conversation.messages.map((m) => [m.role, m.content, m.fromApp]), [
      ["user", "Add ₹250 at Dominos", false],
      ["assistant", "Please confirm.", false],
      ["assistant", "Cancelled. Nothing was changed.", true],
      ["user", "Add ₹300 instead", false],
      ["assistant", "Please confirm.", false],
    ]);
    assert.equal(conversation.pendingAction.id, action.id);
    assert.equal(conversation.pendingAction.summary, "Add ₹300.00 spent at Dominos on 21 Dec 2026 (Other)");
  });

  test("no card once the change is confirmed, cancelled or expired", async () => {
    const id = await conversations.addTurn(alice.id, null, { query: "q", response: "a" });
    await actions.propose(alice.id, "rid-2", { kind: "CREATE_TRANSACTION", payload: {}, summary: "s" });
    const action = await actions.attachToConversation(alice.id, "rid-2", id);

    const later = createPendingActionService({ now: () => new Date(Date.now() + 11 * 60 * 1000) });
    assert.equal(await later.pendingFor(alice.id, id), null); // expired
    await actions.cancel(alice.id, action.id);
    assert.equal((await call("get", alice, id)).body.conversation.pendingAction, null);
  });

  test("another user's conversation can't be read or deleted", async () => {
    const id = await conversations.addTurn(alice.id, null, { query: "private", response: "…" });

    assert.equal((await call("get", bob, id)).statusCode, 404);
    assert.equal((await call("remove", bob, id)).statusCode, 404);
    assert.equal((await call("get", alice, id)).statusCode, 200);
  });

  test("deleting removes the conversation, its messages and pending changes", async () => {
    const id = await conversations.addTurn(alice.id, null, { query: "q", response: "a" });
    await actions.propose(alice.id, "rid-3", { kind: "CREATE_TRANSACTION", payload: {}, summary: "s" });
    await actions.attachToConversation(alice.id, "rid-3", id);

    assert.equal((await call("remove", alice, id)).statusCode, 200);

    assert.equal(await prisma.message.count({ where: { conversationId: id } }), 0);
    assert.equal(await prisma.pendingAction.count({ where: { conversationId: id } }), 0);
    await assert.rejects(conversations.transcript(alice.id, id), ConversationNotFoundError);
    assert.equal((await call("remove", alice, id)).statusCode, 404);
  });

  test("malformed ids never reach the database", async () => {
    assert.equal((await call("get", alice, "../x")).statusCode, 404);
  });
});
