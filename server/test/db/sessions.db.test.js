// Mobile sessions against a real PostgreSQL: issue, rotate, reuse detection,
// revoke, expiry, and a Bearer access token on a real route.
import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import cookieParser from "cookie-parser";

import prisma from "../../src/lib/prisma.js";
import budgetRoutes from "../../src/routes/budget.routes.js";
import { createRefreshHandler, createRevokeHandler } from "../../src/controllers/token.controller.js";
import {
  REFRESH_TOKEN_DAYS,
  SessionError,
  createSessionService,
  hashToken,
  sessionService,
} from "../../src/services/session.service.js";

let alice;
let bob;
let server;
let base;

before(async () => {
  alice = await prisma.user.create({ data: { name: "Alice S", email: "alice-s@example.test", googleId: "g-alice-s" } });
  bob = await prisma.user.create({ data: { name: "Bob S", email: "bob-s@example.test", googleId: "g-bob-s" } });

  const app = express();
  app.use(cookieParser());
  app.use(express.json());
  app.post("/api/auth/token/refresh", createRefreshHandler());
  app.post("/api/auth/token/revoke", createRevokeHandler());
  app.use("/api/budgets", budgetRoutes);
  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

beforeEach(async () => {
  await prisma.refreshToken.deleteMany({ where: { userId: { in: [alice.id, bob.id] } } });
  await prisma.budget.deleteMany({ where: { userId: { in: [alice.id, bob.id] } } });
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await prisma.user.deleteMany({ where: { id: { in: [alice.id, bob.id] } } });
  await prisma.$disconnect();
});

const rejects = (promise, code) =>
  assert.rejects(promise, (err) => err instanceof SessionError && err.code === code);

const post = (path, body, headers = {}) =>
  fetch(base + path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

describe("issue", () => {
  test("stores only a hash, for the right user, expiring in 60 days", async () => {
    const before = Date.now();
    const pair = await sessionService.issue(alice.id, { deviceName: "  Pixel 8  " });

    assert.equal(pair.expiresIn, 3600);
    assert.ok(pair.accessToken && pair.refreshToken);

    const rows = await prisma.refreshToken.findMany({ where: { userId: alice.id } });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].tokenHash, hashToken(pair.refreshToken));
    assert.notEqual(rows[0].tokenHash, pair.refreshToken);
    assert.equal(rows[0].deviceName, "Pixel 8");

    const days = (rows[0].expiresAt.getTime() - before) / 86_400_000;
    assert.ok(days > REFRESH_TOKEN_DAYS - 0.01 && days < REFRESH_TOKEN_DAYS + 0.01);
    assert.equal(new Date(pair.refreshExpiresAt).getTime(), rows[0].expiresAt.getTime());
  });

  test("each login is its own family", async () => {
    await sessionService.issue(alice.id);
    await sessionService.issue(alice.id);
    const families = new Set((await prisma.refreshToken.findMany({ where: { userId: alice.id } })).map((r) => r.familyId));
    assert.equal(families.size, 2);
  });

  test("a new login clears the user's expired tokens, not other users'", async () => {
    const past = createSessionService({ now: () => new Date(Date.now() - (REFRESH_TOKEN_DAYS + 1) * 86_400_000) });
    await past.issue(alice.id);
    await past.issue(bob.id);

    await sessionService.issue(alice.id);

    assert.equal(await prisma.refreshToken.count({ where: { userId: alice.id } }), 1);
    assert.equal(await prisma.refreshToken.count({ where: { userId: bob.id } }), 1);
  });
});

describe("refresh", () => {
  test("rotates: a new pair, and the old refresh token is used up", async () => {
    const first = await sessionService.issue(alice.id, { deviceName: "Pixel" });
    const second = await sessionService.refresh(first.refreshToken);

    assert.notEqual(second.refreshToken, first.refreshToken);

    const oldRow = await prisma.refreshToken.findUnique({ where: { tokenHash: hashToken(first.refreshToken) } });
    const newRow = await prisma.refreshToken.findUnique({ where: { tokenHash: hashToken(second.refreshToken) } });
    assert.ok(oldRow.usedAt);
    assert.equal(newRow.usedAt, null);
    assert.equal(newRow.familyId, oldRow.familyId);
    assert.equal(newRow.userId, alice.id);
    assert.equal(newRow.deviceName, "Pixel");

    const third = await sessionService.refresh(second.refreshToken);
    assert.ok(third.refreshToken);
  });

  test("reusing an old token revokes the whole login, including the newest token", async () => {
    const first = await sessionService.issue(alice.id);
    const second = await sessionService.refresh(first.refreshToken);

    await rejects(sessionService.refresh(first.refreshToken), "REFRESH_REUSED");
    await rejects(sessionService.refresh(second.refreshToken), "REFRESH_INVALID");
  });

  test("reuse in one login doesn't touch the user's other logins", async () => {
    const phone = await sessionService.issue(alice.id);
    const tablet = await sessionService.issue(alice.id);
    await sessionService.refresh(phone.refreshToken);
    await rejects(sessionService.refresh(phone.refreshToken), "REFRESH_REUSED");

    assert.ok((await sessionService.refresh(tablet.refreshToken)).refreshToken);
  });

  test("two refreshes at once with the same token: one wins, then the login is revoked", async () => {
    const first = await sessionService.issue(alice.id);
    const results = await Promise.allSettled([
      sessionService.refresh(first.refreshToken),
      sessionService.refresh(first.refreshToken),
    ]);

    const won = results.filter((r) => r.status === "fulfilled");
    assert.equal(won.length, 1);
    assert.equal(results.find((r) => r.status === "rejected").reason.code, "REFRESH_REUSED");
    await rejects(sessionService.refresh(won[0].value.refreshToken), "REFRESH_INVALID");
  });

  test("expired -> REFRESH_EXPIRED", async () => {
    const past = createSessionService({ now: () => new Date(Date.now() - (REFRESH_TOKEN_DAYS + 1) * 86_400_000) });
    const old = await past.issue(alice.id);
    await rejects(sessionService.refresh(old.refreshToken), "REFRESH_EXPIRED");
  });

  test("unknown or empty token -> rejected", async () => {
    await rejects(sessionService.refresh("made-up"), "REFRESH_INVALID");
    await rejects(sessionService.refresh(""), "REFRESH_INVALID");
  });
});

describe("revoke", () => {
  test("ends that login only", async () => {
    const phone = await sessionService.issue(alice.id);
    const tablet = await sessionService.issue(alice.id);

    await sessionService.revoke(phone.refreshToken);

    await rejects(sessionService.refresh(phone.refreshToken), "REFRESH_INVALID");
    assert.ok((await sessionService.refresh(tablet.refreshToken)).refreshToken);
  });

  test("a revoked rotation chain stays revoked", async () => {
    const first = await sessionService.issue(alice.id);
    const second = await sessionService.refresh(first.refreshToken);
    await sessionService.revoke(first.refreshToken);
    await rejects(sessionService.refresh(second.refreshToken), "REFRESH_INVALID");
  });

  test("unknown tokens are ignored", async () => {
    await sessionService.revoke("made-up");
  });
});

test("deleting the account deletes its refresh tokens", async () => {
  const temp = await prisma.user.create({ data: { name: "Temp", email: "temp-s@example.test", googleId: "g-temp-s" } });
  await sessionService.issue(temp.id);
  await prisma.user.delete({ where: { id: temp.id } });
  assert.equal(await prisma.refreshToken.count({ where: { userId: temp.id } }), 0);
});

describe("over HTTP", () => {
  test("Bearer access token works on a real route, for that user only", async () => {
    await prisma.budget.create({ data: { userId: bob.id, period: "MONTHLY", scopeKey: "ALL", amount: 999 } });
    await prisma.budget.create({ data: { userId: alice.id, period: "MONTHLY", scopeKey: "ALL", amount: 5000 } });
    const { accessToken } = await sessionService.issue(alice.id);

    const res = await fetch(`${base}/api/budgets`, { headers: { authorization: `Bearer ${accessToken}` } });
    assert.equal(res.status, 200);
    const text = JSON.stringify(await res.json());
    assert.match(text, /5000/);
    assert.doesNotMatch(text, /999/);
  });

  test("refresh -> new pair; the new access token works; reuse -> 401", async () => {
    const first = await sessionService.issue(alice.id);

    const res = await post("/api/auth/token/refresh", { refreshToken: first.refreshToken });
    assert.equal(res.status, 200);
    const pair = await res.json();
    assert.deepEqual(Object.keys(pair).sort(), ["accessToken", "expiresIn", "refreshExpiresAt", "refreshToken"]);

    const budgets = await fetch(`${base}/api/budgets`, { headers: { authorization: `Bearer ${pair.accessToken}` } });
    assert.equal(budgets.status, 200);

    const reused = await post("/api/auth/token/refresh", { refreshToken: first.refreshToken });
    assert.equal(reused.status, 401);
    assert.equal((await reused.json()).code, "REFRESH_REUSED");
  });

  test("revoke -> 204, then refresh -> 401", async () => {
    const { refreshToken } = await sessionService.issue(alice.id);
    assert.equal((await post("/api/auth/token/revoke", { refreshToken })).status, 204);
    assert.equal((await post("/api/auth/token/refresh", { refreshToken })).status, 401);
  });

  test("a refresh token is not an access token", async () => {
    const { refreshToken } = await sessionService.issue(alice.id);
    const original = console.error;
    console.error = () => {};
    try {
      const res = await fetch(`${base}/api/budgets`, { headers: { authorization: `Bearer ${refreshToken}` } });
      assert.equal(res.status, 403);
    } finally {
      console.error = original;
    }
  });
});
