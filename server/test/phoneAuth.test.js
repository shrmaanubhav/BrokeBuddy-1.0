// Phone login: Firebase ID token checks, find-or-create by phone, and the
// endpoint's responses. Uses keys generated here: no Firebase, no network.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import jwt from "jsonwebtoken";

import { FirebaseTokenError, createFirebaseVerifier } from "../src/services/firebaseToken.service.js";
import { PhoneLoginError, cleanName, createPhoneAuthService } from "../src/services/phoneAuth.service.js";
import { createPhoneLoginHandler } from "../src/controllers/phoneAuth.controller.js";
import { fakeResponse } from "./helpers.js";

const PROJECT = "brokebuddy-test";
const NOW = Date.parse("2026-12-23T10:00:00Z");
const nowSeconds = Math.floor(NOW / 1000);

const keyPair = () =>
  crypto.generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });

const google = keyPair();
const attacker = keyPair();

const claims = (overrides = {}) => ({
  iss: `https://securetoken.google.com/${PROJECT}`,
  aud: PROJECT,
  sub: "firebase-uid-1",
  iat: nowSeconds - 30,
  exp: nowSeconds + 3600,
  auth_time: nowSeconds - 30,
  phone_number: "+919876500001",
  firebase: { sign_in_provider: "phone", identities: { phone: ["+919876500001"] } },
  ...overrides,
});

const signToken = (payload = claims(), { key = google.privateKey, kid = "key-1", algorithm = "RS256" } = {}) =>
  jwt.sign(payload, key, { algorithm, keyid: kid });

const verifierWith = ({ certs = { "key-1": google.publicKey }, maxAgeMs = 3_600_000, now = () => NOW, projectId = PROJECT } = {}) => {
  const fetches = [];
  const verifier = createFirebaseVerifier({
    projectId,
    now,
    fetchCerts: async () => {
      fetches.push(now());
      return { certs, maxAgeMs };
    },
  });
  return { verifier, fetches };
};

const rejectsWith = (promise, code) =>
  assert.rejects(promise, (err) => err instanceof FirebaseTokenError && err.code === code);

describe("Firebase ID token check", () => {
  test("a genuine phone sign-in gives the uid and phone", async () => {
    const { verifier } = verifierWith();
    assert.deepEqual(await verifier.verify(signToken()), { uid: "firebase-uid-1", phone: "+919876500001" });
  });

  test("works with Google's X.509 certificate format", { skip: !hasOpenssl() }, async () => {
    const dir = mkdtempSync(join(tmpdir(), "bb-cert-"));
    try {
      const keyFile = join(dir, "key.pem");
      const certFile = join(dir, "cert.pem");
      execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", keyFile, "-out", certFile, "-days", "1", "-subj", "/CN=test"], { stdio: "ignore" });
      const { verifier } = verifierWith({ certs: { "key-x": readFileSync(certFile, "utf8") } });
      const token = signToken(claims(), { key: readFileSync(keyFile, "utf8"), kid: "key-x" });
      assert.equal((await verifier.verify(token)).phone, "+919876500001");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("without FIREBASE_PROJECT_ID phone login is unavailable (the server still runs)", async () => {
    const { verifier } = verifierWith({ projectId: "" });
    assert.equal(verifier.configured(), false);
    await rejectsWith(verifier.verify(signToken()), "PHONE_LOGIN_UNAVAILABLE");
  });

  const refused = {
    "another Firebase project (audience)": () => signToken(claims({ aud: "someone-elses-project" })),
    "another issuer": () => signToken(claims({ iss: "https://securetoken.google.com/someone-elses-project" })),
    "signed with a key that isn't Google's": () => signToken(claims(), { key: attacker.privateKey }),
    "an unknown key id": () => signToken(claims(), { kid: "made-up" }),
    "HS256 signed with the public key as secret": () => signToken(claims(), { key: google.publicKey, algorithm: "HS256" }),
    "alg none": () => jwt.sign(claims(), null, { algorithm: "none" }),
    "issued in the future": () => signToken(claims({ iat: nowSeconds + 600 })),
    "authenticated in the future": () => signToken(claims({ auth_time: nowSeconds + 600 })),
    "no auth_time": () => signToken(claims({ auth_time: undefined })),
    "empty sub": () => signToken(claims({ sub: "" })),
    "not a JWT": () => "not-a-jwt",
    "too long": () => "x".repeat(5000),
  };

  for (const [name, make] of Object.entries(refused)) {
    test(`refused: ${name}`, async () => {
      const { verifier } = verifierWith();
      await rejectsWith(verifier.verify(make()), "PHONE_TOKEN_INVALID");
    });
  }

  test("refused: expired", async () => {
    const { verifier } = verifierWith();
    await rejectsWith(verifier.verify(signToken(claims({ exp: nowSeconds - 120 }))), "PHONE_TOKEN_EXPIRED");
  });

  const notPhone = {
    "a Google sign-in": claims({ firebase: { sign_in_provider: "google.com" }, phone_number: undefined }),
    "an anonymous sign-in with a phone claim": claims({ firebase: { sign_in_provider: "anonymous" } }),
    "a non-Indian number": claims({ phone_number: "+14155550100" }),
    "no number": claims({ phone_number: undefined }),
    "a malformed number": claims({ phone_number: "+91987650000" }),
  };

  for (const [name, payload] of Object.entries(notPhone)) {
    test(`refused: ${name}`, async () => {
      const { verifier } = verifierWith();
      await rejectsWith(verifier.verify(signToken(payload)), "PHONE_NOT_ALLOWED");
    });
  }

  test("certificates are cached for their max-age, then fetched again", async () => {
    let time = NOW;
    const { verifier, fetches } = verifierWith({ now: () => time, maxAgeMs: 10 * 60_000 });
    await verifier.verify(signToken());
    await verifier.verify(signToken());
    assert.equal(fetches.length, 1);

    time += 11 * 60_000;
    await verifier.verify(signToken(claims({ iat: Math.floor(time / 1000) - 5, auth_time: Math.floor(time / 1000) - 5, exp: Math.floor(time / 1000) + 3600 })));
    assert.equal(fetches.length, 2);
  });

  test("made-up key ids can't make the server fetch Google's certificates over and over", async () => {
    const { verifier, fetches } = verifierWith();
    await verifier.verify(signToken());
    for (let i = 0; i < 20; i += 1) {
      await rejectsWith(verifier.verify(signToken(claims(), { kid: `made-up-${i}` })), "PHONE_TOKEN_INVALID");
    }
    assert.equal(fetches.length, 1);
  });

  test("a rotated key is picked up after a minute", async () => {
    let time = NOW;
    let certs = { "key-1": google.publicKey };
    const fetches = [];
    const verifier = createFirebaseVerifier({
      projectId: PROJECT,
      now: () => time,
      fetchCerts: async () => (fetches.push(time), { certs, maxAgeMs: 3_600_000 }),
    });
    await verifier.verify(signToken());

    const next = keyPair();
    certs = { "key-1": google.publicKey, "key-2": next.publicKey };
    time += 61_000;
    const t = Math.floor(time / 1000);
    const token = signToken(claims({ iat: t - 5, auth_time: t - 5, exp: t + 3600 }), { key: next.privateKey, kid: "key-2" });
    assert.equal((await verifier.verify(token)).uid, "firebase-uid-1");
    assert.equal(fetches.length, 2);
  });
});

function hasOpenssl() {
  try {
    execFileSync("openssl", ["version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

describe("cleanName", () => {
  test("trims and collapses spaces", () => {
    assert.equal(cleanName("  Priya   Sharma "), "Priya Sharma");
  });

  for (const name of [undefined, null, "", "   ", 42, ["Priya"], "x".repeat(61)]) {
    test(`unusable: ${JSON.stringify(name)?.slice(0, 20)}`, () => {
      assert.equal(cleanName(name), null);
    });
  }
});

describe("phone login service", () => {
  const PHONE = "+919876500001";

  const setup = ({ existing = null, createError = null } = {}) => {
    const calls = { creates: [], finds: [], issued: [] };
    let stored = existing;
    const db = {
      user: {
        findUnique: async (args) => {
          calls.finds.push(args.where);
          return stored && stored.phone === args.where.phone ? stored : null;
        },
        create: async (args) => {
          calls.creates.push(args.data);
          if (createError) {
            stored = { id: "u-other", name: "Other", phone: PHONE };
            throw createError;
          }
          stored = { id: "u-new", ...args.data };
          return stored;
        },
      },
    };
    const service = createPhoneAuthService({
      db,
      verifier: { verify: async (token) => (token === "good" ? { uid: "fb-1", phone: PHONE } : Promise.reject(new FirebaseTokenError("bad"))) },
      sessions: { issue: async (userId, opts) => (calls.issued.push({ userId, ...opts }), { accessToken: "a", refreshToken: "r", expiresIn: 3600 }) },
    });
    return { service, calls };
  };

  test("a known number logs in to its account", async () => {
    const { service, calls } = setup({ existing: { id: "u-1", name: "Priya", phone: PHONE } });
    const result = await service.login({ idToken: "good", deviceName: "Pixel" });

    assert.deepEqual(result.user, { id: "u-1", name: "Priya", phone: PHONE });
    assert.equal(result.isNewUser, false);
    assert.equal(calls.creates.length, 0);
    assert.deepEqual(calls.issued, [{ userId: "u-1", deviceName: "Pixel" }]);
  });

  test("a new number without a name -> NAME_REQUIRED, nothing created", async () => {
    const { service, calls } = setup();
    await assert.rejects(service.login({ idToken: "good" }), (err) => err instanceof PhoneLoginError && err.code === "NAME_REQUIRED");
    assert.equal(calls.creates.length, 0);
    assert.equal(calls.issued.length, 0);
  });

  test("a new number with a name -> a phone-only account", async () => {
    const { service, calls } = setup();
    const result = await service.login({ idToken: "good", name: "  Priya  S " });

    assert.equal(result.isNewUser, true);
    assert.deepEqual(calls.creates, [{ name: "Priya S", phone: PHONE }]);
    assert.equal(calls.issued[0].userId, "u-new");
  });

  test("the account is chosen by the verified phone only", async () => {
    const { service, calls } = setup();
    await service.login({ idToken: "good", name: "Priya", phone: "+919999999999", userId: "someone", email: "x@example.test" });
    assert.deepEqual(calls.finds, [{ phone: PHONE }]);
    assert.deepEqual(calls.creates, [{ name: "Priya", phone: PHONE }]);
  });

  test("two signups at once for one number end in the same account", async () => {
    const { service } = setup({ createError: Object.assign(new Error("unique"), { code: "P2002" }) });
    const result = await service.login({ idToken: "good", name: "Priya" });
    assert.equal(result.user.id, "u-other");
    assert.equal(result.isNewUser, false);
  });

  test("a bad token never reaches the database", async () => {
    const { service, calls } = setup();
    await assert.rejects(service.login({ idToken: "bad", name: "Priya" }), FirebaseTokenError);
    assert.equal(calls.finds.length, 0);
  });
});

describe("POST /api/auth/phone/firebase", () => {
  const call = async (login, body) => {
    const res = fakeResponse();
    await createPhoneLoginHandler({ login })({ body }, res);
    return res;
  };

  const quietly = async (fn) => {
    const original = console.error;
    console.error = () => {};
    try {
      return await fn();
    } finally {
      console.error = original;
    }
  };

  test("200 with the user and tokens", async () => {
    const res = await call(async ({ idToken, name }) => ({ user: { id: "u", name, phone: "+919876500001" }, isNewUser: true, accessToken: "a", refreshToken: "r", seen: idToken }), { idToken: "t", name: "Priya" });
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.seen, "t");
    assert.equal(res.body.user.name, "Priya");
  });

  for (const body of [{}, null, { idToken: "" }, { idToken: 5 }]) {
    test(`no idToken -> 400: ${JSON.stringify(body)}`, async () => {
      const res = await call(async () => assert.fail("should not be called"), body);
      assert.equal(res.statusCode, 400);
    });
  }

  const cases = [
    [new PhoneLoginError("name", "NAME_REQUIRED"), 422, "NAME_REQUIRED"],
    [new FirebaseTokenError("bad"), 401, "PHONE_TOKEN_INVALID"],
    [new FirebaseTokenError("old", "PHONE_TOKEN_EXPIRED"), 401, "PHONE_TOKEN_EXPIRED"],
    [new FirebaseTokenError("country", "PHONE_NOT_ALLOWED"), 403, "PHONE_NOT_ALLOWED"],
    [new FirebaseTokenError("setup", "PHONE_LOGIN_UNAVAILABLE"), 503, "PHONE_LOGIN_UNAVAILABLE"],
  ];

  for (const [error, status, code] of cases) {
    test(`${code} -> ${status}`, async () => {
      const res = await call(async () => { throw error; }, { idToken: "t" });
      assert.equal(res.statusCode, status);
      assert.equal(res.body.code, code);
    });
  }

  test("anything else -> 500 without details", async () => {
    const res = await quietly(() => call(async () => { throw new Error("connect ECONNREFUSED db:5432 password=hunter2"); }, { idToken: "t" }));
    assert.equal(res.statusCode, 500);
    assert.doesNotMatch(JSON.stringify(res.body), /hunter2|ECONNREFUSED/);
  });
});
