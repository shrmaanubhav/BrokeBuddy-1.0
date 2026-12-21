import { ExpenseCategory, TransactionSource } from "@prisma/client";

/**
 * Input rules for transactions. Used by transaction.service.js, so every caller
 * (the web app today, BUD's tools later) gets the same checks before anything
 * reaches Prisma.
 */

export class ValidationError extends Error {
  /** @param {Record<string, string>} fields - field name -> problem */
  constructor(fields) {
    super("VALIDATION_ERROR");
    this.name = "ValidationError";
    this.fields = fields;
  }
}

export const LIMITS = {
  maxAmount: 1_000_000_000, // ₹100 crore: a sanity cap, not a business rule
  merchant: 200,
  notes: 1000,
  upiId: 100,
  searchQuery: 200,
};

const CATEGORIES = Object.values(ExpenseCategory);
const SOURCES = Object.values(TransactionSource);

// YYYY-MM-DD, optionally with a time and timezone (ISO 8601).
const ISO_DATE =
  /^(\d{4})-(\d{2})-(\d{2})(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})?)?$/;
const NUMERIC_STRING = /^\d+(?:\.\d+)?$/;

const isPresent = (value) => value !== undefined;
const isBlankString = (value) => typeof value === "string" && value.trim() === "";

/**
 * ISO date or date-time -> Date, or null. Rejects impossible dates such as
 * 2026-02-31, which `new Date()` would quietly turn into 3 March.
 */
export const parseIsoDate = (value) => {
  if (typeof value !== "string") return null;

  const match = value.trim().match(ISO_DATE);
  if (!match) return null;

  const [, year, month, day] = match.map(Number);
  const calendarDay = new Date(Date.UTC(year, month - 1, day));

  if (
    calendarDay.getUTCFullYear() !== year ||
    calendarDay.getUTCMonth() !== month - 1 ||
    calendarDay.getUTCDate() !== day
  ) {
    return null;
  }

  const date = new Date(value.trim());
  return Number.isNaN(date.getTime()) ? null : date;
};

/** Number or numeric string -> positive amount with at most 2 decimals, or null. */
export const parseAmount = (value) => {
  let amount;

  if (typeof value === "number") {
    amount = value;
  } else if (typeof value === "string" && NUMERIC_STRING.test(value.trim())) {
    amount = Number(value.trim());
  } else {
    return null;
  }

  if (!Number.isFinite(amount) || amount <= 0 || amount > LIMITS.maxAmount) {
    return null;
  }

  // Tolerance: 0.29 * 100 is 28.999999999999996 in floating point.
  const cents = amount * 100;
  if (Math.abs(cents - Math.round(cents)) > 1e-6) {
    return null;
  }

  return amount;
};

/**
 * Optional text field: null/blank -> null, otherwise a trimmed string within
 * `maxLength`. Returns { value } or { error }.
 */
const parseOptionalText = (value, label, maxLength) => {
  if (value === null || isBlankString(value)) {
    return { value: null };
  }

  if (typeof value !== "string") {
    return { error: `${label} must be text.` };
  }

  const trimmed = value.trim();

  if (trimmed.length > maxLength) {
    return { error: `${label} must be at most ${maxLength} characters.` };
  }

  return { value: trimmed };
};

/**
 * Validate and normalise transaction input.
 *
 * - Create (`partial: false`): amount, debited and transactionDate are
 *   required; category defaults to OTHER; text fields default to null.
 * - Update (`partial: true`): only fields that are present are checked and
 *   returned; text fields may be cleared with null or "".
 *
 * Unknown fields (e.g. `source`, which the web app sends) are ignored.
 * Throws ValidationError listing every problem.
 */
export const validateTransactionInput = (data, { partial = false } = {}) => {
  if (data === null || typeof data !== "object" || Array.isArray(data)) {
    throw new ValidationError({ body: "Expected an object with transaction details." });
  }

  const errors = {};
  const result = {};

  if (isPresent(data.amount)) {
    const amount = parseAmount(data.amount);
    if (amount === null) {
      errors.amount = `Amount must be a number greater than 0 with at most 2 decimals (up to ${LIMITS.maxAmount}).`;
    } else {
      result.amount = amount;
    }
  } else if (!partial) {
    errors.amount = "Amount is required.";
  }

  if (isPresent(data.debited)) {
    if (typeof data.debited !== "boolean") {
      errors.debited = "Debited must be true or false.";
    } else {
      result.debited = data.debited;
    }
  } else if (!partial) {
    errors.debited = "Debited is required.";
  }

  if (isPresent(data.transactionDate)) {
    const date = parseIsoDate(data.transactionDate);
    if (date === null) {
      errors.transactionDate = "Date must be a valid date in YYYY-MM-DD format.";
    } else {
      result.transactionDate = date;
    }
  } else if (!partial) {
    errors.transactionDate = "Date is required.";
  }

  if (isPresent(data.category)) {
    if (!CATEGORIES.includes(data.category)) {
      errors.category = `Category must be one of: ${CATEGORIES.join(", ")}.`;
    } else {
      result.category = data.category;
    }
  } else if (!partial) {
    result.category = ExpenseCategory.OTHER;
  }

  for (const [field, label, maxLength] of [
    ["merchant", "Merchant", LIMITS.merchant],
    ["notes", "Notes", LIMITS.notes],
    ["upiId", "UPI ID", LIMITS.upiId],
  ]) {
    if (isPresent(data[field])) {
      const parsed = parseOptionalText(data[field], label, maxLength);
      if (parsed.error) {
        errors[field] = parsed.error;
      } else {
        result[field] =
          field === "upiId" && parsed.value ? parsed.value.toLowerCase() : parsed.value;
      }
    } else if (!partial) {
      result[field] = null;
    }
  }

  if (Object.keys(errors).length > 0) {
    throw new ValidationError(errors);
  }

  return result;
};

/**
 * Validate search filters from the query string. Missing or empty values mean
 * "no filter" (the web app sends `startDate=` when the field is blank).
 * Returns only the filters that were given, normalised.
 */
export const validateSearchFilters = (filters = {}) => {
  const errors = {};
  const result = {};
  const given = (key) => isPresent(filters[key]) && filters[key] !== null && !isBlankString(filters[key]);

  for (const key of ["startDate", "endDate"]) {
    if (given(key)) {
      const date = parseIsoDate(filters[key]);
      if (date === null) {
        errors[key] = "Must be a valid date in YYYY-MM-DD format.";
      } else {
        result[key] = date;
      }
    }
  }

  if (given("category")) {
    if (!CATEGORIES.includes(filters.category)) {
      errors.category = `Category must be one of: ${CATEGORIES.join(", ")}.`;
    } else {
      result.category = filters.category;
    }
  }

  if (given("source")) {
    if (!SOURCES.includes(filters.source)) {
      errors.source = `Source must be one of: ${SOURCES.join(", ")}.`;
    } else {
      result.source = filters.source;
    }
  }

  if (given("debited")) {
    if (filters.debited === true || filters.debited === "true") {
      result.debited = true;
    } else if (filters.debited === false || filters.debited === "false") {
      result.debited = false;
    } else {
      errors.debited = "Debited must be true or false.";
    }
  }

  if (given("query")) {
    if (typeof filters.query !== "string") {
      errors.query = "Search text must be a single value.";
    } else if (filters.query.trim().length > LIMITS.searchQuery) {
      errors.query = `Search text must be at most ${LIMITS.searchQuery} characters.`;
    } else {
      result.query = filters.query.trim();
    }
  }

  if (Object.keys(errors).length > 0) {
    throw new ValidationError(errors);
  }

  return result;
};
