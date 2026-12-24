/**
 * Display helpers. The server computes every total; these only word, order
 * and scale them. Mirrors the web app's budgets.js and insights.js so both
 * apps say the same thing.
 */

export const CATEGORIES = ["DINING", "TRAVEL", "SHOPPING", "BILLS", "SUBSCRIPTIONS", "OTHER"];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LONG_MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const IST_OFFSET_MS = 330 * 60 * 1000;

/** Today's calendar date in India, YYYY-MM-DD (the server's "today"). */
export const todayInIndia = (now = new Date()) => new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);

/** YYYY-MM-DD shifted by whole days. */
export const shiftDay = (iso, days) => {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

/** "YYYY-MM" shifted by whole months. */
export const shiftMonth = (yyyymm, months) => {
  const [year, month] = yyyymm.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1 + months, 1));
  return date.toISOString().slice(0, 7);
};

/** "December 2026" */
export const monthLabel = (yyyymm) => {
  const [year, month] = yyyymm.split("-").map(Number);
  return `${LONG_MONTHS[month - 1]} ${year}`;
};

/** "Dec" */
export const shortMonth = (yyyymm) => MONTHS[Number(yyyymm.slice(5, 7)) - 1];

/** "21 Dec" */
export const dayLabel = (iso) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;

/** "1–21 Nov" */
export const rangeLabel = ({ startDate, endDate }) =>
  `${Number(startDate.slice(8, 10))}–${Number(endDate.slice(8, 10))} ${MONTHS[Number(startDate.slice(5, 7)) - 1]}`;

/** Calendar date of a stored transaction (saved at 00:00 UTC of its Indian date). */
export const dateOf = (transaction) => String(transaction?.transactionDate || "").slice(0, 10);

/** "Today", "Yesterday" or "21 Dec" ("21 Dec 2025" in another year). */
export const relativeDay = (iso, today) => {
  if (!iso) return "";
  if (iso === today) return "Today";
  if (iso === shiftDay(today, -1)) return "Yesterday";
  return iso.slice(0, 4) === today.slice(0, 4) ? dayLabel(iso) : `${dayLabel(iso)} ${iso.slice(0, 4)}`;
};

// 1234567 -> "12,34,567" (Indian grouping), without relying on Intl.
const groupIndian = (digits) => {
  if (digits.length <= 3) return digits;
  const head = digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  return `${head},${digits.slice(-3)}`;
};

/**
 * "₹1,23,456.5" — at most `decimals` decimals, trailing zeros dropped.
 * Negative amounts get a minus sign; `sign` adds "+" to positive ones.
 */
export const formatINR = (amount, { decimals = 2, sign = false } = {}) => {
  const n = Number(amount) || 0;
  const factor = 10 ** decimals;
  const rounded = Math.round(Math.abs(n) * factor) / factor;
  const [whole, fraction] = rounded.toFixed(decimals).split(".");
  const tail = fraction ? fraction.replace(/0+$/, "") : "";
  const text = `₹${groupIndian(whole)}${tail ? `.${tail}` : ""}`;
  if (n < 0 && rounded > 0) return `−${text}`;
  return sign && rounded > 0 ? `+${text}` : text;
};

export const categoryLabel = (category) =>
  category ? category.charAt(0) + category.slice(1).toLowerCase() : "All spending";

export const sourceLabel = (source) => ({ MANUAL: "Manual", EMAIL: "Email", SMS: "SMS" }[source] ?? "");

/** Nickname for the UPI ID if the user set one, else the payee, else the UPI ID. */
export const payeeName = (transaction, nicknames = {}) =>
  (transaction?.upiId && nicknames[transaction.upiId]) || transaction?.merchant || transaction?.upiId || "Unknown";

/* Budgets (GET /api/budgets) */

/** "Monthly · Dining", "Weekly · All spending" */
export const budgetLabel = ({ period, category }) =>
  `${period === "WEEKLY" ? "Weekly" : "Monthly"} · ${categoryLabel(category)}`;

/** "ok" under 80%, "warning" from 80% up to the limit, "over" past it. */
export const budgetTone = ({ percentUsed = 0, over = false }) => {
  if (over) return "over";
  return percentUsed >= 80 ? "warning" : "ok";
};

/** Width of a progress bar, 0–100. */
export const barWidth = (percent) => Math.max(0, Math.min(100, Number(percent) || 0));

/** "₹550 left · 7 days left", "₹120 over · last day" */
export const budgetStatusText = ({ remaining = 0, over = false, daysLeft = 0 }) => {
  const money = over ? `${formatINR(Math.abs(remaining))} over` : `${formatINR(remaining)} left`;
  const days = daysLeft <= 1 ? "last day" : `${daysLeft} days left`;
  return `${money} · ${days}`;
};

/** Monthly before weekly, all spending first, then categories A–Z. */
export const sortBudgets = (budgets = []) =>
  [...budgets].sort(
    (a, b) =>
      (a.period === b.period ? 0 : a.period === "MONTHLY" ? -1 : 1) ||
      (a.category ? 1 : 0) - (b.category ? 1 : 0) ||
      String(a.category).localeCompare(String(b.category))
  );

/* Insights (GET /api/insights) */

/**
 * How spending moved against the previous period: { tone, text }, tone being
 * "up" (more spent), "down", "flat" or "none" (nothing to compare with).
 */
export const spendingChange = ({ change, previous }) => {
  const { amount = 0, percent = null } = change?.spent ?? {};
  const vs = `vs ${rangeLabel(previous)}`;
  if (percent === null) return { tone: "none", text: amount > 0 ? `Nothing spent ${rangeLabel(previous)}` : `No spending ${vs}` };
  if (amount === 0) return { tone: "flat", text: `Same as ${rangeLabel(previous)}` };
  const pct = Math.abs(percent) >= 10 ? Math.round(Math.abs(percent)) : Math.abs(percent).toFixed(1);
  return amount > 0
    ? { tone: "up", text: `▲ ${pct}% (${formatINR(amount, { decimals: 0 })}) ${vs}` }
    : { tone: "down", text: `▼ ${pct}% (${formatINR(-amount, { decimals: 0 })}) ${vs}` };
};

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
/** "Today", "Yesterday", or "Mon, 21 Dec" (with the year if not this year). */
export const dayHeading = (iso, today) => {
  const relative = relativeDay(iso, today);
  if (relative === "Today" || relative === "Yesterday" || !iso) return relative;
  const weekday = WEEKDAYS[new Date(`${iso}T00:00:00Z`).getUTCDay()];
  return `${weekday}, ${relative}`;
};

/**
 * Transactions (newest first, as the server returns them) grouped by day, for
 * a SectionList: [{ key: "2026-12-24", title, spent, received, data }].
 */
export const groupByDay = (transactions, today) => {
  const sections = [];
  for (const transaction of transactions ?? []) {
    const key = dateOf(transaction);
    let section = sections[sections.length - 1];
    if (!section || section.key !== key) {
      section = { key, title: dayHeading(key, today), spent: 0, received: 0, data: [] };
      sections.push(section);
    }
    section.data.push(transaction);
    const amount = Number(transaction.amount) || 0;
    if (transaction.debited === false) section.received += amount;
    else section.spent += amount;
  }
  for (const section of sections) {
    section.spent = Math.round(section.spent * 100) / 100;
    section.received = Math.round(section.received * 100) / 100;
  }
  return sections;
};

/** "2026-12-24" ↔ a Date at local midnight, for the native date picker. */
export const isoToPickerDate = (iso) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
};
export const pickerDateToIso = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
