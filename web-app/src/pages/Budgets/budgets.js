/**
 * Display helpers for budgets (GET /api/budgets). The server computes every
 * figure; these only word and colour them.
 */

export const PERIODS = [
  { value: "MONTHLY", label: "Monthly" },
  { value: "WEEKLY", label: "Weekly (Mon–Sun)" },
];

export const CATEGORIES = ["DINING", "TRAVEL", "SHOPPING", "BILLS", "SUBSCRIPTIONS", "OTHER"];

const title = (text) => text.charAt(0) + text.slice(1).toLowerCase();

/** "Monthly · Dining", "Weekly · All spending" */
export const budgetLabel = ({ period, category }) =>
  `${period === "WEEKLY" ? "Weekly" : "Monthly"} · ${category ? title(category) : "All spending"}`;

export const formatINR = (amount) =>
  `₹${Number(amount || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

/** "ok" under 80%, "warning" from 80% up to the limit, "over" past it. */
export const budgetTone = ({ percentUsed = 0, over = false }) => {
  if (over) return "over";
  return percentUsed >= 80 ? "warning" : "ok";
};

/** Width of the progress bar, 0–100. */
export const barWidth = ({ percentUsed = 0 }) => Math.max(0, Math.min(100, Number(percentUsed) || 0));

/** "₹550 left · 7 days left", "₹120 over · 3 days left", "Last day" */
export const budgetStatusText = ({ remaining = 0, over = false, daysLeft = 0 }) => {
  const money = over ? `${formatINR(Math.abs(remaining))} over` : `${formatINR(remaining)} left`;
  const days = daysLeft <= 1 ? "last day" : `${daysLeft} days left`;
  return `${money} · ${days}`;
};

/** Budgets in a stable order: monthly before weekly, all spending first. */
export const sortBudgets = (budgets = []) =>
  [...budgets].sort(
    (a, b) =>
      (a.period === b.period ? 0 : a.period === "MONTHLY" ? -1 : 1) ||
      (a.category ? 1 : 0) - (b.category ? 1 : 0) ||
      String(a.category).localeCompare(String(b.category))
  );
