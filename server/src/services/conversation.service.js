import prisma from "../lib/prisma.js";

/*
 * BUD conversations, so follow-up questions have context. Every function
 * takes the authenticated user's id and only touches that user's
 * conversations: another user's conversation id behaves as if it didn't exist.
 */

// How much of a conversation the assistant sees: enough for follow-ups,
// small enough for Groq's per-minute token budget.
export const HISTORY_MESSAGES = 6;
export const HISTORY_MESSAGE_CHARS = 1500;
export const MAX_TOOL_CALLS_STORED = 10;
export const MAX_TOOL_CALLS_JSON = 4000;
const TITLE_LENGTH = 80;
export const LIST_LIMIT = 30;
export const TRANSCRIPT_MESSAGES = 200;

export class ConversationNotFoundError extends Error {
  constructor() {
    super("CONVERSATION_NOT_FOUND");
    this.name = "ConversationNotFoundError";
  }
}

const titleFrom = (query) => (query.length > TITLE_LENGTH ? `${query.slice(0, TITLE_LENGTH - 1)}…` : query);

/** Tool calls as stored: name and arguments only, bounded in size. */
export const storableToolCalls = (toolCalls) => {
  if (!Array.isArray(toolCalls)) return null;

  const calls = toolCalls
    .filter((call) => call && typeof call.name === "string" && call.name.length <= 64)
    .slice(0, MAX_TOOL_CALLS_STORED)
    .map((call) => ({
      name: call.name,
      args: call.args && typeof call.args === "object" && !Array.isArray(call.args) ? call.args : {},
    }));

  if (calls.length === 0) return null;
  return JSON.stringify(calls).length <= MAX_TOOL_CALLS_JSON ? calls : calls.map(({ name }) => ({ name, args: {} }));
};

export const createConversationService = ({ db = prisma } = {}) => ({
  /**
   * The last few messages of the user's conversation, oldest first, trimmed
   * for the model. Throws ConversationNotFoundError if the user has no
   * conversation with this id.
   */
  async history(userId, conversationId) {
    const conversation = await db.conversation.findFirst({
      where: { id: conversationId, userId },
      select: { id: true },
    });
    if (!conversation) throw new ConversationNotFoundError();

    const messages = await db.message.findMany({
      where: { conversationId: conversation.id },
      // Same-millisecond messages fall back to id, which grows in insert order.
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: HISTORY_MESSAGES,
      select: { role: true, content: true, toolCalls: true, fromApp: true },
    });

    return messages.reverse().map((message) => ({
      role: message.role === "USER" ? "user" : "assistant",
      content:
        message.content.length > HISTORY_MESSAGE_CHARS
          ? `${message.content.slice(0, HISTORY_MESSAGE_CHARS)}…`
          : message.content,
      ...(message.toolCalls ? { toolCalls: message.toolCalls } : {}),
      ...(message.fromApp ? { fromApp: true } : {}),
    }));
  },

  /** The user's conversations, most recent first, for the chat sidebar. */
  list(userId, { limit = LIST_LIMIT } = {}) {
    return db.conversation.findMany({
      where: { userId },
      orderBy: { updatedAt: "desc" },
      take: limit,
      select: { id: true, title: true, updatedAt: true },
    });
  },

  /**
   * The user's conversation to show again: title and its last messages,
   * oldest first, untrimmed. Throws ConversationNotFoundError otherwise.
   */
  async transcript(userId, conversationId) {
    const conversation = await db.conversation.findFirst({
      where: { id: conversationId, userId },
      select: { id: true, title: true, updatedAt: true },
    });
    if (!conversation) throw new ConversationNotFoundError();

    const messages = await db.message.findMany({
      where: { conversationId: conversation.id },
      // Same-millisecond messages fall back to id, which grows in insert order.
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: TRANSCRIPT_MESSAGES,
      select: { id: true, role: true, content: true, fromApp: true, createdAt: true },
    });

    return {
      ...conversation,
      messages: messages.reverse().map((m) => ({
        id: m.id,
        role: m.role === "USER" ? "user" : "assistant",
        content: m.content,
        fromApp: m.fromApp,
        createdAt: m.createdAt,
      })),
    };
  },

  /** Delete the user's conversation, its messages and pending changes. */
  async remove(userId, conversationId) {
    const { count } = await db.conversation.deleteMany({ where: { id: conversationId, userId } });
    if (count === 0) throw new ConversationNotFoundError();
  },

  /**
   * Store one question and its answer. With no conversation id, starts a new
   * conversation (only once there is an answer, so failures leave nothing
   * behind). Returns the conversation id.
   */
  async addTurn(userId, conversationId, { query, response, toolCalls }) {
    const now = Date.now();
    const calls = storableToolCalls(toolCalls);
    const messages = [
      { role: "USER", content: query, createdAt: new Date(now) },
      // A millisecond later, so the order is stable when sorting by time.
      { role: "ASSISTANT", content: response, createdAt: new Date(now + 1), ...(calls ? { toolCalls: calls } : {}) },
    ];

    if (!conversationId) {
      const created = await db.conversation.create({
        data: { userId, title: titleFrom(query), messages: { create: messages } },
        select: { id: true },
      });
      return created.id;
    }

    await db.$transaction(async (tx) => {
      // Ownership is checked here too, not only by history(): a message can
      // never be added to another user's conversation.
      const { count } = await tx.conversation.updateMany({
        where: { id: conversationId, userId },
        data: { updatedAt: new Date(now + 1) },
      });
      if (count === 0) throw new ConversationNotFoundError();

      await tx.message.createMany({ data: messages.map((data) => ({ conversationId, ...data })) });
    });
    return conversationId;
  },

  /**
   * Add one assistant message, e.g. the result of a confirmed change, so the
   * conversation (and BUD's context) records what actually happened.
   */
  async addMessage(userId, conversationId, content) {
    await db.$transaction(async (tx) => {
      const { count } = await tx.conversation.updateMany({
        where: { id: conversationId, userId },
        data: { updatedAt: new Date() },
      });
      if (count === 0) throw new ConversationNotFoundError();

      await tx.message.create({ data: { conversationId, role: "ASSISTANT", content, fromApp: true } });
    });
  },
});

export const conversationService = createConversationService();
