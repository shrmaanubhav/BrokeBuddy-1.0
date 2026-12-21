import { ExpenseCategory } from "@prisma/client";

import { daysBetween, trendPeriodCount } from "../../services/analytics.service.js";
import { SCOPES } from "../toolContext.js";
import { ToolArgumentError } from "../toolArgs.js";

/*
 * Read-only analytics tools for BUD. All sums come from the database through
 * the analytics service; the model only phrases them.
 *
 * Dates are calendar dates, YYYY-MM-DD, inclusive. Periods are optional unless
 * a tool says otherwise; no period means all time.
 */

export const MAX_TREND_PERIODS = 62;

const CATEGORIES = Object.values(ExpenseCategory);

const period = {
  start_date: { type: "date", description: "First day, YYYY-MM-DD, inclusive. Omit for no lower bound" },
  end_date: { type: "date", description: "Last day, YYYY-MM-DD, inclusive. Omit for no upper bound" },
};
const requiredPeriod = {
  start_date: { type: "date", required: true, description: "First day, YYYY-MM-DD, inclusive" },
  end_date: { type: "date", required: true, description: "Last day, YYYY-MM-DD, inclusive" },
};
const category = { type: "enum", values: CATEGORIES, description: "Only this category" };
const payee = {
  type: "string",
  maxLength: 200,
  description: "Only this payee: an exact name returned by find_payees",
};

const checkPeriod = (start, end, field = "end_date") => {
  if (start && end && start > end) {
    throw new ToolArgumentError({ [field]: "must not be before the start date" });
  }
};

const filtersOf = (args) => ({
  startDate: args.start_date,
  endDate: args.end_date,
  category: args.category,
  payee: args.payee,
  direction: args.direction,
});

/** Results for an unknown payee tell the model what to do instead of a silent zero. */
const unknownPayee = (name) => ({
  payee_found: false,
  message: `The user has no payee named "${name}". Call find_payees to get the exact name.`,
});

const summaryOut = (summary) => ({
  total_spent: summary.spent,
  total_received: summary.received,
  net: summary.net,
  spent_transactions: summary.spentCount,
  received_transactions: summary.receivedCount,
  ...(summary.days !== undefined && { days: summary.days, average_spent_per_day: summary.averageSpentPerDay }),
});

export const findPayeesTool = {
  name: "find_payees",
  scope: SCOPES.READ,
  description:
    "Find the user's payees (people, shops, apps) whose name matches, including nicknames and close spellings. " +
    "Call this before using a name in another tool, and use the exact payee name it returns. " +
    "If several payees match and the question doesn't say which, ask the user to choose.",
  params: {
    name: { type: "string", required: true, maxLength: 100, description: "The name as the user wrote it" },
  },
  handler: async (userId, args, { services }) => {
    const { matches, more } = await services.analytics.findPayees(userId, args.name);
    return {
      matches: matches.map((m) => ({
        payee: m.payee,
        match: m.match,
        transactions: m.transactions,
        total_spent: m.spent,
        total_received: m.received,
        last_transaction: m.lastDate,
      })),
      more_matches: more,
    };
  },
};

export const spendingSummaryTool = {
  name: "get_spending_summary",
  scope: SCOPES.READ,
  description:
    "Total spent, total received and net (received minus spent) for a period, optionally only for one category " +
    "and/or one payee. Use for 'how much did I spend/receive/pay X' questions.",
  params: { ...period, category, payee },
  handler: async (userId, args, { services }) => {
    checkPeriod(args.start_date, args.end_date);
    const summary = await services.analytics.getSummary(userId, filtersOf(args));
    return summary.payeeFound === false ? unknownPayee(args.payee) : summaryOut(summary);
  },
};

export const categoryBreakdownTool = {
  name: "get_category_breakdown",
  scope: SCOPES.READ,
  description: "Amount per category for a period, largest first, with each category's percentage share.",
  params: {
    ...period,
    direction: { type: "enum", values: ["spent", "received"], default: "spent", description: "Money spent (default) or received" },
    payee,
  },
  handler: async (userId, args, { services }) => {
    checkPeriod(args.start_date, args.end_date);
    const result = await services.analytics.getCategoryBreakdown(userId, filtersOf(args));
    if (result.payeeFound === false) return unknownPayee(args.payee);
    return { direction: args.direction, total: result.total, categories: result.categories };
  },
};

export const payeeBreakdownTool = {
  name: "get_payee_breakdown",
  scope: SCOPES.READ,
  description:
    "The payees the user spent the most with (or received the most from) in a period, with amounts and shares. " +
    "Use for 'who/where did I spend the most' questions.",
  params: {
    ...period,
    direction: { type: "enum", values: ["spent", "received"], default: "spent", description: "Money spent (default) or received" },
    category,
    limit: { type: "integer", min: 1, max: 25, default: 10, description: "How many payees to list" },
  },
  handler: async (userId, args, { services }) => {
    checkPeriod(args.start_date, args.end_date);
    const result = await services.analytics.getPayeeBreakdown(userId, filtersOf(args), { limit: args.limit });
    return {
      direction: result.direction,
      total: result.total,
      payees: result.payees,
      others: result.others,
    };
  },
};

export const topTransactionsTool = {
  name: "get_top_transactions",
  scope: SCOPES.READ,
  description: "The largest (or smallest) individual transactions in a period, optionally for one category or payee.",
  params: {
    ...period,
    direction: { type: "enum", values: ["spent", "received"], default: "spent", description: "Money spent (default) or received" },
    order: { type: "enum", values: ["largest", "smallest"], default: "largest", description: "Largest first (default) or smallest first" },
    limit: { type: "integer", min: 1, max: 10, default: 5, description: "How many transactions" },
    category,
    payee,
  },
  handler: async (userId, args, { services }) => {
    checkPeriod(args.start_date, args.end_date);
    const result = await services.analytics.getTopTransactions(userId, filtersOf(args), { order: args.order, limit: args.limit });
    return result.payeeFound === false ? unknownPayee(args.payee) : result;
  },
};

export const comparePeriodsTool = {
  name: "compare_periods",
  scope: SCOPES.READ,
  description:
    "Compare totals between two periods (e.g. this month vs last month), optionally for one category or payee. " +
    "Change is from the first period to the second; percent is null when the first period is zero.",
  params: {
    first_start: { type: "date", required: true, description: "First period: first day, YYYY-MM-DD" },
    first_end: { type: "date", required: true, description: "First period: last day, YYYY-MM-DD" },
    second_start: { type: "date", required: true, description: "Second period: first day, YYYY-MM-DD" },
    second_end: { type: "date", required: true, description: "Second period: last day, YYYY-MM-DD" },
    category,
    payee,
  },
  handler: async (userId, args, { services }) => {
    checkPeriod(args.first_start, args.first_end, "first_end");
    checkPeriod(args.second_start, args.second_end, "second_end");

    const result = await services.analytics.comparePeriods(
      userId,
      { startDate: args.first_start, endDate: args.first_end },
      { startDate: args.second_start, endDate: args.second_end },
      { category: args.category, payee: args.payee }
    );
    if (result.payeeFound === false) return unknownPayee(args.payee);

    const label = (start, end, summary) => ({ start_date: start, end_date: end, ...summaryOut(summary) });
    return {
      first: label(args.first_start, args.first_end, result.first),
      second: label(args.second_start, args.second_end, result.second),
      change: {
        spent: { amount: result.change.spent.amount, percent: result.change.spent.percent },
        received: { amount: result.change.received.amount, percent: result.change.received.percent },
      },
    };
  },
};

export const spendingTrendTool = {
  name: "get_spending_trend",
  scope: SCOPES.READ,
  description:
    "Spent and received per day, week (Monday to Sunday) or month across a period, including empty periods. " +
    `Use for trends and 'which month/week' questions. At most ${MAX_TREND_PERIODS} periods.`,
  params: {
    ...requiredPeriod,
    granularity: { type: "enum", values: ["day", "week", "month"], required: true, description: "Size of each period" },
    category,
    payee,
  },
  handler: async (userId, args, { services }) => {
    checkPeriod(args.start_date, args.end_date);
    const periods = trendPeriodCount(args.start_date, args.end_date, args.granularity);
    if (periods > MAX_TREND_PERIODS) {
      throw new ToolArgumentError({
        granularity: `gives ${periods} periods for ${daysBetween(args.start_date, args.end_date)} days; use a larger granularity or a shorter range (at most ${MAX_TREND_PERIODS})`,
      });
    }

    const result = await services.analytics.getTrend(userId, filtersOf(args), { granularity: args.granularity });
    if (result.payeeFound === false) return unknownPayee(args.payee);
    return {
      granularity: result.granularity,
      periods: result.periods.map((p) => ({ start_date: p.from, end_date: p.to, spent: p.spent, received: p.received })),
    };
  },
};

export const analyticsTools = [
  findPayeesTool,
  spendingSummaryTool,
  categoryBreakdownTool,
  payeeBreakdownTool,
  topTransactionsTool,
  comparePeriodsTool,
  spendingTrendTool,
];
