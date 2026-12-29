import { ExpenseCategory, TransactionSource } from "@prisma/client";

import { validateTransactionInput } from "../../services/transaction.validation.js";
import { KINDS, describeTransaction } from "../../services/pendingAction.service.js";
import { buildNicknameLookup, resolveDisplayName } from "../../services/payee.service.js";
import { LIMITS } from "../../services/transaction.validation.js";
import { EMAIL_EDITABLE_FIELDS } from "../../services/transaction.service.js";
import { SCOPES } from "../toolContext.js";
import { ToolArgumentError } from "../toolArgs.js";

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

/** At most this many transactions change in one bulk recategorisation. */
export const MAX_BULK = 100;

const ASK_TO_CONFIRM =
  "Nothing has been changed. Tell the user briefly what will change and ask them to press Confirm below " +
  "(or Cancel). Never say it was changed.";

const title = (category) => category.charAt(0) + category.slice(1).toLowerCase();

/** What the user sees for a row: amount, direction, payee (by display name), date, category. */
const describeRow = (tx, lookup) => describeTransaction({ ...tx, merchant: resolveDisplayName(tx, lookup) });

/** The user's transaction by id, or a 422 that tells the model how to find it. */
const ownTransaction = async (services, userId, id) => {
  // Scoped to the user: another user's id is simply "not found".
  const transaction = await services.transactions.getTransactionById(userId, id);
  if (!transaction) {
    throw new ToolArgumentError({ transaction_id: "no such transaction; use an id from search_transactions" });
  }
  return transaction;
};

/** The row as previewed, so Confirm can refuse if it changed in between. */
const targetOf = (tx) => ({ id: tx.id, updatedAt: new Date(tx.updatedAt).toISOString() });

const transactionId = { type: "string", required: true, maxLength: 64, description: "Transaction id from search_transactions or get_top_transactions" };

export const proposeUpdateTransactionTool = {
  name: "propose_update_transaction",
  scope: SCOPES.PROPOSE,
  description:
    "Prepare a change to one of the user's transactions for them to confirm; nothing changes until they press Confirm. " +
    "Find the transaction first (search_transactions); if several could match, ask which one. " +
    "For transactions imported from bank emails or SMS only category and notes can change.",
  params: {
    transaction_id: transactionId,
    amount: { type: "number", min: 0.01, description: "New amount in INR (manual transactions only)" },
    direction: { type: "enum", values: ["spent", "received"], description: "New direction (manual only)" },
    date: { type: "date", description: "New date, YYYY-MM-DD (manual only)" },
    payee: { type: "string", maxLength: LIMITS.merchant, description: "New payee name (manual only)" },
    category: { type: "enum", values: CATEGORIES, description: "New category" },
    notes: { type: "string", maxLength: 300, description: "New note" },
  },
  handler: async (userId, args, { services, requestId }) => {
    const tx = await ownTransaction(services, userId, args.transaction_id);

    const data = {};
    if (args.amount !== undefined) data.amount = args.amount;
    if (args.direction !== undefined) data.debited = args.direction === "spent";
    if (args.date !== undefined) data.transactionDate = args.date;
    if (args.payee !== undefined) data.merchant = args.payee;
    if (args.category !== undefined) data.category = args.category;
    if (args.notes !== undefined) data.notes = args.notes;
    if (Object.keys(data).length === 0) {
      throw new ToolArgumentError({ transaction_id: "say what to change: amount, direction, date, payee, category or notes" });
    }

    if (tx.source !== TransactionSource.MANUAL) {
      const locked = Object.keys(data).filter((field) => !EMAIL_EDITABLE_FIELDS.includes(field));
      if (locked.length > 0) {
        return {
          proposed: false,
          reason:
            "This transaction was imported from the bank (email or SMS), so its amount, date, direction and payee can't change. " +
            "Only its category and notes can.",
        };
      }
    }

    validateTransactionInput(data, { partial: true });

    const lookup = buildNicknameLookup(await services.nicknames.getUserNicknamesMap(userId));
    const changes = [];
    if (data.amount !== undefined) changes.push(`amount ₹${data.amount}`);
    if (data.debited !== undefined) changes.push(data.debited ? "spent" : "received");
    if (data.transactionDate !== undefined) changes.push(`date ${data.transactionDate}`);
    if (data.merchant !== undefined) changes.push(`payee ${data.merchant}`);
    if (data.category !== undefined) changes.push(`category ${title(tx.category)} → ${title(data.category)}`);
    if (data.notes !== undefined) changes.push(`note "${data.notes}"`);

    const summary = `Change ${describeRow(tx, lookup)}: ${changes.join(", ")}`;
    await services.actions.propose(userId, requestId, {
      kind: KINDS.UPDATE_TRANSACTION,
      payload: { fields: data },
      snapshot: { targets: [targetOf(tx)] },
      summary,
    });
    return { proposed: true, saved: false, preview: summary, instructions: ASK_TO_CONFIRM };
  },
};

export const proposeDeleteTransactionTool = {
  name: "propose_delete_transaction",
  scope: SCOPES.PROPOSE,
  description:
    "Prepare deleting ONE of the user's manually added transactions, for them to confirm; nothing is deleted until they press Confirm. " +
    "Find it first (search_transactions); if several could match, ask which one. Email-imported transactions can't be deleted.",
  params: { transaction_id: transactionId },
  handler: async (userId, args, { services, requestId }) => {
    const tx = await ownTransaction(services, userId, args.transaction_id);
    if (tx.source !== TransactionSource.MANUAL) {
      return {
        proposed: false,
        reason:
          "This transaction was imported from the bank (email or SMS), so it can't be deleted (it would come back on the next import). " +
          "Its category or notes can be changed instead.",
      };
    }

    const lookup = buildNicknameLookup(await services.nicknames.getUserNicknamesMap(userId));
    const description = describeRow(tx, lookup);
    const summary = `Delete ${description}`;
    await services.actions.propose(userId, requestId, {
      kind: KINDS.DELETE_TRANSACTION,
      payload: {},
      snapshot: { targets: [targetOf(tx)], description },
      summary,
    });
    return { proposed: true, saved: false, preview: summary, instructions: ASK_TO_CONFIRM };
  },
};

const day = (iso) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export const proposeCategoriseTransactionsTool = {
  name: "propose_categorise_transactions",
  scope: SCOPES.PROPOSE,
  description:
    `Prepare setting the category of several of the user's transactions at once (at most ${MAX_BULK}), for them to confirm. ` +
    "Select them by payee (an exact name from find_payees) and/or their current category, optionally within a period. " +
    "Works for imported (email or SMS) transactions too. Nothing changes until the user presses Confirm.",
  params: {
    category: { type: "enum", values: CATEGORIES, required: true, description: "The new category" },
    payee: { type: "string", maxLength: 200, description: "Only this payee: an exact name returned by find_payees" },
    from_category: { type: "enum", values: CATEGORIES, description: "Only transactions currently in this category" },
    direction: { type: "enum", values: ["spent", "received"], description: "Only spent or only received" },
    start_date: { type: "date", description: "First day, YYYY-MM-DD, inclusive" },
    end_date: { type: "date", description: "Last day, YYYY-MM-DD, inclusive" },
  },
  handler: async (userId, args, { services, requestId }) => {
    if (!args.payee && !args.from_category) {
      throw new ToolArgumentError({ payee: "give a payee and/or from_category, so only the intended transactions change" });
    }
    if (args.start_date && args.end_date && args.start_date > args.end_date) {
      throw new ToolArgumentError({ end_date: "must not be before start_date" });
    }

    const found = await services.analytics.findTransactions(
      userId,
      { payee: args.payee, category: args.from_category, direction: args.direction, startDate: args.start_date, endDate: args.end_date },
      { limit: MAX_BULK + 1 }
    );
    if (found.payeeFound === false) {
      return { proposed: false, payee_found: false, message: `The user has no payee named "${args.payee}". Call find_payees to get the exact name.` };
    }
    const rows = found.rows.filter((tx) => tx.category !== args.category);
    if (rows.length === 0) {
      return { proposed: false, reason: `No matching transactions need changing; they are already ${title(args.category)} or there are none.` };
    }
    if (found.count > MAX_BULK) {
      return { proposed: false, reason: `That matches ${found.count} transactions; at most ${MAX_BULK} can change at once. Ask the user for a shorter period.` };
    }

    const total = rows.reduce((sum, tx) => sum + tx.amount, 0);
    const which = [
      args.payee ? `with ${args.payee}` : null,
      args.from_category ? `now in ${title(args.from_category)}` : null,
      args.start_date || args.end_date ? `from ${args.start_date ? day(args.start_date) : "the start"} to ${args.end_date ? day(args.end_date) : "today"}` : null,
    ].filter(Boolean).join(", ");
    const noun = rows.length === 1 ? "transaction" : "transactions";
    const summary =
      `Set the category to ${title(args.category)} for ${rows.length} ${noun} ${which} ` +
      `(₹${total.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} in all)`;

    await services.actions.propose(userId, requestId, {
      kind: KINDS.UPDATE_TRANSACTION,
      payload: { fields: { category: args.category } },
      snapshot: { targets: rows.map(targetOf) },
      summary,
    });
    return { proposed: true, saved: false, preview: summary, transactions: rows.length, instructions: ASK_TO_CONFIRM };
  },
};

export const actionTools = [
  proposeCreateTransactionTool,
  proposeUpdateTransactionTool,
  proposeDeleteTransactionTool,
  proposeCategoriseTransactionsTool,
];
