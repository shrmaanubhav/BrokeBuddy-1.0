// Suggested categories against a real PostgreSQL: the lookup of the user's
// own choices, SMS imports, and edits making a category the user's.
import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";

import prisma from "../../src/lib/prisma.js";
import { createSmsIngestService } from "../../src/services/smsIngest.service.js";
import { createCategorySuggester } from "../../src/services/categorySuggest.service.js";
import {
  applyCategoryToSamePayee,
  countSamePayee,
  updateTransaction,
  updateTransactions,
} from "../../src/services/transaction.service.js";

let meera;
let arjun;

before(async () => {
  meera = await prisma.user.create({ data: { name: "Meera C", phone: "+919876500081" } });
  arjun = await prisma.user.create({ data: { name: "Arjun C", phone: "+919876500082" } });
});

beforeEach(async () => {
  await prisma.transaction.deleteMany({ where: { userId: { in: [meera.id, arjun.id] } } });
});

after(async () => {
  await prisma.user.deleteMany({ where: { id: { in: [meera.id, arjun.id] } } });
  await prisma.$disconnect();
});

const daysAgo = (n) => new Date(Date.now() + 330 * 60_000 - n * 86_400_000).toISOString().slice(0, 10);
const dayDate = (n) => new Date(`${daysAgo(n)}T00:00:00Z`);

const manual = (user, overrides = {}) =>
  prisma.transaction.create({
    data: { userId: user.id, source: "MANUAL", amount: 100, debited: true, transactionDate: dayDate(10), ...overrides },
  });

const sms = (reference, merchant, overrides = {}) => ({ reference, amount: 80, debited: true, date: daysAgo(1), merchant, ...overrides });

const ingest = (user, items) => createSmsIngestService().ingest(user.id, items);

const stored = async (user, reference) =>
  prisma.transaction.findFirst({ where: { userId: user.id, upiReference: reference }, select: { category: true, categoryAuto: true } });

describe("SMS imports get suggested categories", () => {
  test("the user's latest choice for the payee, matched whatever the case", async () => {
    await manual(meera, { merchant: "Ramesh Tea Stall", category: "SHOPPING", transactionDate: dayDate(20) });
    await manual(meera, { merchant: "RAMESH TEA STALL", category: "DINING", transactionDate: dayDate(5) });

    await ingest(meera, [sms("r1", "Ramesh Tea Stall")]);
    assert.deepEqual(await stored(meera, "r1"), { category: "DINING", categoryAuto: true });
  });

  test("known brands without any history", async () => {
    await ingest(meera, [sms("r1", "ZOMATO"), sms("r2", "SWIGGYINSTAMART"), sms("r3", "Asha Verma")]);
    assert.deepEqual(await stored(meera, "r1"), { category: "DINING", categoryAuto: true });
    assert.deepEqual(await stored(meera, "r2"), { category: "SHOPPING", categoryAuto: true });
    assert.deepEqual(await stored(meera, "r3"), { category: "OTHER", categoryAuto: false });
  });

  test("guesses and other people's choices are not learnt from", async () => {
    await manual(meera, { merchant: "Ramesh Tea Stall", category: "BILLS", categoryAuto: true });
    await manual(arjun, { merchant: "Ramesh Tea Stall", category: "DINING" });

    await ingest(meera, [sms("r1", "Ramesh Tea Stall")]);
    assert.deepEqual(await stored(meera, "r1"), { category: "OTHER", categoryAuto: false });
  });

  test("money received stays as it was", async () => {
    await manual(meera, { merchant: "Ramesh Tea Stall", category: "DINING" });
    await ingest(meera, [sms("r1", "Ramesh Tea Stall", { debited: false }), sms("r2", "Zomato", { debited: false })]);
    assert.deepEqual(await stored(meera, "r1"), { category: "OTHER", categoryAuto: false });
    assert.deepEqual(await stored(meera, "r2"), { category: "OTHER", categoryAuto: false });
  });

  test("a re-sent SMS doesn't change a category the user set", async () => {
    await ingest(meera, [sms("r1", "Zomato")]);
    const row = await prisma.transaction.findFirst({ where: { userId: meera.id, upiReference: "r1" } });
    await updateTransaction(meera.id, row.id, { category: "BILLS" });

    await ingest(meera, [sms("r1", "Zomato")]);
    assert.deepEqual(await stored(meera, "r1"), { category: "BILLS", categoryAuto: false });
  });
});

describe("editing makes the category the user's", () => {
  test("one transaction", async () => {
    await ingest(meera, [sms("r1", "Zomato")]);
    const row = await prisma.transaction.findFirst({ where: { userId: meera.id, upiReference: "r1" } });

    await updateTransaction(meera.id, row.id, { notes: "dinner" });
    assert.deepEqual(await stored(meera, "r1"), { category: "DINING", categoryAuto: true });

    await updateTransaction(meera.id, row.id, { category: "DINING" });
    assert.deepEqual(await stored(meera, "r1"), { category: "DINING", categoryAuto: false });
  });

  test("several at once (BUD's confirmed action), and the choice then guides the next import", async () => {
    await ingest(meera, [sms("r1", "Ramesh Tea Stall"), sms("r2", "Zomato")]);
    const rows = await prisma.transaction.findMany({ where: { userId: meera.id } });

    await updateTransactions(meera.id, rows.map(({ id, updatedAt }) => ({ id, updatedAt })), { category: "SHOPPING" });
    assert.deepEqual(await stored(meera, "r1"), { category: "SHOPPING", categoryAuto: false });
    assert.deepEqual(await stored(meera, "r2"), { category: "SHOPPING", categoryAuto: false });

    await ingest(meera, [sms("r3", "Ramesh Tea Stall"), sms("r4", "ZOMATO")]);
    assert.deepEqual(await stored(meera, "r3"), { category: "SHOPPING", categoryAuto: true });
    assert.deepEqual(await stored(meera, "r4"), { category: "SHOPPING", categoryAuto: true });
  });
});

describe("the same payee's other spends", () => {
  const rowOf = (user, reference) => prisma.transaction.findFirst({ where: { userId: user.id, upiReference: reference } });

  test("after the user picks a category, the payee's unsorted and suggested spends can take it", async () => {
    await ingest(meera, [
      sms("r1", "Ramesh Tea Stall"),
      sms("r2", "RAMESH TEA STALL"),
      sms("r3", "Ramesh Tea Stall", { debited: false }), // money received: left alone
      sms("r4", "Another Shop"),
    ]);
    const first = await rowOf(meera, "r1");
    const second = await rowOf(meera, "r2");
    // r2 has a (wrong) suggestion; r1 is still Other.
    await prisma.transaction.update({ where: { id: second.id }, data: { category: "BILLS", categoryAuto: true } });
    await updateTransaction(meera.id, first.id, { category: "DINING" });

    assert.deepEqual(await countSamePayee(meera.id, first.id), { category: "DINING", count: 1 });
    assert.deepEqual(await applyCategoryToSamePayee(meera.id, first.id), { category: "DINING", updated: 1 });
    assert.deepEqual(await stored(meera, "r2"), { category: "DINING", categoryAuto: false });
    assert.deepEqual(await stored(meera, "r3"), { category: "OTHER", categoryAuto: false });
    assert.deepEqual(await stored(meera, "r4"), { category: "OTHER", categoryAuto: false });
    assert.deepEqual(await countSamePayee(meera.id, first.id), { category: "DINING", count: 0 });
  });

  test("a category the user already chose for another spend is never overwritten", async () => {
    await ingest(meera, [sms("r1", "Ramesh Tea Stall"), sms("r2", "Ramesh Tea Stall")]);
    const first = await rowOf(meera, "r1");
    const second = await rowOf(meera, "r2");
    await updateTransaction(meera.id, second.id, { category: "BILLS" });
    await updateTransaction(meera.id, first.id, { category: "DINING" });

    assert.deepEqual(await countSamePayee(meera.id, first.id), { category: "DINING", count: 0 });
    assert.deepEqual(await applyCategoryToSamePayee(meera.id, first.id), { category: "DINING", updated: 0 });
    assert.deepEqual(await stored(meera, "r2"), { category: "BILLS", categoryAuto: false });
  });

  test("nothing is offered from a suggestion, from Other, or from money received", async () => {
    await ingest(meera, [sms("r1", "Zomato"), sms("r2", "Zomato"), sms("r3", "Asha Verma"), sms("r4", "Asha Verma")]);
    const suggested = await rowOf(meera, "r1");
    assert.equal(suggested.categoryAuto, true);
    assert.equal((await countSamePayee(meera.id, suggested.id)).count, 0);

    const other = await rowOf(meera, "r3");
    assert.equal((await countSamePayee(meera.id, other.id)).count, 0);
    assert.equal((await applyCategoryToSamePayee(meera.id, other.id)).updated, 0);
  });

  test("only the user's own transactions, by UPI ID when there is one", async () => {
    await ingest(meera, [sms("r1", "Asha", { upiId: "asha@okaxis" }), sms("r2", "Someone Else", { upiId: "ASHA@okaxis" }), sms("r3", "Asha")]);
    await ingest(arjun, [sms("a1", "Asha", { upiId: "asha@okaxis" })]);
    const first = await rowOf(meera, "r1");
    await updateTransaction(meera.id, first.id, { category: "SHOPPING" });

    assert.deepEqual(await applyCategoryToSamePayee(meera.id, first.id), { category: "SHOPPING", updated: 1 });
    assert.equal((await stored(meera, "r2")).category, "SHOPPING");
    assert.equal((await stored(meera, "r3")).category, "OTHER"); // same name, no UPI ID: not this payee
    assert.equal((await stored(arjun, "a1")).category, "OTHER");

    // Someone else's transaction id is simply not found.
    await assert.rejects(countSamePayee(arjun.id, first.id), /TRANSACTION_NOT_FOUND/);
    await assert.rejects(applyCategoryToSamePayee(arjun.id, first.id), /TRANSACTION_NOT_FOUND/);
  });
});

describe("the Suggest categories button (already imported rows)", () => {
  // Imported before suggestions existed: everything OTHER, nothing guessed.
  const imported = (user, reference, merchant, overrides = {}) =>
    prisma.transaction.create({
      data: { userId: user.id, source: "SMS", upiReference: reference, amount: 70, debited: true, transactionDate: dayDate(3), merchant, ...overrides },
    });

  test("fills in Other imports from the user's choices and known merchants, and nothing else", async () => {
    await manual(meera, { merchant: "Ramesh Tea Stall", category: "DINING" }); // the user's choice
    await imported(meera, "r1", "RAMESH TEA STALL");
    await imported(meera, "r2", "IRCTC");
    await imported(meera, "r3", "Asha Verma"); // nothing to go on
    await imported(meera, "r4", "Zomato", { debited: false }); // money received
    await imported(meera, "r5", "Zomato", { category: "BILLS" }); // the user chose this
    await imported(meera, "r6", "Zomato", { source: "EMAIL" });
    const typed = await manual(meera, { merchant: "Swiggy" }); // typed in by the user as Other
    await imported(arjun, "a1", "Zomato");

    const result = await createCategorySuggester().suggestForExisting(meera.id);
    assert.deepEqual(result, { checked: 4, updated: 3 });

    assert.deepEqual(await stored(meera, "r1"), { category: "DINING", categoryAuto: true });
    assert.deepEqual(await stored(meera, "r2"), { category: "TRAVEL", categoryAuto: true });
    assert.deepEqual(await stored(meera, "r3"), { category: "OTHER", categoryAuto: false });
    assert.deepEqual(await stored(meera, "r4"), { category: "OTHER", categoryAuto: false });
    assert.deepEqual(await stored(meera, "r5"), { category: "BILLS", categoryAuto: false });
    // Gmail imports too; the user's Bills for Zomato (r5) beats the brand list.
    assert.deepEqual(await stored(meera, "r6"), { category: "BILLS", categoryAuto: true });
    assert.equal((await prisma.transaction.findUnique({ where: { id: typed.id } })).category, "OTHER");
    assert.deepEqual(await stored(arjun, "a1"), { category: "OTHER", categoryAuto: false });

    // Pressing it again finds nothing new.
    assert.deepEqual(await createCategorySuggester().suggestForExisting(meera.id), { checked: 1, updated: 0 });
  });

  test("works through more rows than one lookup takes", async () => {
    await prisma.transaction.createMany({
      data: Array.from({ length: 450 }, (_, i) => ({
        userId: meera.id, source: "SMS", upiReference: `b${i}`, amount: 10, debited: true, transactionDate: dayDate(2), merchant: i % 2 ? "Zomato" : `Shop ${i}`,
      })),
    });
    assert.deepEqual(await createCategorySuggester().suggestForExisting(meera.id), { checked: 450, updated: 225 });
  });
});
