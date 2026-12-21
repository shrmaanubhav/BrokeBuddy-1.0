import { analyticsService } from "./analytics.service.js";
import { todayInIndia } from "./budget.service.js";
import { ValidationError } from "./transaction.validation.js";

/*
 * The Insights page: one month of the user's spending, put together from the
 * analytics service BUD uses, so the page and BUD always agree. Nothing here
 * sums anything itself.
 */

export const TREND_MONTHS = 6;
const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;

const pad = (n) => String(n).padStart(2, "0");
const lastDayOf = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate(); // month is 1-based
const monthStart = (year, month) => {
  const date = new Date(Date.UTC(year, month - 1, 1)); // normalises month 0 / -5 into earlier years
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1 };
};
const iso = (year, month, day) => `${year}-${pad(month)}-${pad(day)}`;

/**
 * The dates the page needs for `month` ("YYYY-MM"), given today in India.
 * The current month runs to today and is compared with the same days of the
 * previous month (1–21 Dec vs 1–21 Nov), so a half-month isn't set against a
 * whole one. Past months are compared whole.
 */
export const insightRanges = (month, today) => {
  const match = MONTH.exec(month ?? "");
  if (!match) throw new ValidationError({ month: "must be YYYY-MM" });
  const year = Number(match[1]);
  const mon = Number(match[2]);
  const currentMonth = today.slice(0, 7);
  if (month > currentMonth) throw new ValidationError({ month: "must not be in the future" });

  const isCurrent = month === currentMonth;
  const endDay = isCurrent ? Number(today.slice(8, 10)) : lastDayOf(year, mon);
  const prev = monthStart(year, mon - 1);
  const prevEndDay = Math.min(endDay, lastDayOf(prev.year, prev.month));
  const trendFrom = monthStart(year, mon - (TREND_MONTHS - 1));

  return {
    month,
    isCurrent,
    period: { startDate: iso(year, mon, 1), endDate: iso(year, mon, endDay) },
    previous: {
      startDate: iso(prev.year, prev.month, 1),
      endDate: iso(prev.year, prev.month, isCurrent ? prevEndDay : lastDayOf(prev.year, prev.month)),
    },
    trend: { startDate: iso(trendFrom.year, trendFrom.month, 1), endDate: iso(year, mon, endDay) },
  };
};

export const createInsightsService = ({ analytics = analyticsService, now = () => new Date() } = {}) => ({
  async monthly(userId, month) {
    const today = todayInIndia(now());
    const ranges = insightRanges(month || today.slice(0, 7), today);
    const spent = { direction: "spent" };

    const [comparison, categories, payees, largest, trend] = await Promise.all([
      analytics.comparePeriods(userId, ranges.previous, ranges.period),
      analytics.getCategoryBreakdown(userId, { ...ranges.period, ...spent }),
      analytics.getPayeeBreakdown(userId, { ...ranges.period, ...spent }, { limit: 5 }),
      analytics.getTopTransactions(userId, ranges.period, { order: "largest", limit: 5 }),
      analytics.getTrend(userId, ranges.trend, { granularity: "month" }),
    ]);

    return {
      month: ranges.month,
      isCurrent: ranges.isCurrent,
      period: ranges.period,
      summary: comparison.second,
      previous: { ...ranges.previous, ...comparison.first },
      change: comparison.change,
      categories: categories.categories,
      payees: { list: payees.payees, others: payees.others },
      largest: largest.transactions,
      trend: trend.periods.map(({ from, spent: out, received }) => ({ month: from.slice(0, 7), spent: out, received })),
    };
  },
});

export const insightsService = createInsightsService();
