import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { ENGINES, createChatService } from "../src/services/chat.service.js";

const ROWS = [
  {
    id: "t1",
    userId: "user-1",
    source: "EMAIL",
    amount: 500,
    debited: true,
    transactionDate: new Date("2026-12-10T00:00:00.000Z"),
    category: "OTHER",
    merchant: null,
    notes: "private note",
    upiReference: "123456789012",
    upiId: "rahul.k@okaxis",
    createdAt: new Date(),
    updatedAt: new Date(),
  },
  {
    id: "t2",
    userId: "user-1",
    source: "MANUAL",
    amount: 120,
    debited: true,
    transactionDate: new Date("2026-12-11T00:00:00.000Z"),
    category: "DINING",
    merchant: "Dominos",
    notes: null,
    upiReference: null,
    upiId: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  },
];

/** Chat service wired to stubs that record what they were asked and sent. */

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

const makeService = ({ rows = ROWS, nicknames = { "rahul.k@okaxis": "Rahul" } } = {}) => {
  const seen = { transactionsFor: null, nicknamesFor: null, payload: null, options: null };

  const service = createChatService({
    // These tests cover the previous pipeline (BUD_ENGINE=legacy).
    engine: ENGINES.LEGACY,
    conversations: fakeConversations(),
    transactions: {
      getTransactions: async (userId) => {
        seen.transactionsFor = userId;
        return rows;
      },
    },
    nicknames: {
      getUserNicknamesMap: async (userId) => {
        seen.nicknamesFor = userId;
        return nicknames;
      },
    },
    parser: {
      chat: async (payload, options) => {
        seen.payload = payload;
        seen.options = options;
        return { response: "ok" };
      },
    },
  });

  return { service, seen };
};

describe("chat service", () => {
  test("loads transactions and nicknames for the authenticated user only", async () => {
    const { service, seen } = makeService();

    await service.chat("user-1", "how much", null, { requestId: "rid-1" });

    assert.equal(seen.transactionsFor, "user-1");
    assert.equal(seen.nicknamesFor, "user-1");
  });

  test("each transaction carries a display name", async () => {
    const { service, seen } = makeService();

    await service.chat("user-1", "how much");

    const names = seen.payload.transactions.map((tx) => tx.displayName);
    assert.deepEqual(names, ["Rahul", "Dominos"]);
  });

  test("only the fields the assistant needs are sent", async () => {
    const { service, seen } = makeService();

    await service.chat("user-1", "how much");

    for (const tx of seen.payload.transactions) {
      assert.deepEqual(Object.keys(tx).sort(), [
        "amount",
        "category",
        "debited",
        "displayName",
        "id",
        "merchant",
        "transactionDate",
        "upiId",
      ]);
    }
    const sent = JSON.stringify(seen.payload);
    assert.ok(!sent.includes("private note"));
    assert.ok(!sent.includes("123456789012"));
  });

  test("query, context, budgets and request id are passed through", async () => {
    const { service, seen } = makeService();

    const result = await service.chat("user-1", "how much", { page: "dashboard" }, { requestId: "rid-9" });

    assert.deepEqual(result, { response: "ok", conversationId: "conv-new", pendingAction: null });
    assert.equal(seen.payload.query, "how much");
    assert.deepEqual(seen.payload.history, []);
    assert.deepEqual(seen.payload.context, { page: "dashboard" });
    assert.deepEqual(seen.payload.budgets, []);
    assert.deepEqual(seen.options, { requestId: "rid-9" });
  });

  test("context is left out when not given", async () => {
    const { service, seen } = makeService();

    await service.chat("user-1", "how much");

    assert.ok(!("context" in seen.payload));
  });

  test("a user with no transactions or nicknames still works", async () => {
    const { service, seen } = makeService({ rows: [], nicknames: {} });

    await service.chat("user-1", "how much");

    assert.deepEqual(seen.payload.transactions, []);
  });
});
