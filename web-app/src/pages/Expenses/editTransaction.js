/**
 * The Edit dialog on Expenses. A manual transaction can change everything;
 * an email-imported one only its category and notes (the server enforces this
 * too, and refuses any other field even if unchanged, so none is sent).
 */

export const isManual = (transaction) => String(transaction?.source || "").toUpperCase() === "MANUAL";

/** Calendar date of a stored transaction (saved at 00:00 UTC of its Indian date). */
export const dateOf = (transaction) => String(transaction?.transactionDate || "").slice(0, 10);

/** The dialog's starting values. */
export const editFormFor = (transaction) => ({
  id: transaction.id,
  manual: isManual(transaction),
  category: transaction.category || "OTHER",
  notes: transaction.notes || "",
  amount: transaction.amount === undefined || transaction.amount === null ? "" : String(transaction.amount),
  debited: transaction.debited !== false,
  transactionDate: dateOf(transaction),
  merchant: transaction.merchant || "",
});

const AMOUNT = /^\d+(\.\d{1,2})?$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * What to PATCH: only fields that changed. Returns { payload, errors }; an
 * empty payload means nothing to save.
 */
export const editPayload = (original, form) => {
  const errors = {};
  const payload = {};
  const notes = form.notes.trim() || null;

  if (form.category !== (original.category || "OTHER")) payload.category = form.category;
  if (notes !== (original.notes || null)) payload.notes = notes;
  if (!isManual(original)) return { payload, errors };

  const amountText = String(form.amount).trim();
  if (!AMOUNT.test(amountText) || Number(amountText) <= 0) {
    errors.amount = "Enter an amount above 0, with at most 2 decimals.";
  } else if (Number(amountText) !== Number(original.amount)) {
    payload.amount = Number(amountText);
  }

  if (!DATE.test(form.transactionDate)) errors.transactionDate = "Pick a date.";
  else if (form.transactionDate !== dateOf(original)) payload.transactionDate = form.transactionDate;

  const merchant = form.merchant.trim();
  if (!merchant) errors.merchant = "Enter who it was paid to or received from.";
  else if (merchant !== (original.merchant || "")) payload.merchant = merchant;

  if (form.debited !== (original.debited !== false)) payload.debited = form.debited;

  return { payload: Object.keys(errors).length ? {} : payload, errors };
};
