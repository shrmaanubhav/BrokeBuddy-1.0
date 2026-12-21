import express from "express";

import { createChatHandler } from "../controllers/chat.controller.js";
import { ENGINES, createChatService } from "../services/chat.service.js";

/*
 * Local testing of BUD from the web app's dev mode, without a Google login or
 * database. The browser sends its mock transactions and nicknames; everything
 * after that is the real chat path: payee names, the Python service and Groq.
 *
 * Off unless DEV_CHAT_ENABLED=true, never mounted when NODE_ENV=production,
 * and only answers requests from this machine.
 *
 * It always uses the legacy engine: the agent reads the database through the
 * tool API, and the dev user has no database rows. So dev mode can't show
 * the agent's tools or Confirm cards; use a real login for those. Nothing is
 * stored either: no conversations, so each message stands alone.
 */

/** No database in dev mode: no history, nothing saved. */
const NO_CONVERSATIONS = {
  history: async () => [],
  addTurn: async () => null,
};

export const DEV_USER_ID = "dev-mode-user";

export const LIMITS = {
  transactions: 1000,
  nicknames: 1000,
};

export const isDevChatEnabled = (env = process.env) =>
  env.DEV_CHAT_ENABLED === "true" && env.NODE_ENV !== "production";

const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

/** Only requests made on this machine, never through another host or proxy. */
export const localOnly = (req, res, next) => {
  if (!LOOPBACK.has(req.socket?.remoteAddress)) {
    return res.status(403).json({ message: "Dev chat only accepts local requests" });
  }

  return next();
};

const isPlainObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/** Checks the mock data's shape; the query itself is checked by the chat handler. */
export const validateDevChatBody = (body) => {
  if (!isPlainObject(body)) {
    return "Expected a JSON object";
  }

  const { transactions = [], nicknames = {} } = body;

  if (!Array.isArray(transactions) || !transactions.every(isPlainObject)) {
    return "transactions must be a list of objects";
  }

  if (transactions.length > LIMITS.transactions) {
    return `At most ${LIMITS.transactions} transactions`;
  }

  if (!isPlainObject(nicknames) || !Object.values(nicknames).every((v) => typeof v === "string")) {
    return "nicknames must map UPI IDs to names";
  }

  if (Object.keys(nicknames).length > LIMITS.nicknames) {
    return `At most ${LIMITS.nicknames} nicknames`;
  }

  return null;
};

/** `parser` defaults to the real Python client; tests pass a stub. */
export const createDevChatHandler = ({ parser } = {}) => async (req, res) => {
  const problem = validateDevChatBody(req.body);
  if (problem) {
    return res.status(400).json({ message: problem });
  }

  const { transactions = [], nicknames = {} } = req.body;

  // Same service and handler as /api/chat, with the browser's mock data in
  // place of the database.
  const chatService = createChatService({
    transactions: { getTransactions: async () => transactions },
    nicknames: { getUserNicknamesMap: async () => nicknames },
    conversations: NO_CONVERSATIONS,
    engine: ENGINES.LEGACY,
    ...(parser ? { parser } : {}),
  });

  req.user = { id: DEV_USER_ID };
  return createChatHandler(chatService)(req, res);
};

export const createDevChatRouter = (options) => {
  const router = express.Router();
  router.post("/", localOnly, createDevChatHandler(options));
  return router;
};

export default createDevChatRouter();
