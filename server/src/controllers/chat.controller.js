import { randomUUID } from "crypto";

import * as chatService from "../services/chat.service.js";
import { AssistantError } from "../services/parser.service.js";
import { ConversationNotFoundError, conversationService } from "../services/conversation.service.js";
import { ActionError, pendingActionService, toClientAction } from "../services/pendingAction.service.js";

// How each assistant failure is reported to the client.
const ASSISTANT_FAILURES = {
  ASSISTANT_TIMEOUT: {
    status: 504,
    message: "BUD took too long to respond. Please try again.",
  },
  ASSISTANT_BUSY: {
    status: 503,
    message: "BUD is busy right now. Please try again in a moment.",
  },
  ASSISTANT_UNAVAILABLE: {
    status: 503,
    message: "BUD is unavailable right now. Please try again later.",
  },
};

const DEFAULT_FAILURE = {
  status: 500,
  message: "Failed to process chat request",
};

export const MAX_QUERY_LENGTH = 1000;
const MAX_PAGE_LENGTH = 50;
// cuid ids are 25 characters; anything else is refused before a lookup.
const CONVERSATION_ID = /^[a-z0-9]{20,40}$/;

/**
 * Check the chat body. Returns { query, context } or { error }.
 * Only `context.page` is passed on: anything else a client puts in context
 * would otherwise reach the LLM prompt.
 */
export const parseChatRequest = (body) => {
  const query = typeof body?.query === "string" ? body.query.trim() : "";

  if (!query) {
    return { error: "Query is required" };
  }

  if (query.length > MAX_QUERY_LENGTH) {
    return { error: `Your message is too long. Please keep it under ${MAX_QUERY_LENGTH} characters.` };
  }

  const page = body?.context?.page;
  const context =
    typeof page === "string" && page.trim() && page.trim().length <= MAX_PAGE_LENGTH
      ? { page: page.trim() }
      : null;

  const rawId = body?.conversationId;
  if (rawId !== undefined && rawId !== null && (typeof rawId !== "string" || !CONVERSATION_ID.test(rawId))) {
    return { error: "Invalid conversation" };
  }

  return { query, context, conversationId: rawId ?? null };
};

export const createChatHandler = (chatServiceApi = chatService) => async (req, res) => {
  const requestId = randomUUID();

  try {
    const { query, context, conversationId, error } = parseChatRequest(req.body);

    if (error) {
      return res.status(400).json({
        message: error,
        code: "INVALID_CHAT_REQUEST",
      });
    }

    const response = await chatServiceApi.chat(
      req.user.id,
      query,
      context,
      { requestId, conversationId }
    );

    return res.json(response);
  } catch (error) {
    if (error instanceof ConversationNotFoundError) {
      // Also what another user's conversation id gets.
      return res.status(404).json({
        message: "That conversation wasn't found. Start a new chat.",
        code: "CONVERSATION_NOT_FOUND",
      });
    }

    if (error instanceof AssistantError) {
      const failure = ASSISTANT_FAILURES[error.code] ?? DEFAULT_FAILURE;

      // INTERNAL_AUTH_FAILED means the two services have different tokens.
      const log = error.code === "INTERNAL_AUTH_FAILED" ? console.error : console.warn;
      log(
        `Chat assistant failure [${requestId}]:`,
        error.code,
        error.upstreamStatus ?? error.cause?.code ?? ""
      );

      return res.status(failure.status).json({
        message: failure.message,
        code: error.code,
        requestId,
      });
    }

    console.error(`Chat Error [${requestId}]:`, error);

    return res.status(DEFAULT_FAILURE.status).json({
      message: DEFAULT_FAILURE.message,
      requestId,
    });
  }
};

export const chat = createChatHandler();

const ACTION_STATUS = {
  ACTION_NOT_FOUND: 404,
  ACTION_EXPIRED: 410,
  ACTION_ALREADY_CONFIRMED: 409,
  ACTION_CANCELLED: 409,
  ACTION_FAILED: 422,
  ACTION_STALE: 409,
};
const ACTION_ID = /^[a-z0-9]{20,40}$/;

/** POST /api/chat/actions/:id/confirm and /cancel, for the logged-in user. */
export const createActionHandlers = (actions = pendingActionService) => {
  const handle = (method) => async (req, res) => {
    const { id } = req.params;
    if (!ACTION_ID.test(id ?? "")) {
      return res.status(404).json({ message: "That change wasn't found.", code: "ACTION_NOT_FOUND" });
    }

    try {
      return res.json(await actions[method](req.user.id, id));
    } catch (error) {
      if (error instanceof ActionError) {
        if (error.cause) console.error(`Action ${method} failed [${id}]:`, error.cause?.message ?? error.cause);
        return res.status(ACTION_STATUS[error.code] ?? 422).json({ message: error.message, code: error.code });
      }
      console.error(`Action ${method} error [${id}]:`, error);
      return res.status(500).json({ message: "Something went wrong. Nothing was changed.", code: "ACTION_ERROR" });
    }
  };
  return { confirm: handle("confirm"), cancel: handle("cancel") };
};

export const { confirm: confirmAction, cancel: cancelAction } = createActionHandlers();

/**
 * GET /api/chat/conversations, GET and DELETE /api/chat/conversations/:id,
 * always the logged-in user's own conversations.
 */
export const createConversationHandlers = ({ conversations = conversationService, actions = pendingActionService } = {}) => {
  const notFound = (res) => res.status(404).json({ message: "Conversation not found", code: "CONVERSATION_NOT_FOUND" });

  const withId = (handler, label) => async (req, res) => {
    const { id } = req.params;
    if (!CONVERSATION_ID.test(id ?? "")) return notFound(res);
    try {
      return await handler(req, res, id);
    } catch (error) {
      if (error instanceof ConversationNotFoundError) return notFound(res);
      console.error(`Conversation ${label} failed:`, error);
      return res.status(500).json({ message: `Couldn't ${label} the conversation` });
    }
  };

  return {
    async list(req, res) {
      try {
        return res.json({ conversations: await conversations.list(req.user.id) });
      } catch (error) {
        console.error("Conversation list failed:", error);
        return res.status(500).json({ message: "Couldn't load conversations" });
      }
    },

    get: withId(async (req, res, id) => {
      const transcript = await conversations.transcript(req.user.id, id);
      // A change still waiting for Confirm, so the card comes back after a reload.
      const pendingAction = toClientAction(await actions.pendingFor(req.user.id, id));
      return res.json({ conversation: { ...transcript, pendingAction } });
    }, "load"),

    remove: withId(async (req, res, id) => {
      await conversations.remove(req.user.id, id);
      return res.json({ message: "Conversation deleted" });
    }, "delete"),
  };
};

export const {
  list: listConversations,
  get: getConversation,
  remove: deleteConversation,
} = createConversationHandlers();
