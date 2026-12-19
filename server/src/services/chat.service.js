import * as transactionService from "./transaction.service.js";
import * as nicknameService from "./nickname.service.js";
import * as parserService from "./parser.service.js";
import { buildNicknameLookup, resolveDisplayName } from "./payee.service.js";
import { mintToolContext } from "../internal/toolContext.js";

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

export const ENGINES = Object.freeze({ LEGACY: "legacy", AGENT: "agent" });

/**
 * BUD_ENGINE picks how BUD answers: "legacy" (default) sends the user's
 * transactions to the current pipeline; "agent" sends only a tool context,
 * and the agent reads data through the internal tool API.
 */
export const chatEngine = (value = process.env.BUD_ENGINE) =>
  value?.trim().toLowerCase() === ENGINES.AGENT ? ENGINES.AGENT : ENGINES.LEGACY;

export const createChatService = ({
  transactions = transactionService,
  nicknames = nicknameService,
  parser = parserService,
  engine = chatEngine(),
} = {}) => ({
  engine,

  chat: async (userId, query, context = null, { requestId } = {}) => {
    if (engine === ENGINES.AGENT) {
      return parser.agentChat(
        {
          query,
          ...(context ? { context } : {}),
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
      },
      { requestId }
    );
  },
});

export const { chat } = createChatService();
