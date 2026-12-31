import { indiaDate, parseBankSms } from "../src/sms/parser";
import { ALL_SENDERS, bankList, bankOf } from "../src/sms/senders";

// All messages below are made up, in the general shape of Indian bank alerts.
// The real SBI / Union Bank formats are checked in M6.
const AT = Date.parse("2026-12-24T06:30:00Z"); // 12:00 in India
const sms = (sender, body, date = AT) => parseBankSms({ sender, body, date });

describe("senders", () => {
  it("knows only the allowed bank headers", () => {
    expect(bankOf("SBIUPI")).toBe("SBI");
    expect(bankOf("unionb")).toBe("UBI");
    expect(bankOf("UNION")).toBe("UBI");
    expect(bankOf("UBINET")).toBe("UBI");
    expect(bankOf("HDFCBK")).toBe("HDFC");
    expect(bankOf("SBICRD")).toBe("SBICARD");
    expect(bankOf("ICICIO")).toBe("ICICI");
    expect(bankOf("PNBINB")).toBe("PNB");
    expect(bankOf("CAANBK")).toBe("CANARA");
    expect(bankOf("AMAZON")).toBeNull();
    expect(bankOf("PAYTMB")).toBeNull();
    expect(bankOf(undefined)).toBeNull();
  });

  it("lists each header once, as a short code (DLT headers are 6 characters)", () => {
    expect(new Set(ALL_SENDERS).size).toBe(ALL_SENDERS.length);
    for (const header of ALL_SENDERS) expect(header).toMatch(/^[A-Z0-9]{4,7}$/);
  });

  it("names every source for the consent screen", () => {
    expect(bankList()).toMatch(/^State Bank of India, Union Bank of India, slice, Canara Bank, HDFC Bank, .* and BOBCARD$/);
  });

  it("ignores messages from anyone else, whatever they say", () => {
    expect(sms("AMAZON", "Rs 500 debited from a/c XX1234 Ref no 123456789012")).toBeNull();
    expect(sms("+919999900001", "Rs 500 debited from a/c XX1234 Ref no 123456789012")).toBeNull();
  });
});

// Canara Bank formats, as checked against real messages; every value here is made up.
describe("Canara Bank formats", () => {
  it("knows the Canara headers", () => {
    expect(bankOf("CANBNK")).toBe("CANARA");
    expect(bankOf("canara")).toBe("CANARA");
    expect(bankOf("CNRBNK")).toBe("CANARA");
  });

  it("reads a UPI debit: the payee after the date and the UPI reference", () => {
    expect(sms("CANBNK", "Dear Customer, Acct XXXX1234 Dr. INR 1,499.00 on 02/11/26 to TEST STORE B; UPI: 600000000123; Bal INR 10,846.67.Not you?SMS BLOCKUPI to 9000000000-CanaraBank")).toEqual({
      reference: "CANARA:600000000123",
      amount: 1499,
      debited: true,
      date: "2026-12-24",
      merchant: "TEST STORE B",
      upiId: null,
    });
  });

  it("reads a credit with no sender named as a bank transfer, not the balance", () => {
    const item = sms("CANBNK", "An Amount of INR 25.00 credited to A/c XXXX1234 on 03/11/2026. Total available balance INR 12,345.67.-Canara Bank");
    expect(item).toMatchObject({ amount: 25, debited: false, merchant: "Bank transfer", upiId: null });
    expect(item.reference).toMatch(/^CANARA:H[0-9a-f]{8}$/);
  });

  it("reads small and large amounts", () => {
    expect(sms("CANBNK", "Dear Customer, Acct XXXX1234 Dr. INR 9.00 on 02/11/26 to TEA STALL; UPI: 600000000124; Bal INR 100.00.-CanaraBank").amount).toBe(9);
    expect(sms("CANBNK", "An Amount of INR 1,25,000.00 credited to A/c XXXX1234 on 03/11/2026. Total available balance INR 2,00,000.00.-Canara Bank").amount).toBe(125000);
  });
});

describe("popular banks", () => {
  it("reads a debit card spend as money out, but a refund to a debit card as money in", () => {
    expect(sms("HDFCBK", "Thank you for using your HDFC Bank Debit Card ending 0000 for INR 320.00 towards TEST MART in Pune on 24-12-26")).toMatchObject({ amount: 320, debited: true, merchant: "TEST MART" });
    expect(sms("HDFCBK", "Refund of INR 320.00 to your HDFC Bank Debit Card ending 0000 has been credited on 24-12-26")).toMatchObject({ amount: 320, debited: false });
  });

  it("reads the payee and reference from a UPI path (Info- UPI/P2M/<ref>/<payee>)", () => {
    expect(sms("AXISBK", "Debit INR 120.00 A/c no. XX0000 on 24-12-26. Info- UPI/P2M/600000000301/TEST CAFE. Avl Bal- INR 1,000.00")).toMatchObject({ reference: "AXIS:600000000301", amount: 120, debited: true, merchant: "TEST CAFE" });
  });

  it("skips a bank debit that pays any credit card bill, and the card's own repayment credit", () => {
    expect(sms("HDFCBK", "Rs.4,000.00 debited from A/c XX0000 towards HDFC Bank Credit Card XX1111 payment. Ref 600000000302")).toBeNull();
    expect(sms("ICICIB", "INR 4,000.00 debited from A/c XX0000 to CRED Club. UPI Ref 600000000303")).toBeNull();
    expect(sms("HDFCBK", "Payment of Rs.4,000.00 received on your HDFC Bank Credit Card XX1111. Thank you")).toBeNull();
  });

  it("keeps a credit card spend from a bank's own header", () => {
    expect(sms("ICICIB", "INR 450.00 spent on ICICI Bank Credit Card XX1111 on 24-Dec-26 at TEST STORE. Avl Limit: INR 50,000.00")).toMatchObject({ amount: 450, debited: true, merchant: "TEST STORE" });
  });

  it("skips monthly card summaries", () => {
    expect(sms("HDFCBK", "You have spent Rs.12,000 on your HDFC Bank card this month. View your spend analysis.")).toBeNull();
  });
});

// Wordings collected from public bank-SMS parsers' test messages; every value here is made up.
describe("payees, references and skips across banks", () => {
  it.each([
    ["SBIUPI", "INR 250.00 debited from A/c XX0000 to TEST STORE. UPI Ref 600000000601", "TEST STORE"],
    ["INDBNK", "Sent Rs.440.00 from A/c *0000 on 30-12-26 to KUMAR. Avl Bal Rs.100.00", "KUMAR"],
    ["AXISBK", "INR 250.00 debited from A/c XX0000 on 06-Nov-2026 for UPI to TEST MERCHANT. Ref 600000000602.", "TEST MERCHANT"],
    ["HDFCBK", "Rs.649.00 debited on HDFC Bank Card x0000 towards TESTFLIX standing instruction on 05-07-26.", "TESTFLIX"],
    ["SBIUPI", "Rs.5,00,000.00 debited from A/c XX0000 at TEST CAR DEALER.", "TEST CAR DEALER"],
    ["SBIUPI", "A/c XX0000: Purchase of INR 2,199.00 at TESTMART successful on 12-07-26.", "TESTMART"],
    ["IDFCFB", "Your A/c XX0000 debited by Rs. 349.00 on 16/11/26; TEST MESS credited. RRN 600000000603. Team IDFC FIRST Bank", "TEST MESS"],
    ["ICICIB", "INR 44.00 spent using ICICI Bank Card XX0000 on 21-Sep-26 on IND*TESTSTORE. Avl Limit: INR 8,811.73.", "IND*TESTSTORE"],
    ["HDFCBK", "Spent Rs.2 From TEST FRESH MART On 2026-12-16:09:40:54 Bal Rs.100.00 Not You? Call 18000000000", "TEST FRESH MART"],
    ["SBIUPI", "Your A/c XX0000 is debited by Rs.2000.00 on 12Oct26 ATM WDL", "ATM"],
    ["ICICIB", "Spent Rs. 450 at TEST SUPER MARKET on ICICI Card XX0000", "TEST SUPER MARKET"],
    ["AXISBK", "INR 1,200.00 debited from A/c no. XX0000 on 12-07-26. Info- UPI/P2M/600610/TESTFOOD. Avl Bal- INR 5,000.00", "TESTFOOD"],
  ])("%s: %s", (sender, body, payee) => {
    expect(sms(sender, body)).toMatchObject({ debited: true, merchant: payee });
  });

  it("reads references from UPI paths, 'UPI txn' and 'Transaction ID'", () => {
    expect(sms("SBIUPI", "Rs.500 debited. Info: UPI/DR/600000000604/TESTFOOD/ICIC")).toMatchObject({ reference: "SBI:600000000604", merchant: "TESTFOOD" });
    expect(sms("SBIUPI", "Rs.500 debited a/c XX0000. UPI/600000000605/TESTFOOD")).toMatchObject({ reference: "SBI:600000000605", merchant: "TESTFOOD" });
    expect(sms("SBIUPI", "Your A/c XX0000 is credited with Rs.5,000.00 by UPI txn 600000000606 on 12-07-26.")).toMatchObject({ reference: "SBI:600000000606", debited: false });
    expect(sms("SBIUPI", "Rs.100 paid. Transaction ID T600000000607")).toMatchObject({ reference: "SBI:T600000000607" });
    expect(sms("SBIUPI", "A/c X0000 credited INR 125.00 From Test Store/UPI:600000000608.")).toMatchObject({ merchant: "Test Store", reference: "SBI:600000000608" });
  });

  it("takes the payee's UPI ID, not the account holder's, and never 'linked to <bank>' as a payee", () => {
    expect(sms("INDBNK", "Your VPA 9000000000@ybl linked to Indian Bank a/c no. XXXXXX0000 is debited for Rs.499.00 and credited to testshop@apl (UPI Ref no 600000000609).")).toMatchObject({ merchant: null, upiId: "testshop@apl" });
  });

  it("records a refund to a credit card as money in", () => {
    expect(sms("HDFCBK", "Rs 500.00 credited to your HDFC Bank Credit Card XX0000 as refund from TESTKART.")).toMatchObject({ amount: 500, debited: false });
  });

  it.each([
    ["ICICIT", "Get a Personal Loan up to Rs 10 lakh credited to your Savings account in seconds. Apply now"],
    ["SBIUPI", "Loan Approved! Rs.20,000 credited instantly Get now- http://example.test/x"],
    ["SBIUPI", "Dear customer, your loan EMI of Rs.941 will be auto-debited from your bank account on 5th July 2026."],
    ["SBIUPI", "₹1,23,456 spent. Tap to review."],
    ["HDFCBK", "More spends, smaller payments. Convert Rs.3000 spent on your HDFC Bank Credit Card into EMI."],
    ["SBIUPI", "We have sent you a coupon worth Rs.500. Shop now!"],
  ])("skips adverts, future debits and app prompts: %s", (sender, body) => {
    expect(sms(sender, body)).toBeNull();
  });
});

describe("credits with no sender named", () => {
  it("are a bank transfer for every bank", () => {
    expect(sms("SBIUPI", "Your A/c XX1234 is credited with Rs 300.00 on 24Dec26. -SBI")).toMatchObject({ debited: false, merchant: "Bank transfer" });
  });

  it("keep the sender, UPI ID or channel when the SMS gives one", () => {
    expect(sms("UNIONB", "Your SB A/c *1111 Credited for Rs:7200.00 on 12-12-2026 09:10:11 by IMPS ref no 600000000103 Avl Bal Rs:20000.00.").merchant).toBe("IMPS");
    expect(sms("SBIUPI", "Your A/c XX1234 credited by Rs 300.00 from asha@okaxis Ref no 600000000125 -SBI")).toMatchObject({ merchant: null, upiId: "asha@okaxis" });
  });

  it("not used for debits", () => {
    expect(sms("SBIUPI", "Your A/c XX1234 debited by Rs 300.00 on 24Dec26 Ref no 600000000126 -SBI").merchant).toBeNull();
  });
});

// Union Bank formats, as checked against real messages; every value here is made up.
describe("Union Bank formats", () => {
  it("reads a mobile banking debit (Dr ... by MB <ref> Fv.<payee>)", () => {
    expect(sms("UNIONB", "Union Bank of India A/c*1111 Dr Rs840.50 on 10-12-26 21:15 by MB 600000000101 Fv.TESTRAIL, Bal Rs12345.67 Not U?Call 18000000000/SMS BLOCK 1111 to 9000000000")).toEqual({
      reference: "UBI:600000000101",
      amount: 840.5,
      debited: true,
      date: "2026-12-24",
      merchant: "TESTRAIL",
      upiId: null,
    });
  });

  it("reads four-digit amounts in full", () => {
    expect(sms("UNIONB", "Union Bank of India A/c*1111 Dr Rs2499.00 on 11-12-26 10:00 by MB 600000000102 Fv.Shopx, Bal Rs9999.00 Not U?Call 18000000000").amount).toBe(2499);
  });

  it("reads an IMPS credit despite the 'Never Share PIN/OTP' footer, and names the channel", () => {
    expect(sms("UNIONB", "Your SB A/c *1111 Credited for Rs:7200.00 on 12-12-2026 09:10:11 by IMPS ref no 600000000103 Avl Bal Rs:20000.00.Never Share PIN/OTP-Union Bank of India")).toEqual({
      reference: "UBI:600000000103",
      amount: 7200,
      debited: false,
      date: "2026-12-24",
      merchant: "IMPS",
      upiId: null,
    });
  });

  it("reads a mobile banking credit", () => {
    expect(sms("UNIONB", "A/c *1111 Credited for Rs:45.00 on 13-12-2026 14:00:00 by Mob Bk ref no 600000000104 Avl Bal Rs:20045.00.Never Share OTP/PIN/CVV-Union Bank of India")).toMatchObject({
      reference: "UBI:600000000104",
      amount: 45,
      debited: false,
      merchant: "Mobile banking",
    });
  });

  it("still skips a real OTP message", () => {
    expect(sms("UNIONB", "123456 is your OTP for a txn of Rs 500.00 on A/c *1111. Do not share it with anyone -Union Bank of India")).toBeNull();
  });
});

// slice credit card formats, as checked against real messages; values made up.
describe("slice credit card", () => {
  it("reads a card spend with payee and UPI reference", () => {
    expect(sms("SLCBNK", "Rs. 1,120.40 spent on your credit card xx0000 at Testbus on 24-Dec-26 (UPI Ref: 600000000201). Not you? Call 080-0000-0000 - slice.")).toEqual({
      reference: "SLICE:600000000201",
      amount: 1120.4,
      debited: true,
      date: "2026-12-24",
      merchant: "Testbus",
      upiId: null,
    });
  });

  it("keeps multi-word payees", () => {
    expect(sms("SLCBNK", "Rs. 310.00 spent on your credit card xx0000 at Ticket test on 23-Dec-26 (UPI Ref: 600000000202). Not you? Call 080-0000-0000 - slice").merchant).toBe("Ticket test");
  });

  it("skips card credits: bill payments and refunds aren't income", () => {
    expect(sms("SLCBNK", "Payment of Rs. 5,000.00 received on your credit card xx0000. Thank you! - slice")).toBeNull();
    expect(sms("SLCBNK", "Rs. 99.00 credited to your credit card xx0000 (UPI Ref: 600000000203) - slice")).toBeNull();
  });

  it("skips the bank debit that pays the card bill, so spends aren't counted twice", () => {
    expect(sms("UNIONB", "Union Bank of India A/c*1111 Dr Rs5000.00 on 20-12-26 10:00 by MB 600000000204 Fv.slice, Bal Rs1000.00")).toBeNull();
    expect(sms("SBIUPI", "Dear UPI user A/C X1234 debited by 5000.0 on date 20Dec26 trf to SLICE CARD Refno 600000000205")).toBeNull();
    expect(sms("SBIINB", "Rs.5000 debited from A/c XX1234 and credited to slicepay@okslice (UPI Ref No 600000000206).")).toBeNull();
  });

  it("skips a real-format bill repayment pair, and only because of the card rules", () => {
    const repayment = "Repayment of Rs.1,500.25 received for the slice credit card. The amount has been credited to your card account - slice";
    const bankDebit = "Union Bank of India A/c*1111 Dr Rs1500.25 on 24-12-26 16:30 by MB 600000000208 Fv.slice, Bal Rs20000.00 Not U?Call 18000000000/SMS BLOCK 1111 to 9000000000";
    expect(sms("SLCBNK", repayment)).toBeNull();
    expect(sms("UNIONB", bankDebit)).toBeNull();
    // A credit card repayment is skipped whichever bank sends it; without the card, it parses.
    expect(sms("UNIONB", repayment)).toBeNull();
    expect(sms("UNIONB", repayment.replace("slice credit card", "loan"))).toMatchObject({ amount: 1500.25, debited: false });
    expect(sms("UNIONB", bankDebit.replace("Fv.slice", "Fv.Testmart"))).toMatchObject({ amount: 1500.25, debited: true, merchant: "Testmart" });
  });

  it("still imports other bank debits", () => {
    expect(sms("UNIONB", "Union Bank of India A/c*1111 Dr Rs80.00 on 20-12-26 10:00 by MB 600000000207 Fv.Slicer Pizza, Bal Rs1000.00")).not.toBeNull();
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
