import React, { useEffect, useState } from "react";
import { ACTION_STATES, kindText, timeLeft } from "./pendingAction";

const STATUS_TEXT = {
  [ACTION_STATES.DONE]: "Done",
  [ACTION_STATES.CANCELLED]: "Cancelled",
  [ACTION_STATES.CLOSED]: "No longer available",
};

/**
 * Confirm / Cancel for a change BUD prepared. Nothing changes until the
 * user presses Confirm; the server then reports what happened in the chat.
 */
export default function ActionCard({ action, onConfirm, onCancel, onExpire }) {
  const text = kindText(action.kind);
  const waiting = action.state === ACTION_STATES.PENDING || action.state === ACTION_STATES.WORKING;
  const working = action.state === ACTION_STATES.WORKING;
  const [left, setLeft] = useState(() => timeLeft(action.expiresAt));

  // Count down while it waits; when it runs out the server would refuse anyway.
  useEffect(() => {
    if (!waiting) return undefined;
    const tick = () => {
      const next = timeLeft(action.expiresAt);
      setLeft(next);
      if (next === null && action.state === ACTION_STATES.PENDING) onExpire?.();
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [waiting, action.expiresAt, action.state, onExpire]);

  const status = !waiting ? STATUS_TEXT[action.state] : working ? "Working…" : left;

  return (
    <div
      className={`action-card action-card--${action.state}${text.danger ? " action-card--danger" : ""}`}
      role="group"
      aria-label={text.title}
    >
      <p className="action-card-title">{text.title}</p>
      <p className="action-card-summary">{action.summary}</p>
      {waiting && (
        <div className="action-card-buttons">
          <button type="button" className="action-card-confirm" onClick={onConfirm} disabled={working}>
            {text.confirm}
          </button>
          <button type="button" className="action-card-cancel" onClick={onCancel} disabled={working}>
            Cancel
          </button>
        </div>
      )}
      <p className="action-card-status" aria-live="polite">
        {status}
        {waiting && !working && " · nothing changes until you confirm"}
      </p>
    </div>
  );
}
