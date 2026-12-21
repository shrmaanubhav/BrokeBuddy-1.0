import { BudgetPeriod, ExpenseCategory } from "@prisma/client";

import prisma from "../lib/prisma.js";
import { analyticsService } from "./analytics.service.js";
import { ValidationError, parseAmount } from "./transaction.validation.js";

/*
 * Spending limits per week (Monday to Sunday) or calendar month, for all
 * spending or one category. Periods follow Indian dates, like transactions
 * (stored at 00:00 UTC of their Indian calendar date). How much was spent
 * always comes from the database through the analytics service.
 */

export const PERIODS = Object.freeze(Object.values(BudgetPeriod));
const CATEGORIES = Object.values(ExpenseCategory);
const ALL = "ALL";

export const scopeKeyOf = (category) => category ?? ALL;

const title = (text) => text.charAt(0) + text.slice(1).toLowerCase();

/** "monthly Dining budget", "weekly budget for all spending" */
export const describeBudget = ({ period, category }) =>
  category ? `${period.toLowerCase()} ${title(category)} budget` : `${period.toLowerCase()} budget for all spending`;

/** Today's calendar date in India, YYYY-MM-DD. */
export const todayInIndia = (now = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(now);

const shift = (iso, days) => {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

/** The week (Monday to Sunday) or month containing `today`, inclusive dates. */
export const periodRange = (period, today) => {
  const date = new Date(`${today}T00:00:00Z`);
  if (period === "WEEKLY") {
    const sinceMonday = (date.getUTCDay() + 6) % 7;
    const start = shift(today, -sinceMonday);
    return { start, end: shift(start, 6) };
  }
  const start = `${today.slice(0, 7)}-01`;
  const end = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
  return { start, end };
};

/** { period, category|null, amount } from a request, or a ValidationError. */
export const validateBudgetInput = (data = {}) => {
  const errors = {};
  const period = typeof data.period === "string" ? data.period.trim().toUpperCase() : data.period;
  if (!PERIODS.includes(period)) errors.period = `Period must be one of ${PERIODS.join(", ")}.`;

  let category = data.category ?? null;
  if (typeof category === "string") category = category.trim().toUpperCase() || null;
  if (category !== null && !CATEGORIES.includes(category)) {
    errors.category = `Category must be one of ${CATEGORIES.join(", ")}, or empty for all spending.`;
  }

  const amount = parseAmount(data.amount);
  if (amount === null) errors.amount = "Amount must be a number greater than 0 with at most 2 decimals.";

  const unknown = Object.keys(data).filter((key) => !["period", "category", "amount"].includes(key));
  if (unknown.length > 0) errors[unknown[0]] = "Unknown field.";

  if (Object.keys(errors).length > 0) throw new ValidationError(errors);
  return { period, category, amount };
};

const round2 = (value) => Math.round(value * 100) / 100;

export const createBudgetService = ({ db = prisma, analytics = analyticsService, now = () => new Date() } = {}) => ({
  /** The user's budget for this period and scope, or null. */
  find(userId, period, category = null) {
    return db.budget.findUnique({
      where: { userId_period_scopeKey: { userId, period, scopeKey: scopeKeyOf(category) } },
    });
  },

  /** Create or replace the user's budget for this period and scope. */
  async set(userId, data) {
    const { period, category, amount } = validateBudgetInput(data);
    const scopeKey = scopeKeyOf(category);
    return db.budget.upsert({
      where: { userId_period_scopeKey: { userId, period, scopeKey } },
      create: { userId, period, category, scopeKey, amount },
      update: { amount },
    });
  },

  /**
   * Delete the user's budget. With expectedUpdatedAt, only if it hasn't
   * changed since then (BUD's preview). Throws BUDGET_NOT_FOUND or
   * BUDGET_CHANGED; another user's budget is "not found".
   */
  async remove(userId, id, { expectedUpdatedAt } = {}) {
    const deleted = await db.budget.deleteMany({
      where: { id, userId, ...(expectedUpdatedAt ? { updatedAt: new Date(expectedUpdatedAt) } : {}) },
    });
    if (deleted.count === 1) return;
    const exists = await db.budget.findFirst({ where: { id, userId }, select: { id: true } });
    throw new Error(exists ? "BUDGET_CHANGED" : "BUDGET_NOT_FOUND");
  },

  /** Every budget of the user with this period's spending, overall first. */
  async status(userId, { period, category } = {}) {
    const budgets = await db.budget.findMany({
      where: { userId, ...(period ? { period } : {}), ...(category ? { category } : {}) },
      orderBy: [{ period: "asc" }, { scopeKey: "asc" }],
    });
    const today = todayInIndia(now());

    return Promise.all(
      budgets.map(async (budget) => {
        const { start, end } = periodRange(budget.period, today);
        const summary = await analytics.getSummary(userId, {
          startDate: start,
          endDate: end,
          direction: "spent",
          ...(budget.category ? { category: budget.category } : {}),
        });
        const spent = summary.spent;
        return {
          id: budget.id,
          period: budget.period,
          category: budget.category,
          amount: budget.amount,
          spent,
          remaining: round2(budget.amount - spent),
          percentUsed: budget.amount ? round2((spent / budget.amount) * 100) : 0,
          over: spent > budget.amount,
          startDate: start,
          endDate: end,
          daysLeft: Math.round((Date.parse(end) - Date.parse(today)) / 86_400_000) + 1,
          updatedAt: budget.updatedAt,
        };
      })
    );
  },
});

export const budgetService = createBudgetService();
