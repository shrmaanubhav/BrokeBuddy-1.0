/**
 * Which BUD conversation the next question belongs to.
 *
 * Express returns a `conversationId` with every answer and uses it to give BUD
 * the earlier turns ("and in November?"). It's kept on the bot messages, so
 * the floating and full-page BUD (which share their messages) stay in the same
 * conversation, and clearing the messages starts a new one.
 */

/** The id from the latest message that has one; null means a new conversation. */
export const currentConversationId = (messages = []) => {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (Object.hasOwn(messages[i], "conversationId")) {
      return messages[i].conversationId ?? null;
    }
  }
  return null;
};

/** Fields to add to the bot message for an answer or a failed request. */
export const conversationFieldsFor = ({ data, error } = {}) => {
  if (data) {
    return { conversationId: typeof data.conversationId === "string" ? data.conversationId : null };
  }
  // The server no longer has this conversation: start a new one next time.
  if (error?.response?.data?.code === "CONVERSATION_NOT_FOUND") {
    return { conversationId: null };
  }
  // Other failures (busy, offline): keep the conversation going.
  return {};
};

/* ---------- History: reloading and switching conversations ---------- */

// The conversation to resume after a reload, shared by the floating and
// full-page BUD. Only an id: the server checks it belongs to the user.
export const CONVERSATION_STORAGE_KEY = "bud_conversation_id";

const storage = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null; // e.g. storage disabled
  }
};

export const rememberedConversationId = () => storage()?.getItem(CONVERSATION_STORAGE_KEY) || null;

export const rememberConversation = (id) => {
  const store = storage();
  if (!store) return;
  if (id) store.setItem(CONVERSATION_STORAGE_KEY, id);
  else store.removeItem(CONVERSATION_STORAGE_KEY);
};

/**
 * Chat messages for a stored conversation (GET /api/chat/conversations/:id).
 * A change still waiting for Confirm goes back on BUD's latest own answer.
 */
export const messagesFromTranscript = (conversation, pendingState = "pending") => {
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
        messages[i] = { ...messages[i], pendingAction: { ...conversation.pendingAction, state: pendingState } };
        break;
      }
    }
  }
  return messages;
};

/** Sidebar groups: Today, Yesterday, Earlier (local dates). */
export const groupConversations = (conversations = [], now = new Date()) => {
  const dayKey = (date) => new Date(date).toDateString();
  const today = dayKey(now);
  const yesterday = dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));

  const groups = [
    { label: "Today", items: [] },
    { label: "Yesterday", items: [] },
    { label: "Earlier", items: [] },
  ];
  for (const conversation of conversations) {
    const key = dayKey(conversation.updatedAt);
    const group = key === today ? groups[0] : key === yesterday ? groups[1] : groups[2];
    group.items.push(conversation);
  }
  return groups.filter((group) => group.items.length > 0);
};
