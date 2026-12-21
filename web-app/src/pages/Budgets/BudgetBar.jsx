import React from "react";
import { barWidth, budgetLabel, budgetStatusText, budgetTone, formatINR } from "./budgets";

/** One budget: label, "₹spent of ₹limit", a progress bar and what's left. */
export default function BudgetBar({ budget, compact = false, actions = null }) {
  const tone = budgetTone(budget);
  return (
    <div className={`budget-bar budget-bar--${tone}${compact ? " budget-bar--compact" : ""}`}>
      <div className="budget-bar-head">
        <span className="budget-bar-label">{budgetLabel(budget)}</span>
        <span className="budget-bar-figures">
          {formatINR(budget.spent)} <span className="budget-bar-of">of {formatINR(budget.amount)}</span>
        </span>
      </div>
      <div
        className="budget-bar-track"
        role="progressbar"
        aria-label={`${budgetLabel(budget)}: ${Math.round(budget.percentUsed)}% used`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={barWidth(budget)}
      >
        <div className="budget-bar-fill" style={{ width: `${barWidth(budget)}%` }} />
      </div>
      <div className="budget-bar-foot">
        <span>{budgetStatusText(budget)}</span>
        {actions}
      </div>
    </div>
  );
}
