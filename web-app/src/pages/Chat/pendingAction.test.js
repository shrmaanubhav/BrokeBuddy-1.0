import test from "node:test";
import assert from "node:assert/strict";

import { ACTION_STATES, TRANSACTIONS_CHANGED_EVENT, actionFromAnswer, actionOutcome, announceTransactionsChanged, kindText, timeLeft } from "./pendingAction.js";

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

test("delete cards are marked as dangerous and say Delete", () => {
  assert.deepEqual(kindText("DELETE_TRANSACTION"), { title: "Delete transaction", confirm: "Delete", danger: true });
  assert.equal(kindText("CREATE_TRANSACTION").danger, false);
  assert.equal(kindText("SOMETHING_NEW").confirm, "Confirm");
});

test("time left until the card expires", () => {
  const now = Date.parse("2026-12-21T10:00:00Z");
  assert.equal(timeLeft("2026-12-21T10:09:30Z", now), "10 min left");
  assert.equal(timeLeft("2026-12-21T10:00:45Z", now), "45 s left");
  assert.equal(timeLeft("2026-12-21T10:00:00Z", now), null);
  assert.equal(timeLeft("not a date", now), null);
});

test("a confirmed change clears the transactions cache and tells open pages", () => {
  const removed = [];
  const events = [];
  const win = {
    localStorage: { removeItem: (key) => removed.push(key) },
    CustomEvent: class { constructor(type) { this.type = type; } },
    dispatchEvent: (event) => events.push(event.type),
  };

  announceTransactionsChanged(win);

  assert.deepEqual(removed, ["transactions_cache", "transactions_time"]);
  assert.deepEqual(events, [TRANSACTIONS_CHANGED_EVENT]);
});
