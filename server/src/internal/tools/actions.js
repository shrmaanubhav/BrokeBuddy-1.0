import { ExpenseCategory } from "@prisma/client";

import { validateTransactionInput } from "../../services/transaction.validation.js";
import { KINDS, describeTransaction } from "../../services/pendingAction.service.js";
import { buildNicknameLookup, resolveDisplayName } from "../../services/payee.service.js";
import { LIMITS } from "../../services/transaction.validation.js";
import { SCOPES } from "../toolContext.js";

/*
 * Tools that PROPOSE a change. They validate it with the same rules as the
 * web app and store it as a pending action; the user then sees a card with
 * Confirm / Cancel. Nothing here changes a transaction, and the model is
 * never given the action's id, so it can't confirm anything itself.
 */

const CATEGORIES = Object.values(ExpenseCategory);

const NOT_SAVED =
  "Nothing has been saved. Tell the user in one or two sentences what will be added, " +
  "mention any possible duplicate, and ask them to press Confirm below to save it (or Cancel). " +
  "Never say it was added.";

export const proposeCreateTransactionTool = {
  name: "propose_create_transaction",
  scope: SCOPES.PROPOSE,
  description:
    "Prepare a new manual transaction for the user to confirm. It is NOT saved: the user must press Confirm in the app. " +
    "Use when the user asks to add or record an expense or income. Ask for the amount if it's missing; " +
    "use today's date if they don't say when.",
  params: {
    amount: { type: "number", required: true, min: 0.01, description: "Amount in INR" },
    direction: {
      type: "enum",
      values: ["spent", "received"],
      default: "spent",
      description: "spent (default) or received",
    },
    date: { type: "date", required: true, description: "YYYY-MM-DD" },
    payee: { type: "string", maxLength: LIMITS.merchant, description: "Who was paid or who paid, e.g. Dominos" },
    category: { type: "enum", values: CATEGORIES, description: "Category; omit if unclear (it becomes OTHER)" },
    notes: { type: "string", maxLength: 300, description: "Short note, e.g. 'lunch with Asha'" },
  },
  handler: async (userId, args, { services, requestId }) => {
    // The web app's own validation; a ValidationError goes back to the model as 422.
    const fields = validateTransactionInput({
      amount: args.amount,
      debited: args.direction === "spent",
      transactionDate: args.date,
      merchant: args.payee,
      category: args.category,
      notes: args.notes,
    });

    const [sameDay, nicknames] = await Promise.all([
      services.transactions.searchTransactions(userId, {
        startDate: args.date,
        endDate: `${args.date}T23:59:59.999Z`,
        debited: fields.debited,
      }),
      services.nicknames.getUserNicknamesMap(userId),
    ]);
    const lookup = buildNicknameLookup(nicknames);
    const duplicates = sameDay
      .filter((tx) => Math.abs(tx.amount - fields.amount) < 0.005)
      .slice(0, 3)
      .map((tx) => ({ payee: resolveDisplayName(tx, lookup), amount: tx.amount, date: args.date }));

    const summary = `Add ${describeTransaction(fields)}`;
    await services.actions.propose(userId, requestId, {
      kind: KINDS.CREATE_TRANSACTION,
      payload: { ...fields, transactionDate: args.date },
      summary,
    });

    return {
      proposed: true,
      saved: false,
      preview: summary,
      possible_duplicates: duplicates,
      instructions: NOT_SAVED,
    };
  },
};

export const actionTools = [proposeCreateTransactionTool];
