import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { hkdfSync } from "node:crypto";
import jwt from "jsonwebtoken";

import {
  SCOPES,
  TOOL_CONTEXT_TTL_SECONDS,
  ToolContextError,
  mintToolContext,
  verifyToolContext,
} from "../src/internal/toolContext.js";

describe("tool context token", () => {
  test("round trip: names the user, request and scopes", () => {
    const token = mintToolContext({ userId: "user-1", requestId: "rid-1" });

    assert.deepEqual(verifyToolContext(token), { userId: "user-1", requestId: "rid-1", scopes: [SCOPES.READ] });
  });

  test("lives for about a minute", () => {
    const { iat, exp } = jwt.decode(mintToolContext({ userId: "user-1" }));

    assert.equal(exp - iat, TOOL_CONTEXT_TTL_SECONDS);
  });

  test("an expired token is refused", (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
    const token = mintToolContext({ userId: "user-1" });

    t.mock.timers.tick((TOOL_CONTEXT_TTL_SECONDS + 1) * 1000);

    assert.throws(() => verifyToolContext(token), { name: "ToolContextError", message: "Tool context expired" });
  });

  test("changing the user in the token breaks the signature", () => {
    const [header, , signature] = mintToolContext({ userId: "user-1" }).split(".");
    const forgedPayload = Buffer.from(JSON.stringify({ sub: "user-2", scopes: ["read"] })).toString("base64url");

    assert.throws(() => verifyToolContext(`${header}.${forgedPayload}.${signature}`), ToolContextError);
  });

  test("a token signed with INTERNAL_API_TOKEN (which Python has) is refused", () => {
    const forged = jwt.sign({ scopes: ["read"] }, process.env.INTERNAL_API_TOKEN, {
      subject: "user-2",
      issuer: "brokebuddy-server",
      audience: "bud-tools",
      expiresIn: 60,
    });

    assert.throws(() => verifyToolContext(forged), ToolContextError);
  });

  test("a login cookie is not a tool context", () => {
    // Same shape the auth service signs: { id } with JWT_SECRET.
    const loginToken = jwt.sign({ id: "user-1" }, process.env.JWT_SECRET, { expiresIn: "7d" });

    assert.throws(() => verifyToolContext(loginToken), ToolContextError);
  });

  test("a tool context is not a login cookie", () => {
    const token = mintToolContext({ userId: "user-1" });

    assert.throws(() => jwt.verify(token, process.env.JWT_SECRET));
  });

  test("a correctly signed token for another audience or issuer is refused", () => {
    // Guards against a future token type signed with the same derived key.
    const key = Buffer.from(hkdfSync("sha256", process.env.JWT_SECRET, Buffer.alloc(0), "bud-tool-context-v1", 32));
    const sign = (options) => jwt.sign({ scopes: ["read"] }, key, { subject: "user-1", expiresIn: 60, ...options });

    assert.doesNotThrow(() => verifyToolContext(sign({ issuer: "brokebuddy-server", audience: "bud-tools" })));
    assert.throws(() => verifyToolContext(sign({ issuer: "brokebuddy-server", audience: "something-else" })), ToolContextError);
    assert.throws(() => verifyToolContext(sign({ issuer: "someone-else", audience: "bud-tools" })), ToolContextError);
  });

  test("the 'none' algorithm is refused", () => {
    const unsigned = jwt.sign({ scopes: ["read"] }, null, {
      algorithm: "none",
      subject: "user-2",
      issuer: "brokebuddy-server",
      audience: "bud-tools",
    });

    assert.throws(() => verifyToolContext(unsigned), ToolContextError);
  });

  for (const token of [undefined, null, "", "not-a-jwt", 42]) {
    test(`malformed token ${JSON.stringify(token)} is refused`, () => {
      assert.throws(() => verifyToolContext(token), ToolContextError);
    });
  }

  test("minting needs a real user id", () => {
    for (const userId of [undefined, null, "", 5]) {
      assert.throws(() => mintToolContext({ userId }));
    }
  });
});
