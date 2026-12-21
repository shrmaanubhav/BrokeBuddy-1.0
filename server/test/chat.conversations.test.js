import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { ENGINES, createChatService, toLegacyHistory } from "../src/services/chat.service.js";
import { createChatHandler, parseChatRequest } from "../src/controllers/chat.controller.js";
import { ConversationNotFoundError, storableToolCalls } from "../src/services/conversation.service.js";

const HISTORY = [
  { role: "user", content: "How much on dining this month?" },
  { role: "assistant", content: "₹1,010 on dining.", toolCalls: [{ name: "get_spending_summary", args: { category: "DINING" } }] },
];

const makeService = ({ engine = ENGINES.AGENT, reply = { response: "₹990 in November." }, history = HISTORY, saveFails = false } = {}) => {
  const seen = { historyFor: null, sent: null, turns: [], logged: [] };
  const service = createChatService({
    engine,
    transactions: { getTransactions: async () => [] },
    nicknames: { getUserNicknamesMap: async () => ({}) },
    parser: {
      agentChat: async (payload) => {
        seen.sent = payload;
        return reply;
      },
      chat: async (payload) => {
        seen.sent = payload;
        return reply;
      },
    },
    conversations: {
      history: async (userId, conversationId) => {
        seen.historyFor = { userId, conversationId };
        if (conversationId === "not-mine") throw new ConversationNotFoundError();
        return history;
      },
      addTurn: async (userId, conversationId, turn) => {
        if (saveFails) throw new Error("db down");
        seen.turns.push({ userId, conversationId, ...turn });
        return conversationId ?? "conv-new";
      },
    },
    actions: { attachToConversation: async () => null },
    log: { error: (...args) => seen.logged.push(args.join(" ")) },
  });
  return { service, seen };
};

describe("conversations in the chat service", () => {
  test("a follow-up sends the earlier turns, with their tool calls, to the agent", async () => {
    const { service, seen } = makeService();

    const result = await service.chat("user-1", "and in November?", null, { requestId: "r", conversationId: "conv-1" });

    assert.deepEqual(seen.historyFor, { userId: "user-1", conversationId: "conv-1" });
    assert.deepEqual(seen.sent.history, HISTORY);
    assert.deepEqual(result, { response: "₹990 in November.", conversationId: "conv-1", pendingAction: null });
  });

  test("a first question has no history and starts a conversation", async () => {
    const { service, seen } = makeService();

    const result = await service.chat("user-1", "How much on dining?", null, { requestId: "r" });

    assert.equal(seen.historyFor, null);
    assert.deepEqual(seen.sent.history, []);
    assert.equal(result.conversationId, "conv-new");
    assert.equal(seen.turns[0].conversationId, null);
  });

  test("the question, the answer and the tools used are stored; the client gets only the answer", async () => {
    const toolCalls = [{ name: "get_spending_summary", args: { start_date: "2026-11-01" } }];
    const { service, seen } = makeService({ reply: { response: "₹990", toolCalls } });

    const result = await service.chat("user-1", "and in November?", null, { conversationId: "conv-1" });

    assert.deepEqual(seen.turns, [{ userId: "user-1", conversationId: "conv-1", query: "and in November?", response: "₹990", toolCalls }]);
    assert.deepEqual(Object.keys(result).sort(), ["conversationId", "pendingAction", "response"]);
  });

  test("another user's conversation: nothing is asked or stored", async () => {
    const { service, seen } = makeService();

    await assert.rejects(service.chat("user-1", "q", null, { conversationId: "not-mine" }), ConversationNotFoundError);
    assert.equal(seen.sent, null);
    assert.deepEqual(seen.turns, []);
  });

  test("if saving fails, the answer is still returned", async () => {
    const { service, seen } = makeService({ saveFails: true });

    const result = await service.chat("user-1", "q", null, { requestId: "rid-5", conversationId: "conv-1" });

    assert.deepEqual(result, { response: "₹990 in November.", conversationId: "conv-1", pendingAction: null });
    assert.match(seen.logged[0], /rid-5/);
  });

  test("the current pipeline gets the history as question/answer pairs", async () => {
    const { service, seen } = makeService({ engine: ENGINES.LEGACY });

    await service.chat("user-1", "and in November?", null, { conversationId: "conv-1" });

    assert.deepEqual(seen.sent.history, [{ query: "How much on dining this month?", response: "₹1,010 on dining." }]);
  });

  test("toLegacyHistory skips unpaired messages", () => {
    assert.deepEqual(
      toLegacyHistory([
        { role: "assistant", content: "orphan" },
        { role: "user", content: "q1" },
        { role: "assistant", content: "a1" },
        { role: "user", content: "q2" },
      ]),
      [{ query: "q1", response: "a1" }]
    );
  });
});

describe("storableToolCalls", () => {
  test("keeps names and arguments only, and bounds the size", () => {
    assert.deepEqual(storableToolCalls([{ name: "find_payees", args: { name: "Rahul" }, result: { secret: 1 } }]), [
      { name: "find_payees", args: { name: "Rahul" } },
    ]);
    assert.equal(storableToolCalls([]), null);
    assert.equal(storableToolCalls("nope"), null);
    assert.equal(storableToolCalls(Array.from({ length: 30 }, () => ({ name: "x", args: {} }))).length, 10);

    const huge = storableToolCalls([{ name: "search_transactions", args: { text: "x".repeat(5000) } }]);
    assert.deepEqual(huge, [{ name: "search_transactions", args: {} }]);
  });
});

describe("conversationId in requests", () => {
  test("accepted when it looks like an id, refused otherwise", () => {
    assert.equal(parseChatRequest({ query: "hi", conversationId: "cmxueoknn00034wasi887pus1" }).conversationId, "cmxueoknn00034wasi887pus1");
    assert.equal(parseChatRequest({ query: "hi", conversationId: null }).conversationId, null);

    for (const conversationId of ["", "x", "../../etc", { $ne: "" }, 42, "A".repeat(25), "a".repeat(41)]) {
      assert.equal(parseChatRequest({ query: "hi", conversationId }).error, "Invalid conversation", JSON.stringify(conversationId));
    }
  });

  test("an unknown or another user's conversation is a 404", async () => {
    const handler = createChatHandler({
      chat: async () => {
        throw new ConversationNotFoundError();
      },
    });
    const res = {
      statusCode: 200,
      body: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        this.body = body;
        return this;
      },
    };

    await handler({ body: { query: "hi", conversationId: "cmxueoknn00034wasi887pus1" }, user: { id: "user-1" } }, res);

    assert.equal(res.statusCode, 404);
    assert.equal(res.body.code, "CONVERSATION_NOT_FOUND");
  });
});
