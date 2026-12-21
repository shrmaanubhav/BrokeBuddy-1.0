import test from "node:test";
import assert from "node:assert/strict";

globalThis.window = { __BROKEBUDDY_DEV_MODE__: true };

test("dev mode returns mock user and transactions through the shared api client", async () => {
  const api = (await import("../lib/api.js")).default;

  const user = await api.get("/api/profile/me");
  assert.equal(user.data.name, "Test User");

  const transactions = await api.get("/api/transactions");
  assert.ok(Array.isArray(transactions.data));
  assert.ok(transactions.data.length > 0);
});

test("dev mode POSTs work (the body is still an object when mocks run)", async () => {
  const api = (await import("../lib/api.js")).default;

  const created = await api.post("/api/transactions", {
    merchant: "Cafe",
    amount: 50,
    debited: true,
    transactionDate: "2026-12-18",
  });
  assert.equal(created.status, 201);
  assert.equal(created.data.merchant, "Cafe");
});

test("dev mode remembers saved nicknames, and clearing one removes it", async () => {
  const api = (await import("../lib/api.js")).default;

  await api.post("/api/nicknames", { upiId: "swiggy@upi", nickname: "Swiggy Food" });
  assert.deepEqual((await api.get("/api/nicknames")).data, { "swiggy@upi": "Swiggy Food" });

  await api.post("/api/nicknames", { upiId: "swiggy@upi", nickname: "" });
  assert.deepEqual((await api.get("/api/nicknames")).data, {});
});

test("mock transactions are moved so the newest is recent, keeping the gaps", async () => {
  const { shiftToRecent } = await import("../lib/api.js");
  const now = new Date("2026-12-19T12:00:00.000Z");
  const shifted = shiftToRecent(
    [
      { id: "a", transactionDate: "2026-09-09T21:30:00.000Z" },
      { id: "b", transactionDate: "2026-09-01T09:00:00.000Z" },
    ],
    now
  );

  const [a, b] = shifted.map((tx) => new Date(tx.transactionDate));
  assert.ok(a <= now && now - a < 24 * 60 * 60 * 1000, "newest lands within the last day");
  assert.equal(a - b, new Date("2026-09-09T21:30:00.000Z") - new Date("2026-09-01T09:00:00.000Z"));
  assert.equal(a.getUTCHours(), 21, "time of day is kept");
});

test("dev mode chat goes to the dev route with the mock data, not a canned reply", async () => {
  const api = (await import("../lib/api.js")).default;
  await api.post("/api/nicknames", { upiId: "swiggy@upi", nickname: "Swiggy Food" });

  let sent = null;
  const previous = api.defaults.adapter;
  api.defaults.adapter = async (config) => {
    sent = config;
    return { data: { response: "from BUD" }, status: 200, statusText: "OK", headers: {}, config };
  };

  try {
    const { data } = await api.post("/api/chat", { query: "how much on Swiggy?", context: { page: "dashboard" } });
    const body = JSON.parse(sent.data);

    assert.equal(data.response, "from BUD");
    assert.equal(sent.url, "/api/dev/chat");
    assert.equal(body.query, "how much on Swiggy?");
    assert.deepEqual(body.context, { page: "dashboard" });
    assert.ok(body.transactions.length > 0);
    assert.equal(body.nicknames["swiggy@upi"], "Swiggy Food");
  } finally {
    api.defaults.adapter = previous;
    await api.post("/api/nicknames", { upiId: "swiggy@upi", nickname: "" });
  }
});

test("when dev chat is unreachable, the chat explains how to turn it on", async () => {
  const api = (await import("../lib/api.js")).default;
  const { DEV_CHAT_OFF_MESSAGE } = await import("../lib/api.js");
  const { chatErrorMessage } = await import("../pages/Chat/chatErrorMessage.js");

  const previous = api.defaults.adapter;
  for (const failure of [
    (config) => Object.assign(new Error("Network Error"), { config }),
    (config) => Object.assign(new Error("404"), { config, response: { status: 404, data: "<html>" } }),
  ]) {
    api.defaults.adapter = async (config) => {
      throw failure(config);
    };
    try {
      await assert.rejects(api.post("/api/chat", { query: "hi" }), (error) => {
        assert.equal(chatErrorMessage(error), DEV_CHAT_OFF_MESSAGE);
        return true;
      });
    } finally {
      api.defaults.adapter = previous;
    }
  }
});
