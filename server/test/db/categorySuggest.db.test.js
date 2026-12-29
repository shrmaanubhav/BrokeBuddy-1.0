// Suggested categories against a real PostgreSQL: the lookup of the user's
// own choices, SMS imports, and edits making a category the user's.
import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";

import prisma from "../../src/lib/prisma.js";
import { createSmsIngestService } from "../../src/services/smsIngest.service.js";
import { updateTransaction, updateTransactions } from "../../src/services/transaction.service.js";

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
