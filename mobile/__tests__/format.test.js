import {
  budgetStatusText,
  budgetTone,
  barWidth,
  formatINR,
  monthLabel,
  payeeName,
  relativeDay,
  shiftMonth,
  sortBudgets,
  spendingChange,
  todayInIndia,
} from "../src/lib/format";

describe("todayInIndia", () => {
  it("uses the Indian date, not UTC", () => {
    expect(todayInIndia(new Date("2026-12-23T18:29:00Z"))).toBe("2026-12-23");
    expect(todayInIndia(new Date("2026-12-23T18:30:00Z"))).toBe("2026-12-24");
  });
});

describe("formatINR", () => {
  it("groups the Indian way and drops trailing zeros", () => {
    expect(formatINR(1234567.5)).toBe("₹12,34,567.5");
    expect(formatINR(999)).toBe("₹999");
    expect(formatINR(1000)).toBe("₹1,000");
    expect(formatINR(100000)).toBe("₹1,00,000");
    expect(formatINR(12.3456)).toBe("₹12.35");
    expect(formatINR(0.29)).toBe("₹0.29");
  });

  it("signs and rounds", () => {
    expect(formatINR(-250)).toBe("−₹250");
    expect(formatINR(250, { sign: true })).toBe("+₹250");
    expect(formatINR(0, { sign: true })).toBe("₹0");
    expect(formatINR(1499.6, { decimals: 0 })).toBe("₹1,500");
    expect(formatINR(-0.001)).toBe("₹0");
    expect(formatINR(undefined)).toBe("₹0");
  });
});

describe("dates", () => {
  it("words days relative to today", () => {
    expect(relativeDay("2026-12-24", "2026-12-24")).toBe("Today");
    expect(relativeDay("2026-12-23", "2026-12-24")).toBe("Yesterday");
    expect(relativeDay("2026-12-01", "2026-12-24")).toBe("1 Dec");
    expect(relativeDay("2025-12-31", "2026-01-01")).toBe("Yesterday");
    expect(relativeDay("2025-11-30", "2026-01-01")).toBe("30 Nov 2025");
  });

  it("moves between months across years", () => {
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(monthLabel("2026-03")).toBe("March 2026");
  });
});

describe("payeeName", () => {
  it("prefers the user's nickname for the UPI ID", () => {
    const tx = { merchant: "RAJ KUMAR", upiId: "raj@okaxis" };
    expect(payeeName(tx, { "raj@okaxis": "Raj (landlord)" })).toBe("Raj (landlord)");
    expect(payeeName(tx, {})).toBe("RAJ KUMAR");
    expect(payeeName({ upiId: "x@ybl" })).toBe("x@ybl");
    expect(payeeName({})).toBe("Unknown");
  });
});

describe("budgets", () => {
  it("tones and words a budget like the web app", () => {
    expect(budgetTone({ percentUsed: 79.9 })).toBe("ok");
    expect(budgetTone({ percentUsed: 80 })).toBe("warning");
    expect(budgetTone({ percentUsed: 120, over: true })).toBe("over");
    expect(budgetStatusText({ remaining: 550, daysLeft: 7 })).toBe("₹550 left · 7 days left");
    expect(budgetStatusText({ remaining: -120, over: true, daysLeft: 1 })).toBe("₹120 over · last day");
    expect(barWidth(140)).toBe(100);
    expect(barWidth(-5)).toBe(0);
  });

  it("orders monthly first, all spending before categories", () => {
    const sorted = sortBudgets([
      { id: "a", period: "WEEKLY", category: null },
      { id: "b", period: "MONTHLY", category: "TRAVEL" },
      { id: "c", period: "MONTHLY", category: null },
      { id: "d", period: "MONTHLY", category: "DINING" },
    ]);
    expect(sorted.map((b) => b.id)).toEqual(["c", "d", "b", "a"]);
  });
});

describe("spendingChange", () => {
  const previous = { startDate: "2026-11-01", endDate: "2026-11-21" };
  it("says more spending is up", () => {
    expect(spendingChange({ previous, change: { spent: { amount: 1500, percent: 25 } } })).toEqual({
      tone: "up",
      text: "▲ 25% (₹1,500) vs 1–21 Nov",
    });
    expect(spendingChange({ previous, change: { spent: { amount: -200, percent: -4.25 } } }).tone).toBe("down");
    expect(spendingChange({ previous, change: { spent: { amount: 0, percent: 0 } } }).tone).toBe("flat");
    expect(spendingChange({ previous, change: { spent: { amount: 300, percent: null } } }).text).toBe("Nothing spent 1–21 Nov");
  });
});

describe("groupByDay", () => {
  const { groupByDay, dayHeading } = require("../src/lib/format");
  const tx = (id, date, amount, debited = true) => ({ id, transactionDate: `${date}T00:00:00.000Z`, amount, debited });

  it("names days relative to today, with the weekday otherwise", () => {
    expect(dayHeading("2026-12-24", "2026-12-24")).toBe("Today");
    expect(dayHeading("2026-12-23", "2026-12-24")).toBe("Yesterday");
    expect(dayHeading("2026-12-21", "2026-12-24")).toBe("Mon, 21 Dec");
    expect(dayHeading("2025-12-21", "2026-12-24")).toBe("Sun, 21 Dec 2025");
  });

  it("groups consecutive days and totals spent and received", () => {
    const sections = groupByDay([tx("a", "2026-12-24", 100.1), tx("b", "2026-12-24", 50.2, false), tx("c", "2026-12-24", 0.2), tx("d", "2026-12-20", 9)], "2026-12-24");
    expect(sections.map((s) => [s.key, s.title, s.spent, s.received, s.data.map((t) => t.id)])).toEqual([
      ["2026-12-24", "Today", 100.3, 50.2, ["a", "b", "c"]],
      ["2026-12-20", "Sun, 20 Dec", 9, 0, ["d"]],
    ]);
  });

  it("handles nothing", () => {
    expect(groupByDay(undefined, "2026-12-24")).toEqual([]);
  });
});


describe("picker dates", () => {
  const { isoToPickerDate, pickerDateToIso } = require("../src/lib/format");
  it("round-trips a calendar date", () => {
    for (const iso of ["2026-12-24", "2026-01-01", "2024-02-29"]) expect(pickerDateToIso(isoToPickerDate(iso))).toBe(iso);
  });
  it("reads the picked day in local time", () => {
    expect(pickerDateToIso(new Date(2026, 11, 5, 23, 59))).toBe("2026-12-05");
  });
});
