// SMS uploads against a real PostgreSQL: storage, re-sends, per-user
// isolation, the same edit rules as Gmail imports, and "delete my SMS data".
import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import cookieParser from "cookie-parser";

import prisma from "../../src/lib/prisma.js";
import { createSmsIngestRouter } from "../../src/routes/smsIngest.routes.js";
import { createRateLimiter } from "../../src/middleware/chatRateLimit.js";
import { generateUserToken } from "../../src/services/auth.service.js";
import { analyticsService } from "../../src/services/analytics.service.js";
import { deleteTransaction, updateTransaction } from "../../src/services/transaction.service.js";

let priya;
let ravi;
let server;
let base;

before(async () => {
  priya = await prisma.user.create({ data: { name: "Priya I", phone: "+919876500091" } });
  ravi = await prisma.user.create({ data: { name: "Ravi I", phone: "+919876500092" } });

  const app = express();
  app.use(cookieParser());
  app.use(express.json());
  app.use("/api/ingest/sms", createSmsIngestRouter());
  app.use(
    "/limited",
    createSmsIngestRouter({
      uploadLimit: createRateLimiter({ limits: [{ name: "minute", windowMs: 60_000, max: 2, message: "slow down" }] }),
    })
  );
  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

beforeEach(async () => {
  await prisma.transaction.deleteMany({ where: { userId: { in: [priya.id, ravi.id] } } });
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await prisma.user.deleteMany({ where: { id: { in: [priya.id, ravi.id] } } });
  await prisma.$disconnect();
});

const daysAgo = (n) => {
  const ist = new Date(Date.now() + 330 * 60_000 - n * 86_400_000);
  return ist.toISOString().slice(0, 10);
};

const sms = (reference, overrides = {}) => ({ reference, amount: 120, debited: true, date: daysAgo(2), merchant: "Chai Point", upiId: "chai@ybl", ...overrides });

const call = (user, method, body, path = "/api/ingest/sms") =>
  fetch(base + path, {
    method,
    headers: { authorization: `Bearer ${generateUserToken(user)}`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const upload = async (user, transactions, path) => {
  const res = await call(user, "POST", { transactions }, path);
  return { status: res.status, body: await res.json() };
};

describe("upload", () => {
  test("stores SMS rows for the logged-in user", async () => {
    const { status, body } = await upload(priya, [sms("REF1"), sms("REF2", { amount: 80, debited: false, merchant: null, upiId: null })]);

    assert.equal(status, 200);
    assert.deepEqual(body, { inserted: 2, duplicates: 0, accepted: ["REF1", "REF2"], rejected: [] });

    const rows = await prisma.transaction.findMany({ where: { userId: priya.id }, orderBy: { upiReference: "asc" } });
    assert.deepEqual(
      rows.map((r) => [r.source, r.upiReference, r.amount, r.debited, r.category, r.merchant, r.upiId, r.notes, r.transactionDate.toISOString().slice(0, 10)]),
      [
        ["SMS", "REF1", 120, true, "OTHER", "Chai Point", "chai@ybl", null, daysAgo(2)],
        ["SMS", "REF2", 80, false, "OTHER", null, null, null, daysAgo(2)],
      ]
    );
  });

  test("sending the same SMS again changes nothing (the phone can retry safely)", async () => {
    await upload(priya, [sms("REF1")]);
    const again = await upload(priya, [sms("REF1", { amount: 999 }), sms("REF1")]);

    assert.deepEqual(again.body, { inserted: 0, duplicates: 2, accepted: ["REF1"], rejected: [] });
    const rows = await prisma.transaction.findMany({ where: { userId: priya.id } });
    assert.deepEqual(rows.map((r) => r.amount), [120]);
  });

  test("bad items are reported and the rest are saved", async () => {
    const { body } = await upload(priya, [sms("OK1"), sms("BAD1", { amount: -4 }), sms("BAD2", { date: daysAgo(-3) })]);
    assert.deepEqual(body.accepted, ["OK1"]);
    assert.deepEqual(body.rejected.map((r) => [r.index, r.reference]), [[1, "BAD1"], [2, "BAD2"]]);
    assert.equal(await prisma.transaction.count({ where: { userId: priya.id } }), 1);
  });

  test("the same bank reference for two users is two separate rows", async () => {
    await upload(priya, [sms("SHARED")]);
    const { body } = await upload(ravi, [sms("SHARED")]);
    assert.equal(body.inserted, 1);
    assert.equal(await prisma.transaction.count({ where: { upiReference: "SHARED" } }), 2);
  });

  test("an SMS reference never collides with a manual or email row", async () => {
    await prisma.transaction.create({ data: { userId: priya.id, source: "EMAIL", upiReference: "R-SAME", amount: 50, debited: true, transactionDate: new Date() } });
    const { body } = await upload(priya, [sms("R-SAME")]);
    assert.equal(body.inserted, 1);
  });

  test("the body can't pick the user or the source", async () => {
    const res = await call(priya, "POST", { userId: ravi.id, transactions: [sms("X1", { userId: ravi.id, source: "MANUAL", category: "BILLS", notes: "n" })] });
    assert.equal(res.status, 200);
    const [row] = await prisma.transaction.findMany({ where: { upiReference: "X1" } });
    assert.equal(row.userId, priya.id);
    assert.equal(row.source, "SMS");
    assert.equal(row.category, "OTHER");
    assert.equal(row.notes, null);
  });

  test("needs a login", async () => {
    const res = await fetch(`${base}/api/ingest/sms`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ transactions: [sms("Z")] }) });
    assert.equal(res.status, 401);
    for (const method of ["GET", "DELETE"]) {
      assert.equal((await fetch(`${base}/api/ingest/sms`, { method })).status, 401);
    }
  });

  test("uploads are rate-limited per user", async () => {
    assert.equal((await upload(priya, [sms("L1")], "/limited")).status, 200);
    assert.equal((await upload(priya, [sms("L2")], "/limited")).status, 200);
    const third = await upload(priya, [sms("L3")], "/limited");
    assert.equal(third.status, 429);
    assert.equal((await upload(ravi, [sms("L4")], "/limited")).status, 200);
  });
});

describe("SMS rows in the rest of the app", () => {
  test("they count in BUD's and Insights' figures", async () => {
    await upload(priya, [sms("S1", { amount: 300 }), sms("S2", { amount: 200 }), sms("S3", { amount: 1000, debited: false })]);
    const summary = await analyticsService.getSummary(priya.id, { startDate: daysAgo(10), endDate: daysAgo(0) });
    assert.equal(summary.spent, 500);
    assert.equal(summary.received, 1000);
  });

  test("like Gmail imports: category and notes can change, amount can't", async () => {
    await upload(priya, [sms("E1")]);
    const row = await prisma.transaction.findFirst({ where: { userId: priya.id, upiReference: "E1" } });

    const updated = await updateTransaction(priya.id, row.id, { category: "DINING", notes: "with Ravi" });
    assert.equal(updated.category, "DINING");
    await assert.rejects(updateTransaction(priya.id, row.id, { amount: 1 }), /EMAIL_TRANSACTION_READ_ONLY/);
  });

  test("like Gmail imports: can't be deleted one by one (it would come back)", async () => {
    await upload(priya, [sms("D1")]);
    const row = await prisma.transaction.findFirst({ where: { userId: priya.id, upiReference: "D1" } });
    await assert.rejects(deleteTransaction(priya.id, row.id), /EMAIL_TRANSACTION_READ_ONLY/);
  });
});

describe("summary and delete-all", () => {
  test("GET shows how much SMS data there is", async () => {
    assert.deepEqual(await (await call(priya, "GET")).json(), { count: 0, firstDate: null, lastDate: null });

    await upload(priya, [sms("G1", { date: daysAgo(30) }), sms("G2", { date: daysAgo(1) })]);
    await upload(ravi, [sms("G3", { date: daysAgo(90) })]);

    assert.deepEqual(await (await call(priya, "GET")).json(), { count: 2, firstDate: daysAgo(30), lastDate: daysAgo(1) });
  });

  test("DELETE removes only this user's SMS rows", async () => {
    await upload(priya, [sms("A1"), sms("A2")]);
    await upload(ravi, [sms("B1")]);
    await prisma.transaction.create({ data: { userId: priya.id, source: "MANUAL", amount: 10, debited: true, transactionDate: new Date() } });

    const res = await call(priya, "DELETE");
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { deleted: 2 });

    assert.deepEqual(
      (await prisma.transaction.findMany({ where: { userId: { in: [priya.id, ravi.id] } } })).map((r) => [r.userId === priya.id ? "priya" : "ravi", r.source]).sort(),
      [["priya", "MANUAL"], ["ravi", "SMS"]]
    );
  });
});
