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
