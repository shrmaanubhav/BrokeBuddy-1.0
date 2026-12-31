/**
 * The banks whose SMS the app reads, by sender header: the "SBIUPI" in
 * "VM-SBIUPI-S". The operator/circle prefix ("VM-") and the type suffix
 * ("-S", "-T") vary by phone; the header doesn't. The native module returns
 * only messages from these headers; everything else in the inbox is skipped
 * before it reaches JavaScript.
 *
 * Each bank: { name, headers, card? (a credit card issuer: only spends count),
 * checked? (headers seen on real messages) }. The key is part of every stored
 * reference ("SBI:600000000123"), so it never changes once a bank is added.
 *
 * Headers that aren't `checked` come from public bank SMS parsers and corpora,
 * not yet from a real message. Every variant seen there is listed, as long as it
 * is a 6-character DLT header that is clearly this bank's own (never a generic
 * word like "INDIAN", a lender, a wallet or an app): an extra header can only
 * add this bank's messages, never anyone else's.
 */
export const BANKS = {
  SBI: { name: "State Bank of India", headers: ["SBIINB", "SBIUPI", "SBIPSG", "SBIBNK", "SBIBK", "ATMSBI", "CBSSBI"] },
  // JK-UNIONB-S, JD-UNIONB-S, JM-UNIONB-S… on real messages; the others in case some alerts come from them.
  UBI: { name: "Union Bank of India", headers: ["UNIONB", "UNION", "UNIONBK", "UBINET", "UBIBNK", "UBOIMB"], checked: true },
  SLICE: { name: "slice", headers: ["SLCBNK"], card: true, checked: true },
  CANARA: { name: "Canara Bank", headers: ["CANBNK", "CANARA", "CNRBNK", "CAANBK"] },
  // JD-HDFCBK-S, reported with its message formats by a user (XPENC issue #165).
  HDFC: { name: "HDFC Bank", headers: ["HDFCBK", "HDFCBN"], checked: true },
  ICICI: { name: "ICICI Bank", headers: ["ICICIB", "ICICIT", "ICICIO", "ICBANK"] },
  AXIS: { name: "Axis Bank", headers: ["AXISBK", "AXISMR"] },
  KOTAK: { name: "Kotak Mahindra Bank", headers: ["KOTAKB", "KOTAKM"] },
  PNB: { name: "Punjab National Bank", headers: ["PNBSMS", "PNBBNK", "PNBINB"] },
  BOB: { name: "Bank of Baroda", headers: ["BOBTXN", "BOBSMS", "BOBIBK"] },
  BOI: { name: "Bank of India", headers: ["BOIIND", "BOIBNK", "BOISMS"] },
  INDIAN: { name: "Indian Bank", headers: ["INDBNK"] },
  IDFC: { name: "IDFC FIRST Bank", headers: ["IDFCFB", "IDFCBK"] },
  INDUSIND: { name: "IndusInd Bank", headers: ["INDUSB"] },
  YES: { name: "Yes Bank", headers: ["YESBNK", "YESBOS"] },
  // AX-FEDBNK-S / VM-FEDBNK-S, reported with its message formats by a user (XPENC issue #211).
  FEDERAL: { name: "Federal Bank", headers: ["FEDBNK"], checked: true },
  IPPB: { name: "India Post Payments Bank", headers: ["IPPBNK", "IPPB"] },
  AU: { name: "AU Small Finance Bank", headers: ["AUBANK"] },
  UCO: { name: "UCO Bank", headers: ["UCOBNK"] },
  SBICARD: { name: "SBI Card", headers: ["SBICRD"], card: true },
  BOBCARD: { name: "BOBCARD", headers: ["BOBCRD"], card: true },
};

export const BANK_SENDERS = Object.fromEntries(Object.entries(BANKS).map(([key, bank]) => [key, bank.headers]));
export const BANK_NAMES = Object.fromEntries(Object.entries(BANKS).map(([key, bank]) => [key, bank.name]));

/** Credit cards: only spends count; their credits are bill repayments, not income. */
export const CARD_ISSUERS = Object.keys(BANKS).filter((key) => BANKS[key].card);

/** "State Bank of India, Union Bank of India, … and BOBCARD" */
export const bankList = () => {
  const names = Object.values(BANK_NAMES);
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0];
};

export const ALL_SENDERS = Object.values(BANK_SENDERS).flat();

const BANK_BY_HEADER = new Map(Object.entries(BANK_SENDERS).flatMap(([bank, headers]) => headers.map((header) => [header, bank])));

/** "SBI", "UBI", "HDFC"… or null for a sender header. */
export const bankOf = (sender) => BANK_BY_HEADER.get(String(sender || "").toUpperCase()) ?? null;
