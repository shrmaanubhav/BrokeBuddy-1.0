// Conversations against a real PostgreSQL (npm run test:db).
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";

import prisma from "../../src/lib/prisma.js";
import {
  ConversationNotFoundError,
  HISTORY_MESSAGES,
  HISTORY_MESSAGE_CHARS,
  conversationService as conversations,
} from "../../src/services/conversation.service.js";

let alice;
let bob;

before(async () => {
  alice = await prisma.user.create({ data: { name: "Alice C", email: "alice-c@example.test", googleId: "g-alice-c" } });
  bob = await prisma.user.create({ data: { name: "Bob C", email: "bob-c@example.test", googleId: "g-bob-c" } });
});

after(async () => {
  await prisma.user.deleteMany({ where: { id: { in: [alice.id, bob.id] } } });
  await prisma.$disconnect();
});

describe("conversations", () => {
  test("a first turn creates the conversation with both messages, titled by the question", async () => {
    const id = await conversations.addTurn(alice.id, null, {
      query: "How much did I spend on dining this month?",
      response: "₹1,010.",
      toolCalls: [{ name: "get_spending_summary", args: { category: "DINING" } }],
    });

    const conversation = await prisma.conversation.findUnique({ where: { id }, include: { messages: { orderBy: { createdAt: "asc" } } } });
    assert.equal(conversation.userId, alice.id);
    assert.equal(conversation.title, "How much did I spend on dining this month?");
    assert.deepEqual(conversation.messages.map((m) => [m.role, m.content]), [
      ["USER", "How much did I spend on dining this month?"],
      ["ASSISTANT", "₹1,010."],
    ]);
    assert.deepEqual(conversation.messages[1].toolCalls, [{ name: "get_spending_summary", args: { category: "DINING" } }]);

    assert.deepEqual(await conversations.history(alice.id, id), [
      { role: "user", content: "How much did I spend on dining this month?" },
      { role: "assistant", content: "₹1,010.", toolCalls: [{ name: "get_spending_summary", args: { category: "DINING" } }] },
    ]);
  });

  test("history is the last few messages, oldest first, trimmed", async () => {
    let id = null;
    for (let i = 1; i <= 5; i += 1) {
      id = await conversations.addTurn(alice.id, id, { query: `q${i}`, response: i === 5 ? "x".repeat(5000) : `a${i}` });
    }

    const history = await conversations.history(alice.id, id);

    assert.equal(history.length, HISTORY_MESSAGES);
    assert.deepEqual(history.slice(0, 4).map((m) => m.content), ["q3", "a3", "q4", "a4"]);
    assert.equal(history[5].content.length, HISTORY_MESSAGE_CHARS + 1);
  });

  test("another user can't read or add to the conversation", async () => {
    const id = await conversations.addTurn(alice.id, null, { query: "private question", response: "private answer" });

    await assert.rejects(conversations.history(bob.id, id), ConversationNotFoundError);
    await assert.rejects(conversations.addTurn(bob.id, id, { query: "sneaky", response: "x" }), ConversationNotFoundError);

    const messages = await prisma.message.findMany({ where: { conversationId: id } });
    assert.equal(messages.length, 2);
    assert.ok(!messages.some((m) => m.content === "sneaky"));
  });

  test("an unknown id is not found", async () => {
    await assert.rejects(conversations.history(alice.id, "cmxdoesnotexist000000000"), ConversationNotFoundError);
  });

  test("deleting a user deletes their conversations and messages", async () => {
    const carol = await prisma.user.create({ data: { name: "Carol", email: "carol@example.test", googleId: "g-carol" } });
    const id = await conversations.addTurn(carol.id, null, { query: "q", response: "a" });

    await prisma.user.delete({ where: { id: carol.id } });

    assert.equal(await prisma.conversation.count({ where: { id } }), 0);
    assert.equal(await prisma.message.count({ where: { conversationId: id } }), 0);
  });
});
