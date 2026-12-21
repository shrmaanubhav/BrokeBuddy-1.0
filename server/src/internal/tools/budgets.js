import { ExpenseCategory } from "@prisma/client";

import { KINDS } from "../../services/pendingAction.service.js";
import { describeBudget, validateBudgetInput } from "../../services/budget.service.js";
import { SCOPES } from "../toolContext.js";

/*
 * Budgets for BUD: read the status, or PROPOSE setting / deleting one. The
 * user confirms in the app; nothing here changes a budget.
 */

const CATEGORIES = Object.values(ExpenseCategory);
const period = { type: "enum", values: ["weekly", "monthly"], description: "weekly (Monday to Sunday) or monthly (calendar month)" };
const category = { type: "enum", values: CATEGORIES, description: "One category; omit for all spending" };

const inr = (amount) =>
  `₹${Number(amount).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const ASK_TO_CONFIRM =
  "Nothing has been changed. Tell the user briefly what will change and ask them to press Confirm below (or Cancel). " +
  "Never say it was changed.";

export const getBudgetStatusTool = {
  name: "get_budget_status",
  scope: SCOPES.READ,
  description:
    "The user's budgets with how much was spent this week / this month, what's left, and whether they're over. " +
    "Use for 'how am I doing on my budget' questions. Returns an empty list if they have none.",
  params: { period, category },
  handler: async (userId, args, { services }) => {
    const budgets = await services.budgets.status(userId, {
      period: args.period?.toUpperCase(),
      category: args.category,
    });
    return {
      budgets: budgets.map((b) => ({
        budget: describeBudget(b),
        limit: b.amount,
        spent: b.spent,
        remaining: b.remaining,
        percent_used: b.percentUsed,
        over_budget: b.over,
        period: `${b.startDate} to ${b.endDate}`,
        days_left: b.daysLeft,
      })),
      ...(budgets.length === 0 && { message: "The user has no budgets yet. They can ask you to set one." }),
    };
  },
};

export const proposeSetBudgetTool = {
  name: "propose_set_budget",
  scope: SCOPES.PROPOSE,
  description:
    "Prepare creating or changing a weekly or monthly budget (for one category or all spending) for the user to confirm. " +
    "Nothing changes until they press Confirm.",
  params: {
    period: { ...period, required: true },
    amount: { type: "number", required: true, min: 0.01, description: "The limit in INR" },
    category,
  },
  handler: async (userId, args, { services, requestId }) => {
    const budget = validateBudgetInput({ period: args.period, category: args.category ?? null, amount: args.amount });
    const existing = await services.budgets.find(userId, budget.period, budget.category);

    const what = describeBudget(budget);
    const summary = existing
      ? `Change the ${what} from ${inr(existing.amount)} to ${inr(budget.amount)}`
      : `Set a ${what} of ${inr(budget.amount)}`;

    await services.actions.propose(userId, requestId, { kind: KINDS.UPSERT_BUDGET, payload: budget, summary });
    return { proposed: true, saved: false, preview: summary, instructions: ASK_TO_CONFIRM };
  },
};

export const proposeDeleteBudgetTool = {
  name: "propose_delete_budget",
  scope: SCOPES.PROPOSE,
  description: "Prepare deleting one of the user's budgets for them to confirm. Nothing changes until they press Confirm.",
  params: { period: { ...period, required: true }, category },
  handler: async (userId, args, { services, requestId }) => {
    const p = args.period.toUpperCase();
    const existing = await services.budgets.find(userId, p, args.category ?? null);
    if (!existing) {
      return { proposed: false, reason: `The user has no ${describeBudget({ period: p, category: args.category })}. Call get_budget_status to see their budgets.` };
    }

    const description = `${describeBudget(existing)} of ${inr(existing.amount)}`;
    const summary = `Delete the ${description}`;
    await services.actions.propose(userId, requestId, {
      kind: KINDS.DELETE_BUDGET,
      payload: {},
      snapshot: { id: existing.id, updatedAt: new Date(existing.updatedAt).toISOString(), description },
      summary,
    });
    return { proposed: true, saved: false, preview: summary, instructions: ASK_TO_CONFIRM };
  },
};

export const budgetTools = [getBudgetStatusTool, proposeSetBudgetTool, proposeDeleteBudgetTool];
