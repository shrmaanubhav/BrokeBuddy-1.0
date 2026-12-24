import {
  ACTION_STATES,
  actionFromAnswer,
  actionOutcome,
  chatErrorMessage,
  conversationFieldsFor,
  currentConversationId,
  groupConversations,
  kindText,
  messagesFromTranscript,
  timeLeft,
} from "../src/lib/chat";
import { createApi } from "../src/api/endpoints";

const CID = "ckconversation000000000001";

describe("conversation ids", () => {
  it("follows the latest answer's id; null starts over", () => {
    expect(currentConversationId([])).toBeNull();
    const messages = [{ sender: "user" }, { sender: "bot", conversationId: CID }, { sender: "user" }];
    expect(currentConversationId(messages)).toBe(CID);
    expect(currentConversationId([...messages, { sender: "bot", conversationId: null }])).toBeNull();
  });

  it("keeps the conversation through a busy error, drops it when the server lost it", () => {
    expect(conversationFieldsFor({ data: { conversationId: CID } })).toEqual({ conversationId: CID });
    expect(conversationFieldsFor({ error: { response: { status: 503, data: {} } } })).toEqual({});
    expect(conversationFieldsFor({ error: { response: { status: 404, data: { code: "CONVERSATION_NOT_FOUND" } } } })).toEqual({
      conversationId: null,
    });
  });
});

describe("messagesFromTranscript", () => {
  it("puts a waiting change back on BUD's last own answer", () => {
    const action = { id: "act1", kind: "CREATE_TRANSACTION", summary: "Add ₹250", expiresAt: "2030-01-01T00:00:00Z" };
    const messages = messagesFromTranscript({
      id: CID,
      pendingAction: action,
      messages: [
        { id: "1", role: "user", content: "add 250 swiggy" },
        { id: "2", role: "assistant", content: "Confirm below", fromApp: false },
        { id: "3", role: "assistant", content: "Cancelled earlier", fromApp: true },
      ],
    });
    expect(messages.map((m) => m.sender)).toEqual(["user", "bot", "bot"]);
    expect(messages[1].pendingAction).toEqual({ ...action, state: ACTION_STATES.PENDING });
    expect(messages[2].pendingAction).toBeUndefined();
    expect(currentConversationId(messages)).toBe(CID);
  });

  it("returns nothing for a malformed reply", () => {
    expect(messagesFromTranscript(null)).toEqual([]);
    expect(messagesFromTranscript({ id: CID })).toEqual([]);
  });
});

describe("confirm cards", () => {
  it("only reports a change when the server confirmed it", () => {
    expect(actionFromAnswer({ response: "hi" })).toBeUndefined();
    expect(actionFromAnswer({ pendingAction: { id: "a" } }).state).toBe("pending");

    expect(actionOutcome("confirm", { data: { message: "Added ₹250 Swiggy." } })).toEqual({
      state: "done",
      note: "Added ₹250 Swiggy.",
      changed: true,
    });
    expect(actionOutcome("cancel", { data: { message: "Cancelled." } }).changed).toBe(false);
    const expired = actionOutcome("confirm", { error: { response: { status: 410, data: { message: "This change expired." } } } });
    expect(expired).toEqual({ state: "closed", note: "This change expired.", changed: false });
  });

  it("lets the user retry when offline, since the outcome is unknown", () => {
    expect(actionOutcome("confirm", { error: new Error("Network Error") })).toMatchObject({ state: "pending", changed: false });
  });

  it("names every kind of change, including budgets", () => {
    expect(kindText("DELETE_TRANSACTION")).toMatchObject({ confirm: "Delete", danger: true });
    expect(kindText("UPSERT_BUDGET").title).toBe("Set budget");
    expect(kindText("DELETE_BUDGET").danger).toBe(true);
    expect(kindText("SOMETHING_NEW").confirm).toBe("Confirm");
  });

  it("counts down", () => {
    const now = Date.parse("2026-12-24T10:00:00Z");
    expect(timeLeft("2026-12-24T10:09:30Z", now)).toBe("10 min left");
    expect(timeLeft("2026-12-24T10:00:45Z", now)).toBe("45 s left");
    expect(timeLeft("2026-12-24T09:59:59Z", now)).toBeNull();
  });
});

describe("chatErrorMessage", () => {
  it("shows the server's words, plain text otherwise", () => {
    expect(chatErrorMessage({ response: { status: 503, data: { message: "BUD is busy right now." } } })).toBe("BUD is busy right now.");
    expect(chatErrorMessage(new Error("Network Error"))).toMatch(/Can't reach/);
    expect(chatErrorMessage({ response: { status: 403, data: { message: "jwt malformed" } } })).toMatch(/log in again/);
    expect(chatErrorMessage({ response: { status: 500, data: {} } })).toMatch(/something went wrong/);
  });
});

describe("groupConversations", () => {
  it("groups by the phone's local day", () => {
    const now = new Date(2026, 11, 24, 12);
    const groups = groupConversations(
      [
        { id: "a", updatedAt: new Date(2026, 11, 24, 9) },
        { id: "b", updatedAt: new Date(2026, 11, 23, 22) },
        { id: "c", updatedAt: new Date(2026, 10, 2) },
      ],
      now
    );
    expect(groups.map((g) => [g.title, g.data.map((c) => c.id)])).toEqual([
      ["Today", ["a"]],
      ["Yesterday", ["b"]],
      ["Earlier", ["c"]],
    ]);
  });
});

describe("chat API calls", () => {
  const fakeHttp = () => {
    const calls = [];
    const record = (method) => (url, body, config) => {
      calls.push({ method, url, body, config });
      return Promise.resolve({ data: { conversations: [], conversation: { id: CID } } });
    };
    return { calls, get: record("get"), post: record("post"), delete: record("delete") };
  };

  it("sends the question, page and conversation id, never a user id", async () => {
    const http = fakeHttp();
    const api = createApi(http);
    await api.chat({ query: "how much this month?", conversationId: CID });
    await api.chat({ query: "hi", conversationId: null });
    expect(http.calls[0]).toMatchObject({ url: "/api/chat", body: { query: "how much this month?", context: { page: "chat" }, conversationId: CID } });
    expect(http.calls[1].body).toEqual({ query: "hi", context: { page: "chat" } });
    expect(http.calls[0].config.timeout).toBeGreaterThan(20000);
  });

  it("only confirms or cancels, by escaped id", async () => {
    const http = fakeHttp();
    const api = createApi(http);
    await api.resolveAction("act/1", "confirm");
    await api.resolveAction("act1", "cancel");
    expect(http.calls.map((c) => c.url)).toEqual(["/api/chat/actions/act%2F1/confirm", "/api/chat/actions/act1/cancel"]);
    expect(() => api.resolveAction("act1", "delete")).toThrow();
  });

  it("loads and deletes conversations", async () => {
    const http = fakeHttp();
    const api = createApi(http);
    await expect(api.conversations()).resolves.toEqual([]);
    await expect(api.conversation(CID)).resolves.toEqual({ id: CID });
    await api.deleteConversation(CID);
    expect(http.calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      "get /api/chat/conversations",
      `get /api/chat/conversations/${CID}`,
      `delete /api/chat/conversations/${CID}`,
    ]);
  });
});
