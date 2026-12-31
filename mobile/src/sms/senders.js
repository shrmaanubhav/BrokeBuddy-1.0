/**
 * SMS sender headers (the "SBIUPI" in "VM-SBIUPI-S") whose messages the app
 * may read. The native module returns only messages from these; everything
 * else in the inbox is skipped before it reaches JavaScript.
 *
 * Union Bank: real messages come as JK-UNIONB-S, JD-UNIONB-S, JM-UNIONB-S and
 * so on (the prefix varies by operator). The other Union Bank headers are
 * kept in case some alerts come from them.
 * slice (credit card): real messages come from SLCBNK.
 * SBI: provisional, not yet checked against real messages.
 * Canara Bank: message formats checked against real messages; the headers are
 * provisional (CANBNK is the one usually seen), not yet confirmed.
 */
export const BANK_SENDERS = {
  SBI: ["SBIINB", "SBIUPI", "SBIPSG", "SBIBNK", "ATMSBI", "CBSSBI"],
  UBI: ["UNIONB", "UNION", "UNIONBK", "UBINET", "UBIBNK", "UBOIMB"],
  SLICE: ["SLCBNK"],
  CANARA: ["CANBNK", "CANARA", "CNRBNK"],
};

export const BANK_NAMES = { SBI: "State Bank of India", UBI: "Union Bank of India", SLICE: "slice", CANARA: "Canara Bank" };

/** Credit cards: only spends count; their credits are bill repayments, not income. */
export const CARD_ISSUERS = ["SLICE"];

/** "State Bank of India, Union Bank of India, slice and Canara Bank" */
export const bankList = () => {
  const names = Object.values(BANK_NAMES);
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0];
};

export const ALL_SENDERS = Object.values(BANK_SENDERS).flat();

/** "SBI", "UBI" or null for a sender header. */
export const bankOf = (sender) => {
  const header = String(sender || "").toUpperCase();
  return Object.keys(BANK_SENDERS).find((bank) => BANK_SENDERS[bank].includes(header)) ?? null;
};
