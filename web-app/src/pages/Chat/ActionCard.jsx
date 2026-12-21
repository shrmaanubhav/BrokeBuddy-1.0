import React from "react";
import { ACTION_STATES } from "./pendingAction";

const STATUS_TEXT = {
  [ACTION_STATES.DONE]: "Done",
  [ACTION_STATES.CANCELLED]: "Cancelled",
  [ACTION_STATES.CLOSED]: "No longer available",
};

/** Confirm / Cancel for a change BUD prepared. Nothing changes until Confirm. */
export default function ActionCard({ action, onConfirm, onCancel }) {
  const waiting = action.state === ACTION_STATES.PENDING || action.state === ACTION_STATES.WORKING;
  const working = action.state === ACTION_STATES.WORKING;

  return (
    <div className={`action-card action-card--${action.state}`} role="group" aria-label="Confirm this change">
      <p className="action-card-summary">{action.summary}</p>
      {waiting ? (
        <div className="action-card-buttons">
          <button type="button" className="action-card-confirm" onClick={onConfirm} disabled={working}>
            {working ? "Working…" : "Confirm"}
          </button>
          <button type="button" className="action-card-cancel" onClick={onCancel} disabled={working}>
            Cancel
          </button>
        </div>
      ) : (
        <p className="action-card-status">{STATUS_TEXT[action.state]}</p>
      )}
    </div>
  );
}
