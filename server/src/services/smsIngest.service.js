import { TransactionSource } from "@prisma/client";

import prisma from "../lib/prisma.js";
import { createCategorySuggester } from "./categorySuggest.service.js";
import { ValidationError, parseIsoDate, validateTransactionInput } from "./transaction.validation.js";

/**
 * Bank SMS from the user's Android phone. The phone reads and parses the
 * message; only these fields arrive here, never the message text:
 *
 *   { reference, amount, debited, date: "YYYY-MM-DD", merchant?, upiId? }
 *
 * - `reference` is the bank's reference from the SMS (UPI RRN or transaction
 *   ref), or an id the app derives when the SMS has none. With the existing
 *   @@unique([userId, source, upiReference]) it makes re-sending harmless.
 * - Rows are like Gmail imports: only category and notes can change, and they
 *   can't be deleted one by one (they'd come back). The user can delete all
 *   SMS data at once, e.g. when turning SMS reading off.
 */

export const SMS_LIMITS = {
  maxBatch: 200,
  maxReference: 64,
  maxAgeDays: 730,
};

const REFERENCE = /^[A-Za-z0-9._:-]+$/;
const DAY_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;
const IST_OFFSET_MS = 330 * 60 * 1000;

/** Today's date in India as UTC midnight, the way transaction dates are stored. */
const istToday = (now) => {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  return Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate());
};

/**
 * One SMS item -> { row } ready for Prisma, or { errors } (field -> problem).
 * Category and notes are never taken from the phone: they're the user's (the
 * server may suggest a category, see categorySuggest.service.js).
 */
export const toSmsTransaction = (item, userId, now = new Date()) => {
  if (item === null || typeof item !== "object" || Array.isArray(item)) {
    return { errors: { item: "Expected an object." } };
  }

  const errors = {};
  let fields = {};

  try {
    fields = validateTransactionInput({
      amount: item.amount,
      debited: item.debited,
      transactionDate: item.date,
      merchant: item.merchant ?? null,
      upiId: item.upiId ?? null,
    });
  } catch (error) {
    if (!(error instanceof ValidationError)) throw error;
    Object.assign(errors, error.fields);
    if (errors.transactionDate) {
      errors.date = errors.transactionDate;
      delete errors.transactionDate;
    }
  }

  const reference = typeof item.reference === "string" ? item.reference.trim() : "";
  if (!reference || reference.length > SMS_LIMITS.maxReference || !REFERENCE.test(reference)) {
    errors.reference = `Reference must be 1-${SMS_LIMITS.maxReference} letters, digits or . _ : -`;
  }

  if (!errors.date) {
    if (typeof item.date !== "string" || !DAY_ONLY.test(item.date.trim())) {
      errors.date = "Date must be YYYY-MM-DD (the day in India).";
    } else {
      // Parsed here too: `fields` is empty when another field failed.
      const day = parseIsoDate(item.date).getTime();
      const today = istToday(now);
      if (day > today) errors.date = "Date can't be in the future.";
      else if (day < today - SMS_LIMITS.maxAgeDays * DAY_MS) errors.date = `Date must be within the last ${SMS_LIMITS.maxAgeDays} days.`;
    }
  }

  if (Object.keys(errors).length > 0) return { errors };

  return {
    row: {
      userId,
      source: TransactionSource.SMS,
      upiReference: reference,
      amount: fields.amount,
      debited: fields.debited,
      transactionDate: fields.transactionDate,
      merchant: fields.merchant,
      upiId: fields.upiId,
    },
  };
};

export const createSmsIngestService = ({ db = prisma, now = () => new Date(), categories = createCategorySuggester({ db }) } = {}) => ({
  /**
   * Store a batch. Returns which references are safely on the server
   * (`accepted`: new or already there), which were new (`inserted`), and
   * which were refused with why (`rejected`), so the app can clear its queue.
   */
  async ingest(userId, items) {
    const time = now();
    const rows = [];
    const rejected = [];

    items.forEach((item, index) => {
      const { row, errors } = toSmsTransaction(item, userId, time);
      if (row) rows.push(row);
      else rejected.push({ index, reference: typeof item?.reference === "string" ? item.reference.slice(0, SMS_LIMITS.maxReference) : null, errors });
    });

    let inserted = 0;
    if (rows.length > 0) {
      const data = await categories.suggest(userId, rows);
      const result = await db.transaction.createMany({ data, skipDuplicates: true });
      inserted = result.count ?? 0;
    }

    const accepted = [...new Set(rows.map((row) => row.upiReference))];
    return { inserted, duplicates: rows.length - inserted, accepted, rejected };
  },

  /** For the app's settings screen and to resume a history import. */
  async summary(userId) {
    const result = await db.transaction.aggregate({
      where: { userId, source: TransactionSource.SMS },
      _count: { _all: true },
      _min: { transactionDate: true },
      _max: { transactionDate: true },
    });

    const day = (date) => (date ? date.toISOString().slice(0, 10) : null);
    return {
      count: result._count._all,
      firstDate: day(result._min.transactionDate),
      lastDate: day(result._max.transactionDate),
    };
  },

  /** Turning SMS off: delete every SMS-imported transaction of this user. */
  async removeAll(userId) {
    const { count } = await db.transaction.deleteMany({ where: { userId, source: TransactionSource.SMS } });
    return { deleted: count };
  },
});

export const smsIngestService = createSmsIngestService();
