/**
 * BUD chat logic, mirroring the web app's Chat helpers (conversation.js,
 * pendingAction.js, chatErrorMessage.js).
 *
 * BUD only ever *prepares* a change. The server carries it out when the user
 * presses Confirm and reports what happened; the app shows that report as is
 * and never claims a change it wasn't told about.
 */

/* Conversations */

/** The id from the latest message that has one; null means a new conversation. */
export const currentConversationId = (messages = []) => {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (Object.prototype.hasOwnProperty.call(messages[i], "conversationId")) {
      return messages[i].conversationId ?? null;
    }
  }
  return null;
};

/** Fields to add to BUD's message for an answer or a failed request. */
export const conversationFieldsFor = ({ data, error } = {}) => {
  if (data) return { conversationId: typeof data.conversationId === "string" ? data.conversationId : null };
  // The server no longer has this conversation: start a new one next time.
  if (error?.response?.data?.code === "CONVERSATION_NOT_FOUND") return { conversationId: null };
  // Other failures (busy, offline): keep the conversation going.
  return {};
};

/**
 * Chat messages for a stored conversation (GET /api/chat/conversations/:id).
 * A change still waiting for Confirm goes back on BUD's latest own answer.
 */
export const messagesFromTranscript = (conversation) => {
  if (!conversation?.id || !Array.isArray(conversation.messages)) return [];
  const messages = conversation.messages.map((m) => ({
    id: m.id,
    text: m.content,
    sender: m.role === "user" ? "user" : "bot",
    conversationId: conversation.id,
  }));
  if (conversation.pendingAction?.id) {
    for (let i = conversation.messages.length - 1; i >= 0; i -= 1) {
      const m = conversation.messages[i];
      if (m.role === "assistant" && !m.fromApp) {
        messages[i] = { ...messages[i], pendingAction: { ...conversation.pendingAction, state: ACTION_STATES.PENDING } };
        break;
      }
    }
  }
  return messages;
};

/** History groups: Today, Yesterday, Earlier (the phone's local dates). */
export const groupConversations = (conversations = [], now = new Date()) => {
  const dayKey = (date) => new Date(date).toDateString();
  const today = dayKey(now);
  const yesterday = dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  const groups = [
    { title: "Today", data: [] },
    { title: "Yesterday", data: [] },
    { title: "Earlier", data: [] },
  ];
  for (const conversation of conversations) {
    const key = dayKey(conversation.updatedAt);
    groups[key === today ? 0 : key === yesterday ? 1 : 2].data.push(conversation);
  }
  return groups.filter((group) => group.data.length > 0);
};

/* Confirm cards */

export const ACTION_STATES = Object.freeze({
  PENDING: "pending",
  WORKING: "working",
  DONE: "done",
  CANCELLED: "cancelled",
  CLOSED: "closed", // expired, already handled, or failed
});

/** The card for a new answer, or nothing. */
export const actionFromAnswer = (data) =>
  data?.pendingAction?.id ? { ...data.pendingAction, state: ACTION_STATES.PENDING } : undefined;

/**
 * After Confirm/Cancel: the card's new state and the server's message for the
 * chat. `changed` is true only when the server confirmed the change.
 */
export const actionOutcome = (method, { data, error } = {}) => {
  if (data) {
    return {
      state: method === "confirm" ? ACTION_STATES.DONE : ACTION_STATES.CANCELLED,
      note: data.message,
      changed: method === "confirm",
    };
  }
  if (!error?.response) {
    // Offline: we don't know if it went through, so let the user try again.
    return { state: ACTION_STATES.PENDING, note: "Can't reach BrokeBuddy right now. Please try again.", changed: false };
  }
  return {
    state: ACTION_STATES.CLOSED,
    note: error.response.data?.message || "That change couldn't be made. Nothing was changed.",
    changed: false,
  };
};

const KIND_TEXT = {
  CREATE_TRANSACTION: { title: "Add transaction", confirm: "Add", danger: false },
  UPDATE_TRANSACTION: { title: "Change", confirm: "Save change", danger: false },
  DELETE_TRANSACTION: { title: "Delete transaction", confirm: "Delete", danger: true },
  UPSERT_BUDGET: { title: "Set budget", confirm: "Save budget", danger: false },
  DELETE_BUDGET: { title: "Delete budget", confirm: "Delete", danger: true },
};
export const kindText = (kind) => KIND_TEXT[kind] ?? { title: "Confirm change", confirm: "Confirm", danger: false };

/** "9 min left", "45 s left", or null once expired. */
export const timeLeft = (expiresAt, now = Date.now()) => {
  const ms = new Date(expiresAt).getTime() - now;
  if (!(ms > 0)) return null;
  return ms >= 60_000 ? `${Math.ceil(ms / 60_000)} min left` : `${Math.ceil(ms / 1000)} s left`;
};

/* Errors */

export const CHAT_ERROR_MESSAGES = {
  network: "Can't reach BrokeBuddy right now. Check your connection and try again.",
  session: "Your session has expired. Please log in again.",
  fallback: "Sorry, something went wrong. Please try again.",
};

/** What to show in the chat when a request fails. The chat endpoint's messages are written for users. */
export const chatErrorMessage = (error) => {
  if (error?.name === "LoggedOutError") return CHAT_ERROR_MESSAGES.session;
  const response = error?.response;
  if (!response) return CHAT_ERROR_MESSAGES.network;
  if (response.status === 401 || response.status === 403) return CHAT_ERROR_MESSAGES.session;
  const message = response.data?.message;
  return typeof message === "string" && message.trim() ? message.trim() : CHAT_ERROR_MESSAGES.fallback;
};

export const MAX_QUERY_LENGTH = 1000;

export const QUICK_PROMPTS = [
  "Summarize this month",
  "Where did I spend the most?",
  "How am I doing on my budget?",
  "Analyze my spending",
];
