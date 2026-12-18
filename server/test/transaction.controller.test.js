import { test, describe, mock } from "node:test";
import assert from "node:assert/strict";

import { createTransactionHandlers } from "../src/controllers/transaction.controller.js";
import { ValidationError } from "../src/services/transaction.validation.js";
import { fakeResponse } from "./helpers.js";

const request = (overrides = {}) => ({ user: { id: "user-1" }, body: {}, query: {}, params: { id: "t1" }, ...overrides });

const invalid = () => {
  throw new ValidationError({ amount: "Amount is required." });
};

describe("transaction handlers: validation errors become 400", () => {
  for (const [handler, service] of [
    ["createTransaction", { createTransaction: async () => invalid() }],
    ["updateTransaction", { updateTransaction: async () => invalid() }],
    ["searchTransactions", { searchTransactions: async () => invalid() }],
  ]) {
    test(handler, async (t) => {
      const errorLog = t.mock.method(console, "error", () => {});
      const res = fakeResponse();

      await createTransactionHandlers(service)[handler](request(), res);

      assert.equal(res.statusCode, 400);
      assert.deepEqual(res.body, {
        message: "Invalid transaction details",
        code: "VALIDATION_ERROR",
        fields: { amount: "Amount is required." },
      });
      assert.equal(errorLog.mock.callCount(), 0, "user mistakes are not logged as server errors");
    });
  }
});

describe("transaction handlers: other outcomes unchanged", () => {
  test("create passes the authenticated user and body, returns 201", async () => {
    const createTransaction = mock.fn(async () => ({ id: "new" }));
    const res = fakeResponse();

    await createTransactionHandlers({ createTransaction }).createTransaction(request({ body: { amount: 5 } }), res);

    assert.deepEqual(createTransaction.mock.calls[0].arguments, ["user-1", { amount: 5 }]);
    assert.equal(res.statusCode, 201);
    assert.deepEqual(res.body, { message: "Transaction created successfully", transaction: { id: "new" } });
  });

  test("update not found is still 404", async (t) => {
    t.mock.method(console, "error", () => {});
    const res = fakeResponse();

    await createTransactionHandlers({
      updateTransaction: async () => {
        throw new Error("TRANSACTION_NOT_FOUND");
      },
    }).updateTransaction(request(), res);

    assert.equal(res.statusCode, 404);
  });

  test("updating an email transaction is still 403", async (t) => {
    t.mock.method(console, "error", () => {});
    const res = fakeResponse();

    await createTransactionHandlers({
      updateTransaction: async () => {
        throw new Error("EMAIL_TRANSACTION_READ_ONLY");
      },
    }).updateTransaction(request(), res);

    assert.equal(res.statusCode, 403);
  });

  test("unexpected errors are still 500, logged but not sent to the client", async (t) => {
    const errorLog = t.mock.method(console, "error", () => {});
    const res = fakeResponse();

    await createTransactionHandlers({
      createTransaction: async () => {
        throw new Error("connect ECONNREFUSED db.internal:5432");
      },
    }).createTransaction(request(), res);

    assert.equal(res.statusCode, 500);
    assert.deepEqual(res.body, { message: "Failed to create transaction" });
    assert.equal(errorLog.mock.callCount(), 1);
  });
});

describe("controllers never send raw error messages to the client", () => {
  test("no controller puts error.message in a response", async () => {
    const { readdir, readFile } = await import("node:fs/promises");
    const dir = new URL("../src/controllers/", import.meta.url);
    const leaks = [];

    for (const file of await readdir(dir)) {
      const source = await readFile(new URL(file, dir), "utf8");
      source.split("\n").forEach((line, index) => {
        if (/\berror:\s*(err|error|e)\.(message|stack)\b/.test(line)) {
          leaks.push(`${file}:${index + 1}: ${line.trim()}`);
        }
      });
    }

    assert.deepEqual(leaks, []);
  });
});
