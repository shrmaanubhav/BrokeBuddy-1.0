import { budgetPayload, createPayload, editPayload, formFor } from "../src/lib/transactionForm";

const TODAY = "2026-12-24";
const manual = {
  id: "t1",
  source: "MANUAL",
  amount: 250,
  debited: true,
  transactionDate: "2026-12-20T00:00:00.000Z",
  merchant: "Swiggy",
  category: "DINING",
  notes: null,
};
const sms = { ...manual, id: "t2", source: "SMS", merchant: "RAJ KUMAR", upiId: "raj@okaxis", category: "OTHER" };

describe("createPayload", () => {
  it("builds a manual transaction from a valid form", () => {
    const form = { ...formFor(null, TODAY), amount: " 120.5 ", merchant: " Chai point ", notes: "  " };
    expect(createPayload(form, TODAY)).toEqual({
      payload: { amount: 120.5, merchant: "Chai point", transactionDate: TODAY, debited: true, category: "OTHER", notes: null },
      errors: {},
    });
  });

  it("lists every problem and sends nothing", () => {
    const form = { ...formFor(null, TODAY), amount: "12.345", merchant: "", transactionDate: "2026-02-30" };
    const { payload, errors } = createPayload(form, TODAY);
    expect(payload).toBeNull();
    expect(Object.keys(errors).sort()).toEqual(["amount", "merchant", "transactionDate"]);
  });

  it("refuses zero, huge amounts and future dates", () => {
    const base = { ...formFor(null, TODAY), merchant: "x" };
    expect(createPayload({ ...base, amount: "0" }, TODAY).errors.amount).toBeTruthy();
    expect(createPayload({ ...base, amount: "2000000000" }, TODAY).errors.amount).toBeTruthy();
    expect(createPayload({ ...base, amount: "1", transactionDate: "2026-12-25" }, TODAY).errors.transactionDate).toMatch(/future/);
  });
});

describe("editPayload", () => {
  it("sends only what changed on a manual transaction", () => {
    const form = { ...formFor(manual, TODAY), amount: "300", notes: "team lunch" };
    expect(editPayload(manual, form, TODAY)).toEqual({ payload: { amount: 300, notes: "team lunch" }, errors: {} });
  });

  it("sends nothing when nothing changed", () => {
    expect(editPayload(manual, formFor(manual, TODAY), TODAY)).toEqual({ payload: {}, errors: {} });
  });

  it("only ever sends category and notes for an SMS transaction", () => {
    const form = { ...formFor(sms, TODAY), category: "BILLS", amount: "1", merchant: "changed", debited: false, transactionDate: "2026-01-01" };
    expect(formFor(sms, TODAY).manual).toBe(false);
    expect(editPayload(sms, form, TODAY)).toEqual({ payload: { category: "BILLS" }, errors: {} });
  });

  it("tapping a suggested category confirms it, even unchanged", () => {
    const suggested = { ...sms, category: "DINING", categoryAuto: true };
    const untouched = { ...formFor(suggested, TODAY), notes: "dinner" };
    expect(editPayload(suggested, untouched, TODAY).payload).toEqual({ notes: "dinner" });
    const confirmed = { ...formFor(suggested, TODAY), categoryChosen: true };
    expect(editPayload(suggested, confirmed, TODAY).payload).toEqual({ category: "DINING" });
  });

  it("re-tapping a category the user already chose sends nothing", () => {
    const chosen = { ...sms, category: "DINING", categoryAuto: false };
    expect(editPayload(chosen, { ...formFor(chosen, TODAY), categoryChosen: true }, TODAY).payload).toEqual({});
  });

  it("clears notes with null", () => {
    const withNotes = { ...manual, notes: "old" };
    expect(editPayload(withNotes, { ...formFor(withNotes, TODAY), notes: "" }, TODAY).payload).toEqual({ notes: null });
  });

  it("sends nothing while a field is invalid", () => {
    const { payload, errors } = editPayload(manual, { ...formFor(manual, TODAY), amount: "abc", notes: "x" }, TODAY);
    expect(payload).toEqual({});
    expect(errors.amount).toBeTruthy();
  });
});

describe("budgetPayload", () => {
  it("validates the limit", () => {
    expect(budgetPayload({ period: "WEEKLY", category: null, amount: "5000" })).toEqual({
      payload: { period: "WEEKLY", category: null, amount: 5000 },
      errors: {},
    });
    expect(budgetPayload({ period: "MONTHLY", category: "DINING", amount: "-1" }).payload).toBeNull();
  });
});
