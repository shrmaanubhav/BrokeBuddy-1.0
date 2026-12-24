/**
 * SMS sender headers (the "SBIUPI" in "VM-SBIUPI-S") whose messages the app
 * may read. The native module returns only messages from these; everything
 * else in the inbox is skipped before it reaches JavaScript.
 *
 * Union Bank: real messages come as JK-UNIONB-S, JD-UNIONB-S, JM-UNIONB-S and
 * so on (the prefix varies by operator). The other Union Bank headers are
 * kept in case some alerts come from them.
 * SBI: provisional, not yet checked against real messages.
 */
export const BANK_SENDERS = {
  SBI: ["SBIINB", "SBIUPI", "SBIPSG", "SBIBNK", "ATMSBI", "CBSSBI"],
  UBI: ["UNIONB", "UNION", "UNIONBK", "UBINET", "UBIBNK", "UBOIMB"],
};

export const BANK_NAMES = { SBI: "State Bank of India", UBI: "Union Bank of India" };

export const ALL_SENDERS = Object.values(BANK_SENDERS).flat();

/** "SBI", "UBI" or null for a sender header. */
export const bankOf = (sender) => {
  const header = String(sender || "").toUpperCase();
  return Object.keys(BANK_SENDERS).find((bank) => BANK_SENDERS[bank].includes(header)) ?? null;
};
