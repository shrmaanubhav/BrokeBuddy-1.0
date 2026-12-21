import test from "node:test";
import assert from "node:assert/strict";

import { editFormFor, editPayload } from "./editTransaction.js";

const manual = {
  id: "t1", source: "MANUAL", amount: 250, debited: true, transactionDate: "2026-12-03T00:00:00.000Z",
  merchant: "Dominos", category: "DINING", notes: null,
};
const email = { ...manual, id: "t2", source: "EMAIL", upiId: "shop@upi", merchant: null };

test("form starts from the transaction", () => {
  assert.deepEqual(editFormFor(manual), {
    id: "t1", manual: true, category: "DINING", notes: "", amount: "250", debited: true, transactionDate: "2026-12-03", merchant: "Dominos",
  });
  assert.equal(editFormFor(email).manual, false);
});

test("nothing changed: nothing to send", () => {
  assert.deepEqual(editPayload(manual, editFormFor(manual)), { payload: {}, errors: {} });
  assert.deepEqual(editPayload(email, editFormFor(email)), { payload: {}, errors: {} });
});

test("manual: only the changed fields", () => {
  const form = { ...editFormFor(manual), amount: "275.50", transactionDate: "2026-12-04", merchant: "  Domino's ", debited: false };
  assert.deepEqual(editPayload(manual, form).payload, { amount: 275.5, transactionDate: "2026-12-04", merchant: "Domino's", debited: false });
  assert.deepEqual(editPayload(manual, { ...editFormFor(manual), amount: "250.00" }).payload, {});
  assert.deepEqual(editPayload(manual, { ...editFormFor(manual), notes: "  team lunch " }).payload, { notes: "team lunch" });
});

test("email rows never send amount, date, payee or direction", () => {
  const form = { ...editFormFor(email), amount: "999", transactionDate: "2026-01-01", merchant: "X", debited: false, category: "BILLS", notes: "" };
  assert.deepEqual(editPayload(email, form).payload, { category: "BILLS" });
});

test("bad values are errors and nothing is sent", () => {
  for (const amount of ["", "0", "-5", "12.345", "abc"]) {
    const r = editPayload(manual, { ...editFormFor(manual), amount });
    assert.ok(r.errors.amount, amount);
    assert.deepEqual(r.payload, {});
  }
  assert.ok(editPayload(manual, { ...editFormFor(manual), transactionDate: "" }).errors.transactionDate);
  assert.ok(editPayload(manual, { ...editFormFor(manual), merchant: "   " }).errors.merchant);
});

test("clearing a note sends null", () => {
  assert.deepEqual(editPayload({ ...manual, notes: "old" }, { ...editFormFor({ ...manual, notes: "old" }), notes: " " }).payload, { notes: null });
});
