import test from "node:test";
import assert from "node:assert/strict";

import { ACTION_STATES, actionFromAnswer, actionOutcome } from "./pendingAction.js";

test("an answer with a proposal gets a pending card", () => {
  const card = actionFromAnswer({ response: "Confirm?", pendingAction: { id: "a1", kind: "CREATE_TRANSACTION", summary: "Add ₹250.00 …" } });
  assert.equal(card.state, ACTION_STATES.PENDING);
  assert.equal(card.summary, "Add ₹250.00 …");
  assert.equal(actionFromAnswer({ response: "hi", pendingAction: null }), undefined);
  assert.equal(actionFromAnswer({ response: "hi" }), undefined);
});

test("confirm and cancel use the server's message", () => {
  assert.deepEqual(actionOutcome("confirm", { data: { status: "done", message: "Added ₹250.00 …" } }), {
    state: ACTION_STATES.DONE,
    note: "Added ₹250.00 …",
    changed: true,
  });
  assert.deepEqual(actionOutcome("cancel", { data: { status: "cancelled", message: "Cancelled. Nothing was changed." } }), {
    state: ACTION_STATES.CANCELLED,
    note: "Cancelled. Nothing was changed.",
    changed: false,
  });
});

test("refusals close the card; being offline lets the user retry", () => {
  const expired = actionOutcome("confirm", { error: { response: { status: 410, data: { message: "That change expired." } } } });
  assert.deepEqual(expired, { state: ACTION_STATES.CLOSED, note: "That change expired.", changed: false });

  const offline = actionOutcome("confirm", { error: {} });
  assert.equal(offline.state, ACTION_STATES.PENDING);
  assert.equal(offline.changed, false);
});
