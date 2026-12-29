import { dateOf } from "./format";

/**
 * The add/edit transaction form. A manual transaction can change everything;
 * an imported one (bank email or SMS) only its category and notes. The server
 * enforces this too and refuses any other field even if unchanged, so none is
 * sent. Mirrors the web app's editTransaction.js.
 */

export const isManual = (transaction) => String(transaction?.source || "").toUpperCase() === "MANUAL";

const AMOUNT = /^\d+(\.\d{1,2})?$/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
export const MAX_AMOUNT = 1_000_000_000;
export const MAX_MERCHANT = 200;
export const MAX_NOTES = 1000;

/** A real calendar date, not after `today`. */
const dateError = (value, today) => {
  const match = DATE.exec(value);
  if (!match) return "Enter the date as YYYY-MM-DD.";
  const [, y, m, d] = match.map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return "That date doesn't exist.";
  if (value > today) return "The date can't be in the future.";
  return null;
};

const amountError = (text) => {
  if (!AMOUNT.test(text) || Number(text) <= 0) return "Enter an amount above 0, with at most 2 decimals.";
  if (Number(text) > MAX_AMOUNT) return "That amount is too large.";
  return null;
};

/** Starting values: blank for a new transaction (dated today), else the transaction's. */
export const formFor = (transaction, today) =>
  transaction
    ? {
        manual: isManual(transaction),
        amount: transaction.amount == null ? "" : String(transaction.amount),
        debited: transaction.debited !== false,
        transactionDate: dateOf(transaction),
        merchant: transaction.merchant || "",
        category: transaction.category || "OTHER",
        // true once the user taps a category (even the suggested one, to confirm it)
        categoryChosen: false,
        notes: transaction.notes || "",
      }
    : { manual: true, amount: "", debited: true, transactionDate: today, merchant: "", category: "OTHER", notes: "" };

const checkManualFields = (form, today, errors) => {
  const amountText = String(form.amount).trim();
  const merchant = form.merchant.trim();
  const amountProblem = amountError(amountText);
  const dateProblem = dateError(form.transactionDate.trim(), today);
  if (amountProblem) errors.amount = amountProblem;
  if (dateProblem) errors.transactionDate = dateProblem;
  if (!merchant) errors.merchant = "Enter who it was paid to or received from.";
  else if (merchant.length > MAX_MERCHANT) errors.merchant = `At most ${MAX_MERCHANT} characters.`;
  return { amount: Number(amountText), merchant, transactionDate: form.transactionDate.trim() };
};

const notesOf = (form, errors) => {
  const notes = form.notes.trim();
  if (notes.length > MAX_NOTES) errors.notes = `At most ${MAX_NOTES} characters.`;
  return notes || null;
};

/** POST body for a new manual transaction: { payload, errors }. */
export const createPayload = (form, today) => {
  const errors = {};
  const fields = checkManualFields(form, today, errors);
  const notes = notesOf(form, errors);
  if (Object.keys(errors).length) return { payload: null, errors };
  return { payload: { ...fields, debited: form.debited, category: form.category, notes }, errors };
};

/** PATCH body: only the fields that changed. An empty payload means nothing to save. */
export const editPayload = (original, form, today) => {
  const errors = {};
  const payload = {};
  const notes = notesOf(form, errors);

  // A suggested category the user taps (even unchanged) becomes their choice.
  const confirmsSuggestion = original.categoryAuto === true && form.categoryChosen === true;
  if (form.category !== (original.category || "OTHER") || confirmsSuggestion) payload.category = form.category;
  if (notes !== (original.notes || null)) payload.notes = notes;

  if (isManual(original)) {
    const fields = checkManualFields(form, today, errors);
    if (!errors.amount && fields.amount !== Number(original.amount)) payload.amount = fields.amount;
    if (!errors.transactionDate && fields.transactionDate !== dateOf(original)) payload.transactionDate = fields.transactionDate;
    if (!errors.merchant && fields.merchant !== (original.merchant || "")) payload.merchant = fields.merchant;
    if (form.debited !== (original.debited !== false)) payload.debited = form.debited;
  }

  return { payload: Object.keys(errors).length ? {} : payload, errors };
};

/** Budget form: { payload, errors } for PUT /api/budgets. */
export const budgetPayload = ({ period, category, amount }) => {
  const text = String(amount).trim();
  const problem = amountError(text);
  if (problem) return { payload: null, errors: { amount: problem } };
  return { payload: { period, category: category || null, amount: Number(text) }, errors: {} };
};
