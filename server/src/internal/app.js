import { timingSafeEqual } from "node:crypto";
import express from "express";

import * as transactionService from "../services/transaction.service.js";
import * as nicknameService from "../services/nickname.service.js";
import { analyticsService } from "../services/analytics.service.js";
import { pendingActionService } from "../services/pendingAction.service.js";
import { budgetService } from "../services/budget.service.js";
import { ValidationError } from "../services/transaction.validation.js";
import { ToolArgumentError, parseToolArgs, toJsonSchema } from "./toolArgs.js";
import { ToolContextError, verifyToolContext } from "./toolContext.js";
import { transactionTools } from "./tools/transactions.js";
import { analyticsTools } from "./tools/analytics.js";
import { actionTools } from "./tools/actions.js";
import { budgetTools } from "./tools/budgets.js";

/*
 * Internal tool API: how BUD's Python agent runs tools. Served on its own
 * port, reachable only on the Docker network, never from the browser.
 *
 *   GET  /internal/tools          -> tool definitions for the model
 *   POST /internal/tools/:name    -> run one tool: { args } -> { result }
 *
 * Every request needs X-Internal-Token (it comes from the Python service).
 * Running a tool also needs X-Tool-Context, which names the user.
 */

export const DEFAULT_TOOLS = [...transactionTools, ...analyticsTools, ...actionTools, ...budgetTools];

export const DEFAULT_SERVICES = {
  transactions: transactionService,
  nicknames: nicknameService,
  analytics: analyticsService,
  actions: pendingActionService,
  budgets: budgetService,
};

const sameSecret = (given, expected) => {
  if (typeof given !== "string" || !expected) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
};

const fail = (res, status, code, message, extra = {}) =>
  res.status(status).json({ error: { code, message, ...extra } });

/** Name, description and JSON schema of each tool, as the model sees them. */
export const toolDefinitions = (tools) =>
  tools.map(({ name, description, params }) => ({ name, description, parameters: toJsonSchema(params) }));

export const createInternalApp = ({
  tools = DEFAULT_TOOLS,
  services = DEFAULT_SERVICES,
  internalToken = process.env.INTERNAL_API_TOKEN,
  log = console,
} = {}) => {
  if (!internalToken || internalToken.length < 32) {
    throw new Error("INTERNAL_API_TOKEN must be set (at least 32 characters) for the internal tool API");
  }

  const byName = new Map(tools.map((tool) => [tool.name, tool]));
  const definitions = toolDefinitions(tools);

  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "32kb" }));

  app.use((req, res, next) => {
    if (!sameSecret(req.get("X-Internal-Token"), internalToken)) {
      return fail(res, 401, "INTERNAL_AUTH_FAILED", "Missing or wrong internal token");
    }
    return next();
  });

  app.get("/internal/tools", (_req, res) => res.json({ tools: definitions }));

  app.post("/internal/tools/:name", async (req, res) => {
    const started = Date.now();
    const tool = byName.get(req.params.name);
    let context = null;

    const finish = (status, outcome) => {
      // No arguments or results in logs: they hold the user's financial data.
      log.info?.(
        `[tool] rid=${context?.requestId ?? "-"} tool=${req.params.name} status=${status} outcome=${outcome} ms=${Date.now() - started}`
      );
    };

    try {
      context = verifyToolContext(req.get("X-Tool-Context"));
    } catch (error) {
      finish(401, "bad_context");
      return fail(res, 401, "TOOL_CONTEXT_INVALID", error instanceof ToolContextError ? error.message : "Invalid tool context");
    }

    if (!tool) {
      finish(404, "unknown_tool");
      return fail(res, 404, "UNKNOWN_TOOL", `There is no tool named ${req.params.name}`);
    }

    if (!context.scopes.includes(tool.scope)) {
      finish(403, "scope");
      return fail(res, 403, "TOOL_NOT_ALLOWED", `This request may not use ${tool.name}`);
    }

    try {
      const args = parseToolArgs(req.body?.args, tool.params);
      const result = await tool.handler(context.userId, args, { services, requestId: context.requestId });
      finish(200, "ok");
      return res.json({ result });
    } catch (error) {
      if (error instanceof ToolArgumentError || error instanceof ValidationError) {
        finish(422, "invalid_args");
        return fail(res, 422, "INVALID_ARGUMENTS", "Some arguments are invalid", { fields: error.fields });
      }

      log.error?.(`[tool] rid=${context.requestId ?? "-"} tool=${tool.name} failed:`, error);
      finish(500, "error");
      return fail(res, 500, "TOOL_FAILED", "The tool failed");
    }
  });

  app.use((_req, res) => fail(res, 404, "NOT_FOUND", "Not found"));

  // Malformed JSON and oversized bodies.
  app.use((error, _req, res, _next) => {
    const status = error.status === 413 ? 413 : 400;
    return fail(res, status, status === 413 ? "BODY_TOO_LARGE" : "BAD_REQUEST", "Request body could not be read");
  });

  return app;
};
