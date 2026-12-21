import axios from "axios";

// Shared secret with the Python service; it rejects requests without it.
const MIN_TOKEN_LENGTH = 32;
const INTERNAL_API_TOKEN = process.env.INTERNAL_API_TOKEN ?? "";

if (INTERNAL_API_TOKEN.length < MIN_TOKEN_LENGTH) {
  throw new Error(
    `INTERNAL_API_TOKEN must be set to a random value of at least ${MIN_TOKEN_LENGTH} characters ` +
      "(generate one with: openssl rand -hex 32). It must match the Python service."
  );
}

const parserApi = axios.create({
  baseURL: process.env.PYTHON_API_URL,
  timeout: 30000,
  headers: {
    "X-Internal-Token": INTERNAL_API_TOKEN,
  },
});

/**
 * A failed call to the Python assistant, with the reason kept in `code`:
 * ASSISTANT_TIMEOUT, ASSISTANT_UNAVAILABLE, ASSISTANT_BUSY,
 * INTERNAL_AUTH_FAILED or ASSISTANT_ERROR.
 */
export class AssistantError extends Error {
  constructor(code, { status = null, cause = null } = {}) {
    super(code);
    this.name = "AssistantError";
    this.code = code;
    this.upstreamStatus = status;
    this.cause = cause;
  }
}

export const classifyFailure = (err) => {
  if (err.code === "ECONNABORTED" || err.code === "ETIMEDOUT") {
    return "ASSISTANT_TIMEOUT";
  }

  if (!err.response) {
    return "ASSISTANT_UNAVAILABLE";
  }

  if (err.response.status === 401) {
    return "INTERNAL_AUTH_FAILED";
  }

  if (err.response.status === 503) {
    return "ASSISTANT_BUSY";
  }

  return "ASSISTANT_ERROR";
};

export const parseExpenses = async (payload) => {
  try {
    const { data } = await parserApi.post("/expense", payload);
    const transactions = data.Transactions ?? data.transactions ?? [];
    console.log(`Gmail parser returned ${transactions.length} transactions`);
    return transactions;
  } catch (err) {
    console.error(
      "Gmail parser request failed:",
      classifyFailure(err),
      err.response?.status ?? err.code ?? err.message
    );
    // Kept for backward compatibility with existing callers.
    throw new Error("PARSER_UNAVAILABLE");
  }
};

const postChat = (path) => async (payload, { requestId } = {}) => {
  try {
    const { data } = await parserApi.post(path, payload, {
      headers: requestId ? { "X-Request-ID": requestId } : {},
    });
    return data;
  } catch (err) {
    throw new AssistantError(classifyFailure(err), {
      status: err.response?.status ?? null,
      cause: err,
    });
  }
};

/** The current pipeline: Express sends the user's transactions. */
export const chat = postChat("/chat");

/** The tool-calling agent: Express sends a tool context instead of data. */
export const agentChat = postChat("/agent/chat");
