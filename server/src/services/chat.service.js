import * as transactionService from "./transaction.service.js";
import * as nicknameService from "./nickname.service.js";
import * as parserService from "./parser.service.js";
import { buildNicknameLookup, resolveDisplayName } from "./payee.service.js";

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

export const createChatService = ({
  transactions = transactionService,
  nicknames = nicknameService,
  parser = parserService,
} = {}) => ({
  chat: async (userId, query, context = null, { requestId } = {}) => {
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
