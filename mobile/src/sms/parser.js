import { CARD_ISSUERS, bankOf } from "./senders";

/**
 * Turns one bank SMS into the fields the server stores, or null.
 *
 *   { reference, amount, debited, date: "YYYY-MM-DD", merchant?, upiId? }
 *
 * Deliberately strict: a message is skipped unless it clearly reports money
 * that already moved (an amount and "debited"/"credited" or similar). OTPs,
 * failed or declined payments, requests, reminders and balance alerts are
 * skipped. The date is the day the SMS arrived, in India.
 *
 * Union Bank, slice and Canara Bank patterns are checked against real
 * messages; SBI ones are still provisional. The message text itself is never
 * returned.
 *
 * A credit that names no sender, UPI ID or channel is "Bank transfer".
 *
 * Credit cards: only spends are imported. A card's credits are bill payments,
 * and a bank debit that pays the card bill is skipped too, so a purchase isn't
 * counted twice (once as the card spend, again inside the bill).
 */

const IST_OFFSET_MS = 330 * 60 * 1000;
const MAX_REFERENCE = 64;

// Safety footers ("Never Share PIN/OTP", "Do not share your OTP") are removed
// before anything else, so the word OTP in them doesn't make a payment look
// like an OTP message.
const SAFETY_FOOTER = /\b(?:never|do not|don't|dont|pls do not|please do not)\s+share\b[^.]*/gi;

// Adverts banks sometimes send as service messages: "Personal Loan up to Rs 10 lakh credited…",
// "Loan Approved! Rs.20,000 credited instantly Get now- http…".
const ADVERT = /\b(?:up\s*to|upto)\s+(?:rs\.?|inr|₹)|\bloan (?:is )?approved\b|\bpre-?approved\b|\bget (?:now|instant|a personal|an? instant)\b|\bapply now\b|\bclick (?:here|to)\b|\btap to\b|\bconvert\s+(?:rs\.?|inr|₹)|\bcoupon\b|\bshop now\b|\bworth\s+(?:rs\.?|inr|₹)/i;

const SKIP =
  /\b(otp|one[- ]time password|verification code|will be (?:auto[- ]?)?debited|to be (?:auto[- ]?)?debited|is due|due on|collect request|has requested|requested money|declined|failed|unsuccessful|reversed|reversal|not processed|insufficient|mandate|this month|spend analysis|statement)\b/i;

// "Dr" / "Cr": Union Bank's short form ("A/c*1111 Dr Rs840.50"). "Debit": SBI's "has a
// debit by transfer of Rs…", Axis's "Debit INR 500.00 A/c…". "Debit Card" alone ("Thank you
// for using your Debit Card … for INR 749") counts only when nothing else says which way:
// "Refund to your Debit Card … credited" is money in.
const DEBIT = /\b(debited|debit(?! card)|withdrawn|spent|paid|paying|sent|purchase|trf to|transferred to|dr)\b/i;
const DEBIT_CARD = /\bdebit card\b/i;
const CREDIT = /\b(credited|received|deposited|cr)\b/i;

// "8500.00", "1,500.50", "1,00,000": digits, optional comma groups, optional paise.
const NUMBER = "(\\d+(?:,\\d{2,3})*(?:\\.\\d+)?)";
// "debited by 500.0", "Debited for Rs:500.00", "credited with INR 1,200"
const BOUND_AMOUNT = new RegExp(`\\b(?:debited|credited|withdrawn|spent|paid|sent|received)\\s+(?:by|with|for|of)?\\s*(?:rs\\.?|inr|₹)?\\s*:?\\s*${NUMBER}`, "i");
const CURRENCY_AMOUNT = new RegExp(`(?:rs\\.?|inr|₹)\\s*:?\\s*${NUMBER}`, "gi");
const BALANCE_BEFORE = /(bal|balance|limit|avl|available)\W*$/i;

// Union Bank debits name the channel and then the reference: "by MB 600000000101".
const CHANNEL_REFERENCE = /\bby\s+(?:mb|ib|mob\s*bk|upi|imps|neft|rtgs|pos|atm)\s+(\d{8,20})\b/i;

// "UPI: 600000000123" (Canara Bank), "(UPI 600000000123)" (HDFC): the 12-digit UPI reference.
// "by UPI txn 123456789012" too.
const UPI_NUMBER = /\bupi\s*(?:txn\s*)?[:.-]?\s*(\d{12})\b/i;

const REFERENCE =
  /\b(?:upi\s*ref(?:erence)?(?:\s*no)?|ref(?:erence)?\s*(?:no|number|num|id)?|rrn|utr(?:\s*no)?|txn\s*(?:id|no)|transaction\s*(?:id|no))\s*[.:#-]?\s*(?:is\s*)?([A-Za-z0-9]{6,30})/i;

const UPI_ID = /\b([a-z0-9][a-z0-9._-]{1,63}@[a-z][a-z0-9]{1,63})\b(?!\.[a-z])/i;
// Money out: the payee's UPI ID follows "to" ("Your VPA me@ybl … debited … and credited to shop@apl").
const UPI_ID_TO = /\bto\s+(?:vpa\s+)?([a-z0-9][a-z0-9._-]{1,63}@[a-z][a-z0-9]{1,63})\b(?!\.[a-z])/i;

const NAME_END = "(?=\\s+(?:ref|refno|on|via|upi|a\\/c|ac|avl|bal|not|if|for|successful|standing instruction)\\b|\\s*[(.;,]|\\s*\\/\\s*(?:upi|ref|imps|neft)\\b|\\s*-\\s*[A-Z]|$)";
// "Fv.TESTRAIL": Union Bank's "in favour of".
const PAYEE_TO = new RegExp(`(?:\\b(?:trf to|transfer(?:red)? to|paid to|sent to|via (?:upi|imps|neft) to)\\s+|\\bfv\\.\\s*|\\bspent\\s*@\\s*|\\b(?:spent|withdrawn)\\b(?:[^.]|\\.\\s*\\d)*?\\bat\\s+)(.+?)${NAME_END}`, "i");
// Bank-specific payee wording, tried before the general patterns above.
// Canara Bank: "Dr. INR 499.00 on 02/11/26 to TEST STORE B; UPI: ...".
// HDFC: "Sent Rs.500.00 From HDFC Bank A/C XX1234 To SWIGGY On 12/08/26", "to CBDT TAX via
// HDFC Bank NetBanking", "Debit Card ending 4321 for INR 749.00 towards SAMPLE MART in …".
// Axis card: "Spent Card no. XX3344 INR 449.00 05-08-26 20:15:32 SWIGGY Avl Lmt …".
const BANK_PAYEE_TO = {
  CANARA: /\bon\s+\d{1,2}\/\d{1,2}\/\d{2,4}\s+to\s+(.+?)(?=\s*;|\s+upi\b|\.\s|$)/i,
  HDFC: /\b(?:to|towards)\s+(?!a\/c\b|ac\b|your\b)(.+?)(?=\s+(?:on|via|in|at|for|standing instruction)\b|\s*[.;(]|$)|^spent\s+(?:rs\.?|inr)\s*[\d,.]+\s+from\s+(?!a\/c\b|hdfc\b)(.+?)\s+on\b/i,
  AXIS: /\binr\s*[\d,]+(?:\.\d+)?\s+\d{2}-\d{2}-\d{2,4}\s+\d{2}:\d{2}(?::\d{2})?\s+(.+?)(?=\s+avl\b|\s*[.;]|$)/i,
};

// "Info- UPI/P2M/123456789004/ZOMATO" (Axis, ICICI, Kotak…), "UPI/DR/523401234567/ZOMATO/ICIC",
// "UPI/123456789012/SWIGGY": the reference, then the payee.
const UPI_PATH = /\bupi\/(?:p2[am]\/|dr\/|cr\/)?(\d{6,20})\/([^/]+?)(?=\/|\.\s|\.?$|\s+avl\b)/i;
// More ways banks name who was paid, tried in order when nothing above matched:
//   "debited from A/c XX1234 to TEST STORE", "Sent Rs.440 … to KUMAR", "for UPI to X"
//   "towards NETFLIX standing instruction", "towards Vi AutoPay"
//   "debited … at CAR DEALER", "Purchase of INR 2,199.00 at DMART successful"
//   "debited by Rs. 349.00 on 16/11/26; ANNAPOORNA MESS credited" (IDFC, ICICI, SBI)
//   "spent using … Card XX1234 on 21-Sep-24 on IND*TESTSTORE" (ICICI)
// Never "to A/c …", "to your …" or "to VPA …" (a UPI ID is kept as upiId instead).
const NOT_A_NAME = "(?!a\\/?c\\b|ac\\b|acct\\b|account\\b|your\\b|ur\\b|vpa\\b|you\\b|the\\b|bank\\b)";
const PAYEE_OUT_FALLBACKS = [
  new RegExp(`\\bto\\s+${NOT_A_NAME}(?=[A-Za-z])(.+?)${NAME_END}`, "i"),
  new RegExp(`\\btowards\\s+${NOT_A_NAME}(?=[A-Za-z])(.+?)${NAME_END}`, "i"),
  new RegExp(`\\b(?:debited|debit|purchase|withdrawal|withdrawn|wdl)\\b(?:[^.;]|\\.\\s*\\d)*?\\bat\\s+(?=[A-Za-z])(.+?)${NAME_END}`, "i"),
  /;\s*([^;.]{2,60}?)\s+credited\b/i,
  new RegExp(`\\bon\\s+\\d{1,2}-[a-z]{3}-\\d{2,4}\\s+on\\s+(.+?)${NAME_END}`, "i"),
];
// "Your VPA x@ybl linked to Indian Bank a/c …": the account, not a payee.
const LINKED_TO = /\blinked\s+to\s+[^.;]*?(?:a\/c|account)\b/gi;
const payeeOut = (text) => {
  const clean = text.replace(LINKED_TO, " ");
  for (const pattern of PAYEE_OUT_FALLBACKS) {
    const name = pattern.exec(clean)?.[1];
    if (name) return name;
  }
  return null;
};

// "from VPA asha@okaxis": no name, only the UPI ID (kept as upiId).
const PAYEE_FROM = new RegExp(`\\bfrom\\s+(?!a\\/c|ac\\b|your\\b|ur\\b|vpa\\b)(.+?)${NAME_END}`, "i");

// With no payee named, say how the money moved ("by IMPS ref no ..."), not "Unknown".
const CHANNEL = /\bby\s+(?:[a-z]+-)?(mob\s*bk|mb|ib|imps|neft|rtgs|upi|atm|pos)\b|\b(atm)\s+wdl\b/i;
const CHANNEL_NAMES = { mobbk: "Mobile banking", mb: "Mobile banking", ib: "Internet banking", imps: "IMPS", neft: "NEFT", rtgs: "RTGS", upi: "UPI", atm: "ATM", pos: "Card" };
const channelName = (text) => {
  const match = CHANNEL.exec(text);
  return match ? CHANNEL_NAMES[(match[1] ?? match[2]).toLowerCase().replace(/\s+/g, "")] : null;
};

// A bank debit that pays a credit card bill: its spends are imported from the
// card's own SMS, so counting the bill too would count them twice. The payee
// "slice" or "CRED" as a word ("Fv.slice" in real Union Bank messages), "slice"
// or "cred.club" in a UPI ID, or the message saying so (or naming CRED).
const CARD_BILL_PAYEE = /\b(slice|cred)\b/i;
const CARD_BILL_UPI = /slice|cred\.club/i;
const CARD_BILL_TEXT = /\b(?:credit card (?:bill|payment|dues?)|(?:towards|to) (?:your )?(?:[a-z]+ )?(?:bank )?credit card|cc (?:bill|payment)|cred(?: club)?)\b/i;
const paysCardBill = (payee, upiId, text) =>
  CARD_BILL_PAYEE.test(payee ?? "") || CARD_BILL_UPI.test(upiId ?? "") || CARD_BILL_TEXT.test(text);

// A credit card's own alert, from a card issuer or from a bank that sends card and
// account alerts from the same header ("…on your HDFC Bank Credit Card XX1234").
const REFUND = /\brefund(?:ed)?\b/i;
const CREDIT_CARD = /\bcredit card\b|\bavl\.? lmt\b|\bavailable (?:credit )?limit\b/i;

/** The SMS time as a calendar date in India. */
export const indiaDate = (millis) => new Date(Number(millis) + IST_OFFSET_MS).toISOString().slice(0, 10);

const toAmount = (text) => {
  const value = Number(String(text).replace(/,/g, ""));
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.round(value * 100) / 100;
};

const findAmount = (body) => {
  const bound = BOUND_AMOUNT.exec(body);
  if (bound) return toAmount(bound[1]);
  for (const match of body.matchAll(CURRENCY_AMOUNT)) {
    if (BALANCE_BEFORE.test(body.slice(Math.max(0, match.index - 20), match.index))) continue;
    return toAmount(match[1]);
  }
  return null;
};

/** true = money out, false = money in, null = unclear. Whichever is said first wins. */
const findDirection = (body) => {
  const out = DEBIT.exec(body);
  const inn = CREDIT.exec(body);
  if (out && inn) return out.index < inn.index;
  if (out) return true;
  if (inn) return false;
  return DEBIT_CARD.test(body) ? true : null;
};

const findReference = (body) => {
  const match = REFERENCE.exec(body) ?? CHANNEL_REFERENCE.exec(body) ?? UPI_NUMBER.exec(body) ?? UPI_PATH.exec(body);
  return match && /\d/.test(match[1]) ? match[1].toUpperCase() : null;
};

const cleanName = (raw) => {
  const name = String(raw || "").replace(/\s+/g, " ").trim().slice(0, 60);
  return /[A-Za-z]/.test(name) ? name : null;
};

// FNV-1a, 32 bits, as 8 hex digits: a stable id for an SMS with no reference.
/* eslint-disable no-bitwise -- a hash is bit arithmetic */
const fnv1a = (text) => {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
};
/* eslint-enable no-bitwise */

export const parseBankSms = ({ sender, body, date } = {}) => {
  const bank = bankOf(sender);
  if (!bank || typeof body !== "string" || !body.trim() || !Number.isFinite(Number(date))) return null;
  const text = body.replace(/\s+/g, " ").replace(SAFETY_FOOTER, " ").trim();
  if (SKIP.test(text) || ADVERT.test(text)) return null;

  const amount = findAmount(text);
  const debited = findDirection(text);
  if (amount === null || debited === null) return null;

  const upiId = ((debited && UPI_ID_TO.exec(text)?.[1]) || UPI_ID.exec(text)?.[1])?.toLowerCase() ?? null;
  const upiPath = UPI_PATH.exec(text)?.[2];
  const bankMatch = debited ? BANK_PAYEE_TO[bank]?.exec(text) : null;
  const bankPayee = bankMatch?.[1] ?? bankMatch?.[2] ?? null;
  const general = debited ? PAYEE_TO.exec(text)?.[1] ?? payeeOut(text) : PAYEE_FROM.exec(text)?.[1];
  const payee = cleanName(upiPath ?? bankPayee ?? general);
  const named = (payee && !UPI_ID.test(payee) ? payee : null) ?? (upiId ? null : channelName(text));
  const merchant = named ?? (!debited && !upiId ? "Bank transfer" : null);

  const card = CARD_ISSUERS.includes(bank) || CREDIT_CARD.test(text);
  if (card && !debited && !REFUND.test(text)) return null; // the card bill paid (a refund to the card counts)
  if (!CARD_ISSUERS.includes(bank) && debited && paysCardBill(payee, upiId, text)) return null; // paying the card bill

  const ref = findReference(text);
  const reference = `${bank}:${ref ?? `H${fnv1a(`${sender}|${date}|${text}`)}`}`.slice(0, MAX_REFERENCE);

  return { reference, amount, debited, date: indiaDate(date), merchant, upiId };
};
