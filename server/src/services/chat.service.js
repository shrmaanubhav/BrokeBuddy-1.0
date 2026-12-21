import * as transactionService from "./transaction.service.js";
import * as nicknameService from "./nickname.service.js";
import * as parserService from "./parser.service.js";
import { buildNicknameLookup, resolveDisplayName } from "./payee.service.js";
import { mintToolContext } from "../internal/toolContext.js";
import { conversationService } from "./conversation.service.js";

/**
 * The transaction fields the assistant uses, plus the resolved payee name.
 * Everything else (notes, references, user id, timestamps) stays in Express.
 */
export const toAssistantTransaction = (transaction, nicknameLookup) => ({
  id: transaction.id,
  debited: transaction.debited,
  amount: transaction.amount,
  transactionDate: transaction.transactionDate,
  category: transaction.category,
  merchant: transaction.merchant,
  upiId: transaction.upiId,
  displayName: resolveDisplayName(transaction, nicknameLookup),
});

/** Stored messages -> the current pipeline's { query, response } pairs. */
export const toLegacyHistory = (history) => {
  const turns = [];
  for (let i = 0; i + 1 < history.length; i += 1) {
    if (history[i].role === "user" && history[i + 1].role === "assistant") {
      turns.push({ query: history[i].content, response: history[i + 1].content });
      i += 1;
    }
  }
  return turns;
};

export const ENGINES = Object.freeze({ LEGACY: "legacy", AGENT: "agent" });

/**
 * BUD_ENGINE picks how BUD answers: "agent" (default) sends only a tool
 * context, and the agent reads data through the internal tool API; "legacy"
 * sends the user's transactions to the previous pipeline. Legacy stays as a
 * fallback (e.g. on Groq's free plan) until it's removed in a later change.
 */
export const chatEngine = (value = process.env.BUD_ENGINE) =>
  value?.trim().toLowerCase() === ENGINES.LEGACY ? ENGINES.LEGACY : ENGINES.AGENT;

export const createChatService = ({
  transactions = transactionService,
  nicknames = nicknameService,
  parser = parserService,
  conversations = conversationService,
  engine = chatEngine(),
  log = console,
} = {}) => {
  const ask = async (userId, query, context, history, requestId) => {
    if (engine === ENGINES.AGENT) {
      return parser.agentChat(
        {
          query,
          ...(context ? { context } : {}),
          history,
          // Names the logged-in user; Python can only pass it back.
          toolContext: mintToolContext({ userId, requestId }),
        },
        { requestId }
      );
    }

    const [userTransactions, nicknamesMap] = await Promise.all([
      transactions.getTransactions(userId),
      nicknames.getUserNicknamesMap(userId),
    ]);

    const nicknameLookup = buildNicknameLookup(nicknamesMap);

    const budgets = [];

    return parser.chat(
      {
        query,
        ...(context ? { context } : {}),
        transactions: userTransactions.map((transaction) =>
          toAssistantTransaction(transaction, nicknameLookup)
        ),
        budgets,
        history: toLegacyHistory(history),
      },
      { requestId }
    );
  };

  return {
    engine,

    /**
     * Answer `query` for the user, with the earlier turns of
     * `conversationId` (theirs only) as context. Returns the answer and the
     * conversation id to send with the next question.
     */
    chat: async (userId, query, context = null, { requestId, conversationId = null } = {}) => {
      const history = conversationId ? await conversations.history(userId, conversationId) : [];

      const reply = await ask(userId, query, context, history, requestId);
      const response = typeof reply?.response === "string" ? reply.response : "";

      let savedId = conversationId;
      try {
        savedId = await conversations.addTurn(userId, conversationId, { query, response, toolCalls: reply?.toolCalls });
      } catch (error) {
        // The answer is still right; only the follow-up context is lost.
        log.error?.(`Chat history not saved [${requestId}]:`, error?.message ?? error);
      }

      return { response, conversationId: savedId };
    },
  };
};

export const { chat } = createChatService();
