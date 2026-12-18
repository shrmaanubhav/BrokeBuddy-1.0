/**
 * The name BUD uses for a transaction's payee.
 *
 * Order, matching what users see in the web app: their nickname for the UPI ID,
 * then the merchant, then the UPI ID itself, then "Unknown". Gmail-imported
 * transactions have no merchant, so without this they would have no name at all.
 */

export const UNKNOWN_PAYEE = "Unknown";

const clean = (value) => (typeof value === "string" ? value.trim() : "");

/**
 * Turns the { upiId: nickname } map from nickname.service into a lookup keyed
 * by lower-cased UPI ID. Blank nicknames are ignored.
 */
export const buildNicknameLookup = (nicknamesMap = {}) => {
  const lookup = new Map();

  for (const [upiId, nickname] of Object.entries(nicknamesMap)) {
    const key = clean(upiId).toLowerCase();
    const name = clean(nickname);

    if (key && name) {
      lookup.set(key, name);
    }
  }

  return lookup;
};

export const resolveDisplayName = (transaction, nicknameLookup = new Map()) => {
  const upiId = clean(transaction.upiId);

  return (
    (upiId && nicknameLookup.get(upiId.toLowerCase())) ||
    clean(transaction.merchant) ||
    upiId ||
    UNKNOWN_PAYEE
  );
};
