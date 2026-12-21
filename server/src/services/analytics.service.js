import prisma from "../lib/prisma.js";
import { buildNicknameLookup, resolveDisplayName } from "./payee.service.js";
import { getUserNicknamesMap } from "./nickname.service.js";

/*
 * Spending analytics for one user. The database does the summing (Prisma
 * groupBy/aggregate), so results don't depend on how many transactions the
 * user has, and no figure is ever computed by the LLM.
 *
 * Dates are calendar dates ("YYYY-MM-DD", inclusive). Transactions are stored
 * at 00:00 UTC of their Indian calendar date (Gmail sync and the web form
 * both do this), so a calendar date compares directly with transactionDate.
 *
 * A payee is what the user sees on screen: nickname, else merchant, else UPI
 * ID (resolveDisplayName). Two UPI IDs the user nicknamed "Rahul" are one
 * payee. Filters by payee resolve the name to its (merchant, upiId) pairs.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

export const round2 = (value) => Math.round((value + Number.EPSILON) * 100) / 100;

const dayStart = (date) => new Date(`${date}T00:00:00.000Z`);
const isoDay = (date) => new Date(date).toISOString().slice(0, 10);
const addDays = (date, days) => isoDay(dayStart(date).getTime() + days * DAY_MS);

export const daysBetween = (start, end) => Math.round((dayStart(end) - dayStart(start)) / DAY_MS) + 1;

const normalise = (name) => name.trim().toLowerCase().replace(/\s+/g, " ");

/** Edit distance, for typo-tolerant payee lookup ("swigy" -> "Swiggy"). */
const levenshtein = (a, b) => {
  const previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    let diagonal = previous[0];
    previous[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const above = previous[j];
      previous[j] = Math.min(previous[j] + 1, previous[j - 1] + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return previous[b.length];
};

const similarity = (a, b) => 1 - levenshtein(a, b) / Math.max(a.length, b.length, 1);

export const FUZZY_THRESHOLD = 0.75;

/** How well `query` names `payee`: 3 exact, 2 contains, 1 close typo, 0 no. */
export const payeeMatchRank = (query, payee) => {
  const q = normalise(query);
  const p = normalise(payee);
  if (!q || !p) return 0;
  if (q === p) return 3;
  if (p.includes(q) || (q.length >= 4 && q.includes(p))) return 2;

  const words = [p, ...p.split(/[\s@._-]+/).filter(Boolean)];
  return q.length >= 3 && words.some((word) => similarity(q, word) >= FUZZY_THRESHOLD) ? 1 : 0;
};

export const createAnalyticsService = ({ db = prisma, nicknames = { getUserNicknamesMap } } = {}) => {
  const baseWhere = (userId, { startDate, endDate, category, direction } = {}) => {
    const where = { userId };
    if (startDate || endDate) {
      where.transactionDate = {};
      if (startDate) where.transactionDate.gte = dayStart(startDate);
      // Inclusive: everything before the start of the following day.
      if (endDate) where.transactionDate.lt = dayStart(addDays(endDate, 1));
    }
    if (category) where.category = category;
    if (direction) where.debited = direction === "spent";
    return where;
  };

  /** Every payee in `where`, with totals. Groups (merchant, upiId) pairs by display name. */
  const payeeGroups = async (userId, where) => {
    const [groups, nicknameMap] = await Promise.all([
      db.transaction.groupBy({
        by: ["merchant", "upiId", "debited"],
        where,
        _sum: { amount: true },
        _count: { _all: true },
        _max: { transactionDate: true },
      }),
      nicknames.getUserNicknamesMap(userId),
    ]);

    const lookup = buildNicknameLookup(nicknameMap);
    const byName = new Map();

    for (const group of groups) {
      const payee = resolveDisplayName(group, lookup);
      const key = normalise(payee);
      const entry = byName.get(key) ?? {
        payee,
        pairs: new Map(),
        spent: 0,
        received: 0,
        count: 0,
        lastDate: null,
      };

      entry.pairs.set(`${group.merchant}\u0000${group.upiId}`, { merchant: group.merchant, upiId: group.upiId });
      entry[group.debited ? "spent" : "received"] += group._sum.amount ?? 0;
      entry.count += group._count._all;
      const last = group._max.transactionDate;
      if (last && (!entry.lastDate || last > entry.lastDate)) entry.lastDate = last;
      byName.set(key, entry);
    }

    return [...byName.values()].map((entry) => ({
      payee: entry.payee,
      pairs: [...entry.pairs.values()],
      spent: round2(entry.spent),
      received: round2(entry.received),
      count: entry.count,
      lastDate: entry.lastDate ? isoDay(entry.lastDate) : null,
    }));
  };

  /**
   * The where clause for one payee, by exact display name (case-insensitive).
   * null when the user has no payee of that name.
   */
  const payeeWhere = async (userId, payee) => {
    const match = (await payeeGroups(userId, { userId })).find((group) => normalise(group.payee) === normalise(payee));
    if (!match) return null;
    return { OR: match.pairs.map(({ merchant, upiId }) => ({ merchant, upiId })) };
  };

  /** baseWhere plus the payee filter; { where: null } if the payee is unknown. */
  const filteredWhere = async (userId, filters = {}) => {
    const where = baseWhere(userId, filters);
    if (!filters.payee) return { where };

    const payeeFilter = await payeeWhere(userId, filters.payee);
    return { where: payeeFilter ? { ...where, ...payeeFilter } : null };
  };

  const totals = async (where) => {
    const groups = await db.transaction.groupBy({
      by: ["debited"],
      where,
      _sum: { amount: true },
      _count: { _all: true },
    });
    const side = (debited) => groups.find((group) => group.debited === debited);
    const spent = round2(side(true)?._sum.amount ?? 0);
    const received = round2(side(false)?._sum.amount ?? 0);

    return {
      spent,
      received,
      net: round2(received - spent),
      spentCount: side(true)?._count._all ?? 0,
      receivedCount: side(false)?._count._all ?? 0,
    };
  };

  return {
    /** Payees whose name matches `name`, best match first. */
    async findPayees(userId, name, { limit = 10 } = {}) {
      const ranked = (await payeeGroups(userId, { userId }))
        .map((group) => ({ group, rank: payeeMatchRank(name, group.payee) }))
        .filter(({ rank }) => rank > 0)
        .sort((a, b) => b.rank - a.rank || b.group.count - a.group.count);

      return {
        matches: ranked.slice(0, limit).map(({ group, rank }) => ({
          payee: group.payee,
          match: rank === 3 ? "exact" : rank === 2 ? "partial" : "similar",
          transactions: group.count,
          spent: group.spent,
          received: group.received,
          lastDate: group.lastDate,
        })),
        more: Math.max(0, ranked.length - limit),
      };
    },

    /** Totals for a period, optionally for one category and/or payee. */
    async getSummary(userId, filters = {}) {
      const { where } = await filteredWhere(userId, filters);
      if (!where) return { payeeFound: false };

      const result = await totals(where);
      if (filters.startDate && filters.endDate) {
        result.days = daysBetween(filters.startDate, filters.endDate);
        result.averageSpentPerDay = round2(result.spent / result.days);
      }
      return result;
    },

    /** Amount per category, largest first, with each category's share. */
    async getCategoryBreakdown(userId, filters = {}) {
      const { where } = await filteredWhere(userId, filters);
      if (!where) return { payeeFound: false };

      const groups = await db.transaction.groupBy({
        by: ["category"],
        where,
        _sum: { amount: true },
        _count: { _all: true },
      });
      const total = round2(groups.reduce((sum, group) => sum + (group._sum.amount ?? 0), 0));

      return {
        total,
        categories: groups
          .map((group) => ({
            category: group.category,
            amount: round2(group._sum.amount ?? 0),
            transactions: group._count._all,
            share: total ? round2(((group._sum.amount ?? 0) / total) * 100) : 0,
          }))
          .sort((a, b) => b.amount - a.amount),
      };
    },

    /** Payees ranked by amount for a period ("who did I spend most on?"). */
    async getPayeeBreakdown(userId, filters = {}, { limit = 10 } = {}) {
      const direction = filters.direction ?? "spent";
      const groups = (await payeeGroups(userId, baseWhere(userId, { ...filters, direction })))
        .map((group) => ({ payee: group.payee, amount: group[direction], transactions: group.count }))
        .sort((a, b) => b.amount - a.amount);
      const total = round2(groups.reduce((sum, group) => sum + group.amount, 0));
      const rest = groups.slice(limit);

      return {
        direction,
        total,
        payees: groups.slice(0, limit).map((group) => ({ ...group, share: total ? round2((group.amount / total) * 100) : 0 })),
        others: { payees: rest.length, amount: round2(rest.reduce((sum, group) => sum + group.amount, 0)) },
      };
    },

    /**
     * The user's transactions matching filters (period, category, payee,
     * direction), newest first, at most `limit` plus the full count.
     */
    async findTransactions(userId, filters = {}, { limit = 100 } = {}) {
      const { where } = await filteredWhere(userId, filters);
      if (!where) return { payeeFound: false };

      const [count, rows] = await Promise.all([
        db.transaction.count({ where }),
        db.transaction.findMany({ where, orderBy: [{ transactionDate: "desc" }, { id: "asc" }], take: limit }),
      ]);
      return { count, rows };
    },

    /** Largest (or smallest) transactions. */
    async getTopTransactions(userId, filters = {}, { order = "largest", limit = 5 } = {}) {
      const { where } = await filteredWhere(userId, { direction: "spent", ...filters });
      if (!where) return { payeeFound: false };

      const [rows, nicknameMap] = await Promise.all([
        db.transaction.findMany({
          where,
          orderBy: [{ amount: order === "largest" ? "desc" : "asc" }, { transactionDate: "desc" }],
          take: limit,
        }),
        nicknames.getUserNicknamesMap(userId),
      ]);
      const lookup = buildNicknameLookup(nicknameMap);

      return {
        transactions: rows.map((tx) => ({
          id: tx.id,
          date: isoDay(tx.transactionDate),
          amount: tx.amount,
          direction: tx.debited ? "spent" : "received",
          category: tx.category,
          payee: resolveDisplayName(tx, lookup),
        })),
      };
    },

    /** Totals for two periods and the change from the first to the second. */
    async comparePeriods(userId, first, second, filters = {}) {
      const [a, b] = await Promise.all([
        this.getSummary(userId, { ...filters, ...first }),
        this.getSummary(userId, { ...filters, ...second }),
      ]);
      if (a.payeeFound === false) return { payeeFound: false };

      const change = (key) => ({
        amount: round2(b[key] - a[key]),
        percent: a[key] ? round2(((b[key] - a[key]) / a[key]) * 100) : null,
      });

      return { first: a, second: b, change: { spent: change("spent"), received: change("received") } };
    },

    /**
     * Spent and received per day, week (Monday start) or month, with empty
     * periods filled in. Weeks and months are cut to the requested range.
     */
    async getTrend(userId, filters, { granularity }) {
      const { where } = await filteredWhere(userId, filters);
      if (!where) return { payeeFound: false };

      const groups = await db.transaction.groupBy({
        by: ["transactionDate", "debited"],
        where,
        _sum: { amount: true },
      });

      const bucketStart = (day) => {
        const date = dayStart(day);
        if (granularity === "month") return `${day.slice(0, 7)}-01`;
        if (granularity === "week") return addDays(day, -((date.getUTCDay() + 6) % 7));
        return day;
      };
      const nextBucket = (start) => {
        if (granularity === "day") return addDays(start, 1);
        if (granularity === "week") return addDays(start, 7);
        const date = dayStart(start);
        return isoDay(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1));
      };

      const buckets = new Map();
      for (let start = bucketStart(filters.startDate); start <= filters.endDate; start = nextBucket(start)) {
        const from = start < filters.startDate ? filters.startDate : start;
        const lastDay = addDays(nextBucket(start), -1);
        buckets.set(start, { from, to: lastDay > filters.endDate ? filters.endDate : lastDay, spent: 0, received: 0 });
      }

      for (const group of groups) {
        const bucket = buckets.get(bucketStart(isoDay(group.transactionDate)));
        if (bucket) bucket[group.debited ? "spent" : "received"] += group._sum.amount ?? 0;
      }

      return {
        granularity,
        periods: [...buckets.values()].map((bucket) => ({
          ...bucket,
          spent: round2(bucket.spent),
          received: round2(bucket.received),
        })),
      };
    },
  };
};

/** Number of trend periods a range produces, to refuse huge requests up front. */
export const trendPeriodCount = (startDate, endDate, granularity) => {
  if (granularity === "day") return daysBetween(startDate, endDate);
  if (granularity === "week") {
    const monday = (day) => addDays(day, -((dayStart(day).getUTCDay() + 6) % 7));
    return (daysBetween(monday(startDate), monday(endDate)) - 1) / 7 + 1;
  }
  const [sy, sm] = startDate.split("-").map(Number);
  const [ey, em] = endDate.split("-").map(Number);
  return (ey - sy) * 12 + (em - sm) + 1;
};

export const analyticsService = createAnalyticsService();
