import { hkdfSync } from "node:crypto";
import jwt from "jsonwebtoken";

/*
 * The tool-context token says which user a BUD tool call is for.
 *
 * Express creates it for each chat request after the user has logged in, and
 * Python passes it back unchanged with every tool call. Python can't create
 * one: the key is derived from JWT_SECRET, which only Express has (Python has
 * INTERNAL_API_TOKEN, which only proves the call comes from the Python
 * service). So the user can never be chosen by Python or by the LLM.
 *
 * The key is derived rather than JWT_SECRET itself, and the audience differs,
 * so a login cookie can't be used as a tool context and a tool context can't
 * be used as a login cookie.
 */

const ISSUER = "brokebuddy-server";
const AUDIENCE = "bud-tools";
const KEY_INFO = "bud-tool-context-v1";

// A chat request gives up after 30 s; tokens don't need to outlive it by much.
export const TOOL_CONTEXT_TTL_SECONDS = 60;

export const SCOPES = Object.freeze({
  READ: "read",
  // Prepare a change for the user to confirm. Nothing in the tool API can
  // carry a change out; only the user's Confirm does.
  PROPOSE: "propose",
});

const signingKey = () => {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error("JWT_SECRET must be set to sign tool contexts");
  }
  return Buffer.from(hkdfSync("sha256", secret, Buffer.alloc(0), KEY_INFO, 32));
};

export class ToolContextError extends Error {
  constructor(message = "Invalid tool context") {
    super(message);
    this.name = "ToolContextError";
  }
}

/** A token for one chat request by one authenticated user. */
export const mintToolContext = ({ userId, requestId, scopes = [SCOPES.READ] }) => {
  if (typeof userId !== "string" || !userId) {
    throw new Error("mintToolContext needs the authenticated user's id");
  }

  return jwt.sign({ rid: requestId ?? null, scopes }, signingKey(), {
    algorithm: "HS256",
    subject: userId,
    issuer: ISSUER,
    audience: AUDIENCE,
    expiresIn: TOOL_CONTEXT_TTL_SECONDS,
  });
};

/** { userId, requestId, scopes }, or throws ToolContextError. */
export const verifyToolContext = (token) => {
  if (typeof token !== "string" || !token) {
    throw new ToolContextError("Missing tool context");
  }

  let payload;
  try {
    payload = jwt.verify(token, signingKey(), {
      algorithms: ["HS256"],
      issuer: ISSUER,
      audience: AUDIENCE,
    });
  } catch (error) {
    throw new ToolContextError(error.name === "TokenExpiredError" ? "Tool context expired" : "Invalid tool context");
  }

  if (typeof payload.sub !== "string" || !payload.sub) {
    throw new ToolContextError("Invalid tool context");
  }

  return {
    userId: payload.sub,
    requestId: typeof payload.rid === "string" ? payload.rid : null,
    scopes: Array.isArray(payload.scopes) ? payload.scopes.filter((s) => typeof s === "string") : [],
  };
};
