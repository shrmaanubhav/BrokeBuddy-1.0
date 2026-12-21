/**
 * Confirmation cards for changes BUD proposes (e.g. adding a transaction).
 *
 * BUD only prepares a change; the server carries it out when the user
 * presses Confirm. The card's state lives on the bot message, so the
 * floating and full-page BUD (which share messages) show the same card.
 */

export const ACTION_STATES = Object.freeze({
  PENDING: "pending",
  WORKING: "working",
  DONE: "done",
  CANCELLED: "cancelled",
  CLOSED: "closed", // expired, already handled, or failed
});

/** The card for a new answer, or nothing. */
export const actionFromAnswer = (data) =>
  data?.pendingAction?.id ? { ...data.pendingAction, state: ACTION_STATES.PENDING } : undefined;

/**
 * After Confirm/Cancel: the card's new state and the message to add to the
 * chat. Messages come from the server, which reports what really happened.
 */
export const actionOutcome = (method, { data, error } = {}) => {
  if (data) {
    return {
      state: method === "confirm" ? ACTION_STATES.DONE : ACTION_STATES.CANCELLED,
      note: data.message,
      changed: method === "confirm",
    };
  }

  const response = error?.response;
  if (!response) {
    // Offline: we don't know if it went through, so let the user try again.
    return { state: ACTION_STATES.PENDING, note: "Can't reach BrokeBuddy right now. Please try again.", changed: false };
  }
  return {
    state: ACTION_STATES.CLOSED,
    note: response.data?.message || "That change couldn't be made. Nothing was changed.",
    changed: false,
  };
};

/** The card's heading and Confirm label for each kind of change. */
const KIND_TEXT = {
  CREATE_TRANSACTION: { title: "Add transaction", confirm: "Add", danger: false },
  UPDATE_TRANSACTION: { title: "Change", confirm: "Save change", danger: false },
  DELETE_TRANSACTION: { title: "Delete transaction", confirm: "Delete", danger: true },
};
export const kindText = (kind) => KIND_TEXT[kind] ?? { title: "Confirm change", confirm: "Confirm", danger: false };

/** "9 min left", "45 s left", or null once expired. */
export const timeLeft = (expiresAt, now = Date.now()) => {
  const ms = new Date(expiresAt).getTime() - now;
  if (!(ms > 0)) return null;
  return ms >= 60_000 ? `${Math.ceil(ms / 60_000)} min left` : `${Math.ceil(ms / 1000)} s left`;
};

/** Lets other pages (e.g. Expenses) reload after BUD changed something. */
export const TRANSACTIONS_CHANGED_EVENT = "brokebuddy:transactions-changed";

// The Expenses page caches transactions for 30 minutes (see Expenses.jsx).
const TRANSACTION_CACHE_KEYS = ["transactions_cache", "transactions_time"];

/** After a confirmed change: drop cached transactions and tell open pages. */
export const announceTransactionsChanged = (win = globalThis.window) => {
  if (!win) return;
  try {
    TRANSACTION_CACHE_KEYS.forEach((key) => win.localStorage?.removeItem(key));
  } catch {
    // Storage may be unavailable (private mode); the event still refreshes.
  }
  win.dispatchEvent(new win.CustomEvent(TRANSACTIONS_CHANGED_EVENT));
};
