import { parseBankSms } from "../src/sms/parser";
import { bankOf } from "../src/sms/senders";
import { rows } from "./fixtures/indian-payment-sms-dataset.json";

// A synthetic corpus of Indian bank, card, UPI and wallet SMS, with the right answer for
// each (see fixtures/README.md). It is written for expense trackers, so it marks every
// credit as "don't record"; BrokeBuddy records money received too, except a credit card's
// (that is its bill being paid).
const AT = Date.parse("2026-12-24T06:30:00Z");
// The corpus invents these two HDFC headers; HDFC's card alerts come from HDFCBK.
const SENDER = { HDFCCC: "HDFCBK", HDFCDC: "HDFCBK" };
const senderOf = (row) => SENDER[row.sender] ?? row.sender;
const cardRepayment = (row) => /credit card/i.test(row.sms) || bankOf(senderOf(row)) === "SBICARD";
const shouldRecord = (row) =>
  row.expected.bookable || (row.kind === "credit" && row.expected.amount_paise != null && !cardRepayment(row));
const letters = (text) => String(text ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const parse = (row) => parseBankSms({ sender: senderOf(row), body: row.sms, date: AT });

const fromBanks = rows.filter((row) => bankOf(senderOf(row)));
const fromOthers = rows.filter((row) => !bankOf(senderOf(row)));

describe("synthetic Indian payment SMS corpus", () => {
  it("has messages from the popular banks and from others", () => {
    expect(fromBanks.length).toBeGreaterThan(80);
    expect(fromOthers.length).toBeGreaterThan(50);
  });

  it.each(fromBanks.filter(shouldRecord).map((row) => [row.id, row]))("records %s with the right amount and direction", (id, row) => {
    const item = parse(row);
    expect(item).not.toBeNull();
    expect(Math.round(item.amount * 100)).toBe(row.expected.amount_paise);
    expect(item.debited).toBe(row.expected.direction === "debit");
    if (row.expected.merchant) expect(letters(item.merchant ?? item.upiId)).toContain(letters(row.expected.merchant));
    if (row.expected.reference) expect(item.reference.split(":")[1]).toBe(row.expected.reference);
  });

  it.each(fromBanks.filter((row) => !shouldRecord(row)).map((row) => [row.id, row]))("skips %s (not a new payment)", (id, row) => {
    expect(parse(row)).toBeNull();
  });

  it("reads nothing from wallets, apps, phone numbers or unknown senders", () => {
    for (const row of fromOthers) expect(parse(row)).toBeNull();
  });
});
