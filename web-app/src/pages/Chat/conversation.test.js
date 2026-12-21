import test from "node:test";
import assert from "node:assert/strict";

import { conversationFieldsFor, currentConversationId } from "./conversation.js";

const user = (text) => ({ sender: "user", text });
const bot = (text, extra = {}) => ({ sender: "bot", text, ...extra });

test("a new chat has no conversation", () => {
  assert.equal(currentConversationId([]), null);
  assert.equal(currentConversationId(), null);
  assert.equal(currentConversationId([user("hi")]), null);
});

test("follow-ups use the latest answer's conversation", () => {
  const messages = [user("q1"), bot("a1", { conversationId: "c1" }), user("q2"), bot("a2", { conversationId: "c1" }), user("q3")];
  assert.equal(currentConversationId(messages), "c1");
});

test("a busy or offline error keeps the conversation; a lost conversation starts a new one", () => {
  const busy = conversationFieldsFor({ error: { response: { status: 503, data: { code: "ASSISTANT_BUSY" } } } });
  const offline = conversationFieldsFor({ error: {} });
  const lost = conversationFieldsFor({ error: { response: { status: 404, data: { code: "CONVERSATION_NOT_FOUND" } } } });

  const before = [bot("a1", { conversationId: "c1" })];
  assert.equal(currentConversationId([...before, bot("busy", busy)]), "c1");
  assert.equal(currentConversationId([...before, bot("offline", offline)]), "c1");
  assert.equal(currentConversationId([...before, bot("lost", lost)]), null);
});

test("answers carry the id the server returned", () => {
  assert.deepEqual(conversationFieldsFor({ data: { response: "ok", conversationId: "c9" } }), { conversationId: "c9" });
  assert.deepEqual(conversationFieldsFor({ data: { response: "ok" } }), { conversationId: null });
});

import { groupConversations, messagesFromTranscript } from "./conversation.js";

test("a stored conversation becomes chat messages, with a waiting card on BUD's latest answer", () => {
  const conversation = {
    id: "conv-1",
    messages: [
      { id: "m1", role: "user", content: "Add ₹250 at Dominos", fromApp: false },
      { id: "m2", role: "assistant", content: "Please confirm.", fromApp: false },
      { id: "m3", role: "assistant", content: "Cancelled. Nothing was changed.", fromApp: true },
    ],
    pendingAction: { id: "act-1", kind: "CREATE_TRANSACTION", summary: "Add …" },
  };

  const messages = messagesFromTranscript(conversation);

  assert.deepEqual(messages.map((m) => [m.sender, m.text, m.conversationId]), [
    ["user", "Add ₹250 at Dominos", "conv-1"],
    ["bot", "Please confirm.", "conv-1"],
    ["bot", "Cancelled. Nothing was changed.", "conv-1"],
  ]);
  assert.equal(messages[1].pendingAction.id, "act-1");
  assert.equal(messages[1].pendingAction.state, "pending");
  assert.equal(messages[2].pendingAction, undefined); // app notes never carry a card
  assert.equal(currentConversationId(messages), "conv-1");
  assert.deepEqual(messagesFromTranscript(null), []);
});

test("sidebar groups by day", () => {
  const now = new Date(2026, 11, 21, 15, 0);
  const groups = groupConversations(
    [
      { id: "a", updatedAt: new Date(2026, 11, 21, 9, 0).toISOString() },
      { id: "b", updatedAt: new Date(2026, 11, 20, 23, 0).toISOString() },
      { id: "c", updatedAt: new Date(2026, 10, 2).toISOString() },
    ],
    now
  );

  assert.deepEqual(groups.map((g) => [g.label, g.items.map((c) => c.id)]), [
    ["Today", ["a"]],
    ["Yesterday", ["b"]],
    ["Earlier", ["c"]],
  ]);
});
