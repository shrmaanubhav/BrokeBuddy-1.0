import { indiaDate, parseBankSms } from "../src/sms/parser";
import { bankOf } from "../src/sms/senders";

// All messages below are made up, in the general shape of Indian bank alerts.
// The real SBI / Union Bank formats are checked in M6.
const AT = Date.parse("2026-12-24T06:30:00Z"); // 12:00 in India
const sms = (sender, body, date = AT) => parseBankSms({ sender, body, date });

describe("senders", () => {
  it("knows only the allowed bank headers", () => {
    expect(bankOf("SBIUPI")).toBe("SBI");
    expect(bankOf("unionb")).toBe("UBI");
    expect(bankOf("HDFCBK")).toBeNull();
    expect(bankOf(undefined)).toBeNull();
  });

  it("ignores messages from anyone else, whatever they say", () => {
    expect(sms("HDFCBK", "Rs 500 debited from a/c XX1234 Ref no 123456789012")).toBeNull();
    expect(sms("+919999900001", "Rs 500 debited from a/c XX1234 Ref no 123456789012")).toBeNull();
  });
});

describe("parseBankSms", () => {
  it("reads a UPI debit with payee, reference and no currency sign", () => {
    expect(sms("SBIUPI", "Dear UPI user A/C X1234 debited by 250.0 on date 24Dec26 trf to TEST CAFE Refno 600000000001. If not u? call 1800000000. -SBI")).toEqual({
      reference: "SBI:600000000001",
      amount: 250,
      debited: true,
      date: "2026-12-24",
      merchant: "TEST CAFE",
      upiId: null,
    });
  });

  it("reads a credit, and ignores the balance amount", () => {
    const item = sms("UNIONB", "A/c *1234 Credited for Rs:1,500.50 on 24-12-2026 from ASHA TEST UPI Ref no 600000000002 Avl Bal Rs:99,999.00 -Union Bank of India");
    expect(item).toMatchObject({ reference: "UBI:600000000002", amount: 1500.5, debited: false, merchant: "ASHA TEST" });
  });

  it("doesn't take the balance for the amount when it comes first", () => {
    const item = sms("SBIINB", "Avl Bal Rs:9,999.00 after Rs 200 spent on card XX1234 at TEST SHOP. Ref no 600000000010");
    expect(item).toMatchObject({ amount: 200, debited: true });
  });

  it("reads a UPI ID and takes the first-mentioned direction", () => {
    const item = sms("SBIINB", "Rs.99 debited from A/c XX1234 and credited to shop.test@okbank (UPI Ref No 600000000003).");
    expect(item).toMatchObject({ amount: 99, debited: true, upiId: "shop.test@okbank", reference: "SBI:600000000003" });
  });

  it("does not take an email address as a UPI ID", () => {
    expect(sms("SBIINB", "Rs 10 debited from A/c XX1234. Write to help@example.com. Ref no 600000000004").upiId).toBeNull();
  });

  it("derives a stable reference when the SMS has none", () => {
    const body = "INR 400 withdrawn at ATM from A/c XX1234 on 24Dec26.";
    const a = sms("ATMSBI", body);
    expect(a.reference).toMatch(/^SBI:H[0-9a-f]{8}$/);
    expect(sms("ATMSBI", body).reference).toBe(a.reference);
    expect(sms("ATMSBI", body, AT + 1000).reference).not.toBe(a.reference);
  });

  it("dates by the day in India", () => {
    expect(indiaDate(Date.parse("2026-12-23T18:29:00Z"))).toBe("2026-12-23");
    expect(sms("SBIUPI", "debited by 5 Refno 600000000005", Date.parse("2026-12-23T18:31:00Z")).date).toBe("2026-12-24");
  });

  it.each([
    ["OTP", "Your OTP for a txn of Rs 500 is 123456. Do not share it."],
    ["failed", "Your UPI txn of Rs 500 failed. Amount debited will be refunded. Ref no 600000000006"],
    ["declined", "Txn of Rs 500 on card XX1234 was declined."],
    ["future debit", "Rs 499 will be debited from A/c XX1234 on 01Jan27 for your mandate."],
    ["request", "TEST SHOP has requested money Rs 200 from you on UPI."],
    ["reversal", "Rs 300 reversed to A/c XX1234 Ref no 600000000007"],
    ["balance only", "Avl Bal in A/c XX1234 is Rs 12,000.00 as on 24Dec26."],
    ["no amount", "Your A/c XX1234 has been debited. Ref no 600000000008"],
    ["zero", "Rs 0.00 debited from A/c XX1234 Ref no 600000000009"],
  ])("skips: %s", (_, body) => {
    expect(sms("SBIINB", body)).toBeNull();
  });

  it("never returns the message text", () => {
    const body = "Dear UPI user A/C X1234 debited by 250.0 on date 24Dec26 trf to TEST CAFE Refno 600000000001.";
    const values = Object.values(sms("SBIUPI", body)).map(String);
    expect(values.some((v) => v.includes("Dear UPI"))).toBe(false);
  });

  it("rounds to paise and keeps references within the server's rules", () => {
    const item = sms("SBIINB", "Rs 10.505 debited Ref no ABCDEF123456789012345678901234");
    expect(item.amount).toBe(10.51);
    expect(item.reference).toMatch(/^[A-Za-z0-9._:-]{1,64}$/);
  });
});
