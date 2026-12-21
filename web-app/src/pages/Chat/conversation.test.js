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
