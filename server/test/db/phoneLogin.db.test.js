// Phone (mobile) accounts against a real PostgreSQL: signup, login, the
// app's routes with a Bearer token, and that Google (web) accounts are
// untouched by the nullable email/googleId change.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import express from "express";
import cookieParser from "cookie-parser";
import jwt from "jsonwebtoken";

import prisma from "../../src/lib/prisma.js";
import profileRoutes from "../../src/routes/profile.routes.js";
import budgetRoutes from "../../src/routes/budget.routes.js";
import { createPhoneLoginHandler } from "../../src/controllers/phoneAuth.controller.js";
import { createFirebaseVerifier } from "../../src/services/firebaseToken.service.js";
import { createPhoneAuthService } from "../../src/services/phoneAuth.service.js";
import { findOrCreateGoogleUser, generateUserToken } from "../../src/services/auth.service.js";

const PROJECT = "brokebuddy-test";
const PHONE = "+919876500077";
const OTHER_PHONE = "+919876500078";

const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});

const firebaseToken = (phone, uid = `uid-${phone}`) => {
  const t = Math.floor(Date.now() / 1000);
  return jwt.sign(
    {
      iss: `https://securetoken.google.com/${PROJECT}`,
      aud: PROJECT,
      sub: uid,
      iat: t - 5,
      exp: t + 3600,
      auth_time: t - 5,
      phone_number: phone,
      firebase: { sign_in_provider: "phone" },
    },
    privateKey,
    { algorithm: "RS256", keyid: "k1" }
  );
};

let server;
let base;
let googleUser;

before(async () => {
  await prisma.user.deleteMany({ where: { phone: { in: [PHONE, OTHER_PHONE] } } });
  googleUser = await prisma.user.create({ data: { name: "Web Wendy", email: "wendy-p@example.test", googleId: "g-wendy-p" } });

  const service = createPhoneAuthService({
    verifier: createFirebaseVerifier({ projectId: PROJECT, fetchCerts: async () => ({ certs: { k1: publicKey }, maxAgeMs: 3_600_000 }) }),
  });

  const app = express();
  app.use(cookieParser());
  app.use(express.json());
  app.post("/api/auth/phone/firebase", createPhoneLoginHandler(service));
  app.use("/api/profile", profileRoutes);
  app.use("/api/budgets", budgetRoutes);
  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await prisma.user.deleteMany({ where: { OR: [{ phone: { in: [PHONE, OTHER_PHONE] } }, { googleId: { startsWith: "g-wendy-p" } }, { email: "nadia-p@example.test" }] } });
  await prisma.$disconnect();
});

const login = (body) =>
  fetch(`${base}/api/auth/phone/firebase`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

const authed = (path, accessToken, init = {}) =>
  fetch(base + path, { ...init, headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json", ...(init.headers ?? {}) } });

describe("phone signup and login", () => {
  let firstUserId;

  test("a new number without a name -> 422 NAME_REQUIRED, no account", async () => {
    const res = await login({ idToken: firebaseToken(PHONE) });
    assert.equal(res.status, 422);
    assert.equal((await res.json()).code, "NAME_REQUIRED");
    assert.equal(await prisma.user.count({ where: { phone: PHONE } }), 0);
  });

  test("with a name -> a phone-only account and a session", async () => {
    const res = await login({ idToken: firebaseToken(PHONE), name: " Priya ", deviceName: "Pixel 8" });
    assert.equal(res.status, 200);
    const body = await res.json();

    assert.equal(body.isNewUser, true);
    assert.deepEqual(Object.keys(body.user).sort(), ["id", "name", "phone"]);
    assert.equal(body.user.name, "Priya");
    assert.ok(body.accessToken && body.refreshToken);

    const row = await prisma.user.findUnique({ where: { phone: PHONE } });
    assert.equal(row.email, null);
    assert.equal(row.googleId, null);
    assert.equal(row.googleRefreshToken, null);
    assert.equal((await prisma.refreshToken.findFirst({ where: { userId: row.id } })).deviceName, "Pixel 8");
    firstUserId = row.id;
  });

  test("logging in again -> the same account; a new name is ignored", async () => {
    const res = await login({ idToken: firebaseToken(PHONE), name: "Someone Else" });
    const body = await res.json();
    assert.equal(body.isNewUser, false);
    assert.equal(body.user.id, firstUserId);
    assert.equal(body.user.name, "Priya");
  });

  test("another number -> another account", async () => {
    const body = await (await login({ idToken: firebaseToken(OTHER_PHONE), name: "Ravi" })).json();
    assert.notEqual(body.user.id, firstUserId);
  });

  test("a token from another Firebase project is refused", async () => {
    const t = Math.floor(Date.now() / 1000);
    const foreign = jwt.sign(
      { iss: "https://securetoken.google.com/other", aud: "other", sub: "x", iat: t, exp: t + 3600, auth_time: t, phone_number: PHONE, firebase: { sign_in_provider: "phone" } },
      privateKey,
      { algorithm: "RS256", keyid: "k1" }
    );
    assert.equal((await login({ idToken: foreign, name: "Mallory" })).status, 401);
  });
});

describe("a phone account using the app", () => {
  let accessToken;
  let userId;

  before(async () => {
    const body = await (await login({ idToken: firebaseToken(PHONE), name: "Priya" })).json();
    accessToken = body.accessToken;
    userId = body.user.id;
  });

  test("/api/profile/me shows the phone and no email", async () => {
    const res = await authed("/api/profile/me", accessToken);
    assert.equal(res.status, 200);
    const text = JSON.stringify(await res.json());
    assert.match(text, /\+919876500077/);
    assert.match(text, /"email":null/);
  });

  test("budgets work with the Bearer token", async () => {
    const put = await authed("/api/budgets", accessToken, { method: "PUT", body: JSON.stringify({ period: "MONTHLY", amount: 4000 }) });
    assert.equal(put.status, 200);
    assert.equal(await prisma.budget.count({ where: { userId } }), 1);
  });

  test("Gmail sync -> clear 400, not a crash", async () => {
    const res = await authed("/api/profile/sync-transactions", accessToken, { method: "POST" });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).code, "GMAIL_NOT_CONNECTED");
  });
});

describe("Google (web) accounts after the change", () => {
  test("a Google login finds its account by googleId, as before", async () => {
    const user = await findOrCreateGoogleUser({ googleId: "g-wendy-p", email: "wendy-p@example.test", name: "Web Wendy" });
    assert.equal(user.id, googleUser.id);
  });

  test("a new Google login creates a Google account, never a phone one", async () => {
    const user = await findOrCreateGoogleUser({ googleId: "g-wendy-p-2", email: "nadia-p@example.test", name: "Nadia" });
    assert.equal(user.phone, null);
    assert.equal(user.email, "nadia-p@example.test");
  });

  test("a Google login with no email can't land in a phone account", async () => {
    const phoneUser = await prisma.user.findUnique({ where: { phone: PHONE } });
    const user = await findOrCreateGoogleUser({ googleId: "g-wendy-p-3", email: undefined, name: "No Email" }).catch(() => null);
    assert.notEqual(user?.id, phoneUser.id);
    if (user) await prisma.user.delete({ where: { id: user.id } });
  });

  test("the web cookie still works on /api/profile/me", async () => {
    const res = await fetch(`${base}/api/profile/me`, { headers: { cookie: `token=${generateUserToken(googleUser)}` } });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.match(JSON.stringify(body), /wendy-p@example\.test/);
  });

  test("email and phone stay unique", async () => {
    await assert.rejects(prisma.user.create({ data: { name: "Dup", email: "wendy-p@example.test", googleId: "g-dup" } }), { code: "P2002" });
    await assert.rejects(prisma.user.create({ data: { name: "Dup", phone: PHONE } }), { code: "P2002" });
  });
});

test("deleting a phone account removes its sessions", async () => {
  const user = await prisma.user.findUnique({ where: { phone: OTHER_PHONE } });
  assert.ok(await prisma.refreshToken.count({ where: { userId: user.id } }));
  await prisma.user.delete({ where: { id: user.id } });
  assert.equal(await prisma.refreshToken.count({ where: { userId: user.id } }), 0);
});
