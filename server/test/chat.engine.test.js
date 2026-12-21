import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { ENGINES, chatEngine, createChatService } from "../src/services/chat.service.js";
import { verifyToolContext } from "../src/internal/toolContext.js";


/** In-memory conversations: records turns, returns fixed ids. */
const fakeConversations = () => ({
  turns: [],
  async history() {
    return [];
  },
  async addTurn(userId, conversationId, turn) {
    this.turns.push({ userId, conversationId, ...turn });
    return conversationId ?? "conv-new";
  },
});

const makeService = (engine) => {
  const seen = { legacy: null, agent: null, dataLoaded: false };
  const service = createChatService({
    engine,
    conversations: fakeConversations(),
    transactions: {
      getTransactions: async () => {
        seen.dataLoaded = true;
        return [];
      },
    },
    nicknames: { getUserNicknamesMap: async () => ({}) },
    parser: {
      chat: async (payload, options) => {
        seen.legacy = { payload, options };
        return { response: "legacy" };
      },
      agentChat: async (payload, options) => {
        seen.agent = { payload, options };
        return { response: "agent" };
      },
    },
  });
  return { service, seen };
};

describe("BUD_ENGINE", () => {
  test("only an explicit 'agent' turns the agent on", () => {
    assert.equal(chatEngine(undefined), ENGINES.LEGACY);
    assert.equal(chatEngine(""), ENGINES.LEGACY);
    assert.equal(chatEngine("legacy"), ENGINES.LEGACY);
    assert.equal(chatEngine("agnet"), ENGINES.LEGACY);
    assert.equal(chatEngine("agent"), ENGINES.AGENT);
    assert.equal(chatEngine(" Agent "), ENGINES.AGENT);
  });

  test("the default service uses the current pipeline", () => {
    assert.equal(createChatService().engine, ENGINES.LEGACY);
  });

  test("legacy: transactions go to /chat, as before", async () => {
    const { service, seen } = makeService(ENGINES.LEGACY);

    const reply = await service.chat("user-1", "how much?", null, { requestId: "rid-1" });

    assert.deepEqual(reply, { response: "legacy", conversationId: "conv-new" });
    assert.equal(seen.agent, null);
    assert.ok(Array.isArray(seen.legacy.payload.transactions));
  });

  test("agent: no transactions are loaded or sent, only a tool context for this user", async () => {
    const { service, seen } = makeService(ENGINES.AGENT);

    const reply = await service.chat("user-1", "how much?", { page: "dashboard" }, { requestId: "rid-2" });

    assert.deepEqual(reply, { response: "agent", conversationId: "conv-new" });
    assert.equal(seen.legacy, null);
    assert.equal(seen.dataLoaded, false);

    const { payload, options } = seen.agent;
    assert.deepEqual(Object.keys(payload).sort(), ["context", "history", "query", "toolContext"]);
    assert.deepEqual(payload.history, []);
    assert.equal(payload.query, "how much?");
    assert.deepEqual(payload.context, { page: "dashboard" });
    assert.deepEqual(options, { requestId: "rid-2" });
    assert.deepEqual(verifyToolContext(payload.toolContext), { userId: "user-1", requestId: "rid-2", scopes: ["read"] });
  });

  test("agent: each request gets its own context, for its own user", async () => {
    const { service, seen } = makeService(ENGINES.AGENT);

    await service.chat("user-1", "q", null, { requestId: "a" });
    const first = seen.agent.payload;
    await service.chat("user-2", "q", null, { requestId: "b" });

    assert.ok(!("context" in first));
    assert.equal(verifyToolContext(first.toolContext).userId, "user-1");
    assert.equal(verifyToolContext(seen.agent.payload.toolContext).userId, "user-2");
  });
});
