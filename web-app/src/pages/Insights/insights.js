/**
 * Display helpers for the Insights page (GET /api/insights). The server
 * computes every figure; these only word, order and scale them.
 */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "YYYY-MM" of today in India. */
export const currentMonth = (now = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(now).slice(0, 7);

/** The last `count` months, newest first, for the month picker. */
export const monthOptions = (latest, count = 12) => {
  let [year, month] = latest.split("-").map(Number);
  const options = [];
  for (let i = 0; i < count; i += 1) {
    options.push({ value: `${year}-${String(month).padStart(2, "0")}`, label: `${LONG[month - 1]} ${year}` });
    month -= 1;
    if (month === 0) { month = 12; year -= 1; }
  }
  return options;
};

/** "Dec" or "Dec 26" for chart labels. */
export const shortMonth = (yyyymm, withYear = false) => {
  const [year, month] = yyyymm.split("-").map(Number);
  return withYear ? `${MONTHS[month - 1]} ${String(year).slice(2)}` : MONTHS[month - 1];
};

/** "1–21 Nov", "1–30 Nov 2026" when the year differs from `year`. */
export const rangeLabel = ({ startDate, endDate }) => {
  const [, m, d1] = startDate.split("-").map(Number);
  const d2 = Number(endDate.slice(8, 10));
  return `${d1}–${d2} ${MONTHS[m - 1]}`;
};

/** "21 Dec" */
export const dayLabel = (iso) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;

export const formatINR = (amount, { sign = false } = {}) => {
  const n = Number(amount || 0);
  const text = `₹${Math.abs(n).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
  if (n < 0) return `−${text}`;
  return sign && n > 0 ? `+${text}` : text;
};

/**
 * How spending moved against the previous period:
 * { tone: "up"|"down"|"flat"|"none", text }.
 * More spending is "up", which the page shows as a warning.
 */
export const spendingChange = ({ change, previous }) => {
  const { amount = 0, percent = null } = change?.spent ?? {};
  const vs = `vs ${rangeLabel(previous)}`;
  if (percent === null) return { tone: "none", text: amount > 0 ? `Nothing spent ${rangeLabel(previous)}` : `No spending ${vs}` };
  if (amount === 0) return { tone: "flat", text: `Same as ${rangeLabel(previous)}` };
  const pct = Math.abs(percent) >= 10 ? Math.round(Math.abs(percent)) : Math.abs(percent).toFixed(1);
  return amount > 0
    ? { tone: "up", text: `▲ ${pct}% (${formatINR(amount)}) ${vs}` }
    : { tone: "down", text: `▼ ${pct}% (${formatINR(-amount)}) ${vs}` };
};

/** A round axis top above `max`, and evenly spaced ticks from 0. */
export const niceScale = (max, ticks = 3) => {
  if (!(max > 0)) return { top: 1000, ticks: [0, 500, 1000] };
  const rough = max / ticks;
  const pow = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((f) => f * pow).find((s) => s >= rough);
  const top = step * Math.ceil(max / step);
  return { top, ticks: Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step) };
};

/** "₹12k", "₹1.2L" for axis ticks. */
export const compactINR = (n) => {
  if (n >= 100000) return `₹${+(n / 100000).toFixed(1)}L`;
  if (n >= 1000) return `₹${+(n / 1000).toFixed(1)}k`;
  return `₹${n}`;
};

export const categoryLabel = (category) =>
  category ? category.charAt(0) + category.slice(1).toLowerCase() : "Other";
