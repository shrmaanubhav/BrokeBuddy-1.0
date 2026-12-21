import prisma from "../lib/prisma.js";
import * as transactionService from "./transaction.service.js";
import { conversationService } from "./conversation.service.js";
import { budgetService, describeBudget } from "./budget.service.js";

/*
 * Changes BUD proposes, and their confirmation by the user.
 *
 * The model can only call propose(): it stores a validated change and a
 * preview. Nothing happens until the logged-in user presses Confirm, which
 * calls confirm() from a normal (cookie-authenticated) route. confirm() runs
 * the change through the same transaction service the web app uses, and the
 * message it returns is written from the database result, so BUD can never
 * claim a change that didn't happen.
 */

export const ACTION_TTL_MS = 10 * 60 * 1000;

export const KINDS = Object.freeze({
  CREATE_TRANSACTION: "CREATE_TRANSACTION",
  UPDATE_TRANSACTION: "UPDATE_TRANSACTION",
  DELETE_TRANSACTION: "DELETE_TRANSACTION",
  UPSERT_BUDGET: "UPSERT_BUDGET",
  DELETE_BUDGET: "DELETE_BUDGET",
});

/** Why confirm() or cancel() refused, as a code the web app can show. */
export class ActionError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "ActionError";
    this.code = code;
  }
}

const ACTION_MESSAGES = {
  ACTION_NOT_FOUND: "That change wasn't found.",
  ACTION_EXPIRED: "That change expired. Ask BUD again if you still want it.",
  ACTION_ALREADY_CONFIRMED: "That change was already made.",
  ACTION_CANCELLED: "That change was cancelled. Ask BUD again if you still want it.",
  ACTION_FAILED: "That change couldn't be made.",
  ACTION_STALE: "That changed (or was deleted) after BUD's preview, so nothing was changed. Ask BUD again.",
};

const inr = (amount) =>
  `₹${Number(amount).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const day = (date) =>
  new Date(date).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

const title = (category) => category.charAt(0) + category.slice(1).toLowerCase();

/** "₹250.00 spent at Dominos on 21 Dec 2026 (Dining)" */
export const describeTransaction = (tx) => {
  const payee = tx.merchant ? `${tx.debited ? " at" : " from"} ${tx.merchant}` : "";
  const notes = tx.notes ? `, "${tx.notes}"` : "";
  return `${inr(tx.amount)} ${tx.debited ? "spent" : "received"}${payee} on ${day(tx.transactionDate)} (${title(tx.category ?? "OTHER")}${notes})`;
};

/** What the web app shows on the confirmation card. */
export const toClientAction = (action) =>
  action && {
    id: action.id,
    kind: action.kind,
    summary: action.summary,
    expiresAt: new Date(action.expiresAt).toISOString(),
  };

export const createPendingActionService = ({
  db = prisma,
  transactions = transactionService,
  conversations = conversationService,
  budgets = budgetService,
  now = () => new Date(),
} = {}) => {
  const execute = {
    async [KINDS.CREATE_TRANSACTION](userId, payload) {
      const created = await transactions.createTransaction(userId, {
        ...payload,
        transactionDate: new Date(payload.transactionDate).toISOString().slice(0, 10),
      });
      return { message: `Added ${describeTransaction(created)}.`, transactionId: created.id };
    },

    // One or many rows, all or nothing, only if each is still as previewed.
    async [KINDS.UPDATE_TRANSACTION](userId, payload, snapshot) {
      const rows = await stale(() => transactions.updateTransactions(userId, snapshot.targets, payload.fields));
      if (rows.length === 1) {
        return { message: `Updated: ${describeTransaction(rows[0])}.`, transactionId: rows[0].id };
      }
      const changed = Object.keys(payload.fields).join(" and ");
      return { message: `Updated the ${changed} of ${rows.length} transactions.` };
    },

    async [KINDS.UPSERT_BUDGET](userId, payload) {
      const budget = await budgets.set(userId, payload);
      return { message: `Saved: ${describeBudget(budget)} of ${inr(budget.amount)}.` };
    },

    async [KINDS.DELETE_BUDGET](userId, payload, snapshot) {
      try {
        await budgets.remove(userId, snapshot.id, { expectedUpdatedAt: snapshot.updatedAt });
      } catch (error) {
        if (error?.message === "BUDGET_CHANGED" || error?.message === "BUDGET_NOT_FOUND") {
          throw new ActionError("ACTION_STALE", ACTION_MESSAGES.ACTION_STALE);
        }
        throw error;
      }
      return { message: `Deleted the ${snapshot.description}.` };
    },

    async [KINDS.DELETE_TRANSACTION](userId, payload, snapshot) {
      const [target] = snapshot.targets;
      await stale(() => transactions.deleteTransaction(userId, target.id, { expectedUpdatedAt: target.updatedAt }));
      return { message: `Deleted ${snapshot.description}.` };
    },
  };

  /** A row that changed or vanished since the preview is ACTION_STALE. */
  async function stale(run) {
    try {
      return await run();
    } catch (error) {
      if (error?.message === "TRANSACTION_CHANGED" || error?.message === "TRANSACTION_NOT_FOUND") {
        throw new ActionError("ACTION_STALE", ACTION_MESSAGES.ACTION_STALE);
      }
      throw error;
    }
  }

  /** The reason an action can't be confirmed or cancelled any more. */
  const refusal = (action) => {
    if (!action) return "ACTION_NOT_FOUND";
    if (action.status === "CONFIRMED") return "ACTION_ALREADY_CONFIRMED";
    if (action.status === "CANCELLED") return "ACTION_CANCELLED";
    if (action.status === "FAILED") return "ACTION_FAILED";
    if (action.status === "EXPIRED" || action.expiresAt <= now()) return "ACTION_EXPIRED";
    return null;
  };

  const fail = (code) => {
    throw new ActionError(code, ACTION_MESSAGES[code]);
  };

  /** Put a note in the conversation, if there is one; never fails the action. */
  const note = async (userId, conversationId, content) => {
    if (!conversationId) return;
    try {
      await conversations.addMessage(userId, conversationId, content);
    } catch (error) {
      console.error("Couldn't add the action result to the conversation:", error?.message ?? error);
    }
  };

  return {
    /** Store a proposed change for this chat request. Called by BUD's tools only. */
    async propose(userId, requestId, { kind, payload, snapshot = null, summary }) {
      if (!execute[kind]) throw new Error(`Unknown action kind ${kind}`);
      const action = await db.pendingAction.create({
        data: {
          userId,
          requestId: requestId ?? "-",
          kind,
          payload,
          ...(snapshot ? { snapshot } : {}),
          summary,
          expiresAt: new Date(now().getTime() + ACTION_TTL_MS),
        },
      });
      return action;
    },

    /**
     * After an answer is saved: link this request's proposal to the
     * conversation and cancel older pending ones there, so at most one is
     * waiting. Returns the proposal to show, or null.
     */
    async attachToConversation(userId, requestId, conversationId) {
      const proposed = await db.pendingAction.findMany({
        where: { userId, requestId, status: "PENDING", conversationId: null },
        orderBy: { createdAt: "desc" },
      });
      if (proposed.length === 0) return null;

      const [latest, ...older] = proposed;
      const resolvedAt = now();
      await db.$transaction([
        db.pendingAction.updateMany({
          where: { userId, conversationId, status: "PENDING" },
          data: { status: "CANCELLED", outcome: "SUPERSEDED", resolvedAt },
        }),
        db.pendingAction.updateMany({
          where: { id: { in: older.map((a) => a.id) }, userId },
          data: { status: "CANCELLED", outcome: "SUPERSEDED", resolvedAt },
        }),
        db.pendingAction.updateMany({ where: { id: latest.id, userId }, data: { conversationId } }),
      ]);
      return { ...latest, conversationId };
    },

    /** The change still waiting for Confirm in the user's conversation, or null. */
    pendingFor(userId, conversationId) {
      return db.pendingAction.findFirst({
        where: { userId, conversationId, status: "PENDING", expiresAt: { gt: now() } },
        orderBy: { createdAt: "desc" },
      });
    },

    /** Carry out the user's own pending action, once. */
    async confirm(userId, actionId) {
      // Claim it atomically: of two simultaneous confirms, only one wins.
      const claimed = await db.pendingAction.updateMany({
        where: { id: actionId, userId, status: "PENDING", expiresAt: { gt: now() } },
        data: { status: "CONFIRMED", resolvedAt: now() },
      });

      const action = await db.pendingAction.findFirst({ where: { id: actionId, userId } });
      if (claimed.count === 0) {
        const code = refusal(action) ?? "ACTION_FAILED";
        if (code === "ACTION_EXPIRED" && action?.status === "PENDING") {
          await db.pendingAction.updateMany({ where: { id: actionId, userId, status: "PENDING" }, data: { status: "EXPIRED", resolvedAt: now() } });
        }
        fail(code);
      }

      let result;
      try {
        result = await execute[action.kind](userId, action.payload, action.snapshot);
      } catch (error) {
        const outcome = error?.name === "ValidationError" ? "VALIDATION_ERROR" : error?.code ?? error?.message ?? "ERROR";
        await db.pendingAction.updateMany({ where: { id: actionId, userId }, data: { status: "FAILED", outcome: String(outcome).slice(0, 100) } });
        await note(
          userId,
          action.conversationId,
          error instanceof ActionError
            ? `${error.message} (${action.summary})`
            : `That change couldn't be made, so nothing was changed. (${action.summary})`
        );
        throw error instanceof ActionError ? error : Object.assign(new ActionError("ACTION_FAILED", ACTION_MESSAGES.ACTION_FAILED), { cause: error });
      }

      await note(userId, action.conversationId, result.message);
      return { status: "done", message: result.message, ...(result.transactionId ? { transactionId: result.transactionId } : {}) };
    },

    /** Cancel the user's own pending action. */
    async cancel(userId, actionId) {
      const cancelled = await db.pendingAction.updateMany({
        where: { id: actionId, userId, status: "PENDING" },
        data: { status: "CANCELLED", outcome: "BY_USER", resolvedAt: now() },
      });
      const action = await db.pendingAction.findFirst({ where: { id: actionId, userId } });
      if (cancelled.count === 0) fail(refusal(action) ?? "ACTION_NOT_FOUND");

      const message = "Cancelled. Nothing was changed.";
      await note(userId, action.conversationId, message);
      return { status: "cancelled", message };
    },
  };
};

export const pendingActionService = createPendingActionService();
