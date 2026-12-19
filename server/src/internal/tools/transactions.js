import { ExpenseCategory } from "@prisma/client";

import { buildNicknameLookup, resolveDisplayName } from "../../services/payee.service.js";
import { SCOPES } from "../toolContext.js";
import { ToolArgumentError } from "../toolArgs.js";

/*
 * Read-only transaction tools for BUD. They reuse the services the web app
 * uses, so ownership checks and filters are the same. Every query is scoped
 * to the user from the tool context; no tool takes a user id.
 *
 * Dates are calendar dates (YYYY-MM-DD, inclusive). Transactions are stored
 * at 00:00 UTC of their calendar date (Gmail sync and the web form both do
 * this), so a date range covers 00:00 UTC on the first day to the end of the
 * last day.
 */

export const MAX_ROWS = 25;

const CATEGORIES = Object.values(ExpenseCategory);

const round2 = (value) => Math.round(value * 100) / 100;
const calendarDate = (date) => new Date(date).toISOString().slice(0, 10);

const toToolRow = (transaction, nicknameLookup) => ({
  id: transaction.id,
  date: calendarDate(transaction.transactionDate),
  amount: transaction.amount,
  direction: transaction.debited ? "spent" : "received",
  category: transaction.category,
  payee: resolveDisplayName(transaction, nicknameLookup),
  source: transaction.source,
});

const checkRanges = ({ start_date, end_date, min_amount, max_amount }) => {
  const errors = {};
  if (start_date && end_date && start_date > end_date) {
    errors.end_date = "must not be before start_date";
  }
  if (min_amount !== undefined && max_amount !== undefined && min_amount > max_amount) {
    errors.max_amount = "must not be less than min_amount";
  }
  if (Object.keys(errors).length > 0) throw new ToolArgumentError(errors);
};

export const searchTransactionsTool = {
  name: "search_transactions",
  scope: SCOPES.READ,
  description:
    "List the user's transactions matching filters, newest first, with the total count and sums over all matches. " +
    "Use for questions that ask to show, list or find transactions. All filters are optional.",
  params: {
    text: {
      type: "string",
      maxLength: 100,
      description: "Free-text search over payee name, nickname, UPI ID and notes",
    },
    category: { type: "enum", values: CATEGORIES, description: "Only this category" },
    direction: {
      type: "enum",
      values: ["spent", "received"],
      description: "spent = money paid out, received = money paid in",
    },
    start_date: { type: "date", description: "First day, YYYY-MM-DD, inclusive" },
    end_date: { type: "date", description: "Last day, YYYY-MM-DD, inclusive" },
    min_amount: { type: "number", min: 0, description: "Smallest amount in INR, inclusive" },
    max_amount: { type: "number", min: 0, description: "Largest amount in INR, inclusive" },
    limit: {
      type: "integer",
      min: 1,
      max: MAX_ROWS,
      default: 10,
      description: `How many transactions to return (sums still cover all matches). At most ${MAX_ROWS}`,
    },
  },
  handler: async (userId, args, { services }) => {
    checkRanges(args);

    const [matches, nicknames] = await Promise.all([
      services.transactions.searchTransactions(userId, {
        query: args.text,
        category: args.category,
        debited: args.direction === undefined ? undefined : args.direction === "spent",
        startDate: args.start_date,
        endDate: args.end_date ? `${args.end_date}T23:59:59.999Z` : undefined,
      }),
      services.nicknames.getUserNicknamesMap(userId),
    ]);

    const rows = matches.filter(
      (tx) =>
        (args.min_amount === undefined || tx.amount >= args.min_amount) &&
        (args.max_amount === undefined || tx.amount <= args.max_amount)
    );

    const lookup = buildNicknameLookup(nicknames);
    const sum = (debited) => round2(rows.filter((tx) => tx.debited === debited).reduce((total, tx) => total + tx.amount, 0));

    return {
      count: rows.length,
      total_spent: sum(true),
      total_received: sum(false),
      transactions: rows.slice(0, args.limit).map((tx) => toToolRow(tx, lookup)),
      truncated: rows.length > args.limit,
    };
  },
};

export const getTransactionTool = {
  name: "get_transaction",
  scope: SCOPES.READ,
  description: "Get one of the user's transactions by its id (from search_transactions), including its notes.",
  params: {
    id: { type: "string", required: true, maxLength: 64, description: "Transaction id" },
  },
  handler: async (userId, args, { services }) => {
    // getTransactionById is scoped to the user: another user's id is "not found".
    const [transaction, nicknames] = await Promise.all([
      services.transactions.getTransactionById(userId, args.id),
      services.nicknames.getUserNicknamesMap(userId),
    ]);

    if (!transaction) {
      return { found: false };
    }

    return {
      found: true,
      transaction: {
        ...toToolRow(transaction, buildNicknameLookup(nicknames)),
        upi_id: transaction.upiId ?? null,
        notes: transaction.notes ?? null,
      },
    };
  },
};

export const transactionTools = [searchTransactionsTool, getTransactionTool];
