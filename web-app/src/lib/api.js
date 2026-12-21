import axios from "axios";

import { isDevMode } from "../dev/mockMode";
import { MOCK_USER } from "../dev/mockData/user";
import { MOCK_TRANSACTIONS } from "../dev/mockData/transactions";

const baseURL =
  typeof import.meta !== "undefined" && import.meta.env
    ? import.meta.env.VITE_API_URL
    : "";

const DAY_MS = 24 * 60 * 60 * 1000;

// Request interceptors run before axios serialises the body, so data is
// usually still an object here.
const readBody = (data) => {
  if (typeof data !== "string") return data ?? null;
  try {
    return JSON.parse(data);
  } catch {
    return null;
  }
};

/**
 * Move mock transactions forward by whole days so the newest is today, keeping
 * the gaps between them. BUD answers about the last month by default, so the
 * fixed 2026 mock dates would otherwise give it nothing to talk about.
 */
export const shiftToRecent = (transactions, now = new Date()) => {
  const times = transactions.map((tx) => new Date(tx.transactionDate).getTime()).filter(Number.isFinite);
  if (times.length === 0) return transactions;

  const days = Math.floor((now.getTime() - Math.max(...times)) / DAY_MS);
  if (days <= 0) return transactions;

  return transactions.map((tx) => ({
    ...tx,
    transactionDate: new Date(new Date(tx.transactionDate).getTime() + days * DAY_MS).toISOString(),
  }));
};

let mockTransactions = shiftToRecent(MOCK_TRANSACTIONS);

// Dev mode budgets, with spending worked out from the mock transactions
// like the server does: this week (Mon–Sun) or this calendar month.
let mockBudgets = [{ id: "mock-budget-1", period: "MONTHLY", category: null, amount: 20000 }];

// Dev mode Insights: the same shape as GET /api/insights, from the mock
// transactions. A rough stand-in for the server's analytics, for layout only.
const mockInsights = (requested) => {
  const today = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const thisMonth = `${today.getFullYear()}-${pad(today.getMonth() + 1)}`;
  const month = requested || thisMonth;
  const [y, m] = month.split("-").map(Number);
  const isCurrent = month === thisMonth;
  const lastDay = (yy, mm) => new Date(yy, mm, 0).getDate();
  const endDay = isCurrent ? today.getDate() : lastDay(y, m);
  const iso = (yy, mm, dd) => `${yy}-${pad(mm)}-${pad(dd)}`;
  const day = (tx) => String(tx.transactionDate).slice(0, 10);
  const inRange = (from, to) => mockTransactions.filter((tx) => day(tx) >= from && day(tx) <= to);
  const sum = (rows) => Math.round(rows.reduce((t, tx) => t + Number(tx.amount || 0), 0) * 100) / 100;
  const totals = (rows, days) => {
    const out = rows.filter((tx) => tx.debited);
    const inc = rows.filter((tx) => !tx.debited);
    return { spent: sum(out), received: sum(inc), net: sum(inc) - sum(out), spentCount: out.length, receivedCount: inc.length, days, averageSpentPerDay: Math.round((sum(out) / days) * 100) / 100 };
  };
  const pm = m === 1 ? 12 : m - 1;
  const py = m === 1 ? y - 1 : y;
  const period = { startDate: iso(y, m, 1), endDate: iso(y, m, endDay) };
  const previous = { startDate: iso(py, pm, 1), endDate: iso(py, pm, isCurrent ? Math.min(endDay, lastDay(py, pm)) : lastDay(py, pm)) };
  const rows = inRange(period.startDate, period.endDate);
  const summary = totals(rows, endDay);
  const before = totals(inRange(previous.startDate, previous.endDate), Number(previous.endDate.slice(8)));
  const spentRows = rows.filter((tx) => tx.debited);
  const group = (key) => {
    const map = new Map();
    for (const tx of spentRows) {
      const k = key(tx);
      const g = map.get(k) ?? { amount: 0, transactions: 0 };
      map.set(k, { amount: g.amount + Number(tx.amount || 0), transactions: g.transactions + 1 });
    }
    return [...map].map(([k, g]) => ({ k, ...g, share: summary.spent ? Math.round((g.amount / summary.spent) * 10000) / 100 : 0 })).sort((a, b) => b.amount - a.amount);
  };
  const payees = group((tx) => tx.merchant || tx.upiId || "Unknown");
  const trend = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(y, m - 6 + i, 1);
    const mm = d.getMonth() + 1;
    const r = inRange(iso(d.getFullYear(), mm, 1), iso(d.getFullYear(), mm, i === 5 ? endDay : lastDay(d.getFullYear(), mm)));
    return { month: `${d.getFullYear()}-${pad(mm)}`, spent: sum(r.filter((tx) => tx.debited)), received: sum(r.filter((tx) => !tx.debited)) };
  });
  const change = (k) => ({ amount: summary[k] - before[k], percent: before[k] ? Math.round(((summary[k] - before[k]) / before[k]) * 10000) / 100 : null });
  return {
    month, isCurrent, period, summary,
    previous: { ...previous, ...before },
    change: { spent: change("spent"), received: change("received") },
    categories: group((tx) => (tx.category || "OTHER").toUpperCase()).map(({ k, ...g }) => ({ category: k, ...g })),
    payees: { list: payees.slice(0, 5).map(({ k, ...g }) => ({ payee: k, ...g })), others: { payees: Math.max(0, payees.length - 5), amount: sum(payees.slice(5)) } },
    largest: [...spentRows].sort((a, b) => b.amount - a.amount).slice(0, 5).map((tx) => ({ id: tx.id, date: day(tx), amount: Number(tx.amount), direction: "spent", category: (tx.category || "OTHER").toUpperCase(), payee: tx.merchant || tx.upiId || "Unknown" })),
    trend,
  };
};

const mockBudgetStatus = (budget) => {
  const today = new Date();
  const start = budget.period === "WEEKLY"
    ? new Date(today.getFullYear(), today.getMonth(), today.getDate() - ((today.getDay() + 6) % 7))
    : new Date(today.getFullYear(), today.getMonth(), 1);
  const end = budget.period === "WEEKLY"
    ? new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6)
    : new Date(today.getFullYear(), today.getMonth() + 1, 0);
  const spent = mockTransactions
    .filter((tx) => tx.debited && (!budget.category || tx.category?.toUpperCase() === budget.category))
    .filter((tx) => { const d = new Date(tx.transactionDate); return d >= start && d <= new Date(end.getTime() + 86_399_999); })
    .reduce((sum, tx) => sum + Number(tx.amount || 0), 0);
  const day = (d) => d.toISOString().slice(0, 10);
  return {
    ...budget,
    spent,
    remaining: budget.amount - spent,
    percentUsed: Math.round((spent / budget.amount) * 10000) / 100,
    over: spent > budget.amount,
    startDate: day(start),
    endDate: day(end),
    daysLeft: Math.round((end - new Date(today.getFullYear(), today.getMonth(), today.getDate())) / 86_400_000) + 1,
  };
};
let mockNicknames = {};

export const DEV_CHAT_URL = "/api/dev/chat";
export const DEV_CHAT_OFF_MESSAGE =
  "Dev chat is off. Start the server with DEV_CHAT_ENABLED=true and the Python service running (see README, \"Testing BUD in dev mode\").";

/**
 * In dev mode, chat goes to the real BUD through the local server's dev route,
 * with the mock transactions and nicknames in place of the database.
 */
const routeDevChat = (config) => {
  const method = (config.method || "get").toLowerCase();
  if (!isDevMode() || config.url !== "/api/chat" || method !== "post") {
    return false;
  }

  config.url = DEV_CHAT_URL;
  config.data = {
    ...(readBody(config.data) || {}),
    transactions: mockTransactions,
    nicknames: mockNicknames,
  };
  config.devChat = true;
  return true;
};

const makeResponse = (data, status = 200) => ({
  data,
  status,
  statusText: "OK",
  headers: {},
  config: {},
});

const resolveMockRequest = (config) => {
  if (!isDevMode()) {
    return null;
  }

  const method = (config.method || "get").toLowerCase();
  const url = config.url || "";
  const payload = readBody(config.data);
  const params = config.params || {};

  if (url === "/api/auth/checkAuth") {
    return makeResponse({ ...MOCK_USER, authenticated: true });
  }

  if (url === "/api/auth/logout") {
    return makeResponse({ msg: "Logged out successfully." });
  }

  if (url === "/api/profile/me") {
    return makeResponse({ ...MOCK_USER });
  }

  if (url === "/api/profile/account" && method === "delete") {
    return makeResponse({ msg: "Account deleted successfully." });
  }

  if (url === "/api/user/bank-email") {
    if (method === "get") {
      return makeResponse({ bankSenderEmail: "test.bank@gmail.com", bankSenderVerified: true });
    }

    if (method === "put") {
      const nextEmail = payload?.bankSenderEmail || "test.bank@gmail.com";
      return makeResponse({ bankSenderEmail: nextEmail, bankSenderVerified: true });
    }
  }

  if (url === "/api/insights" && method === "get") {
    return makeResponse(mockInsights(params.month));
  }

  if (url === "/api/budgets" || url.startsWith("/api/budgets/")) {
    if (method === "get") return makeResponse({ budgets: mockBudgets.map(mockBudgetStatus) });
    if (method === "put") {
      const period = String(payload?.period || "").toUpperCase();
      const category = payload?.category || null;
      const amount = Number(payload?.amount);
      if (!["WEEKLY", "MONTHLY"].includes(period) || !(amount > 0)) {
        return Promise.reject({ response: { status: 400, data: { message: "Invalid budget", fields: { amount: "Enter a limit above 0." } } } });
      }
      const rest = mockBudgets.filter((b) => !(b.period === period && b.category === category));
      const budget = { id: `mock-budget-${Date.now()}`, period, category, amount };
      mockBudgets = [...rest, budget];
      return makeResponse({ budget });
    }
    if (method === "delete") {
      const id = url.split("/").filter(Boolean).at(-1);
      mockBudgets = mockBudgets.filter((b) => b.id !== id);
      return makeResponse({ message: "Budget deleted" });
    }
  }

  if (url === "/api/profile/sync-transactions") {
    return makeResponse({ total: 0, msg: "No new transactions found." });
  }

  if (url === "/api/nicknames") {
    if (method === "get") {
      return makeResponse({ ...mockNicknames });
    }

    if (method === "post") {
      const upiId = payload?.upiId;
      const nickname = payload?.nickname?.trim();
      if (upiId) {
        if (nickname) {
          mockNicknames = { ...mockNicknames, [upiId]: nickname };
        } else {
          const { [upiId]: _removed, ...rest } = mockNicknames;
          mockNicknames = rest;
        }
      }
      return makeResponse({ upiId, nickname: nickname || null });
    }
  }

  if (url === "/api/transactions") {
    if (method === "get") {
      return makeResponse([...mockTransactions]);
    }

    if (method === "post") {
      const nextTransaction = {
        id: `mock-${Date.now()}`,
        merchant: payload?.merchant || "Manual Entry",
        amount: Number(payload?.amount || 0),
        debited: payload?.debited === true,
        transactionDate: payload?.transactionDate || new Date().toISOString(),
        upiId: payload?.upiId || null,
        category: payload?.category || "Misc",
        source: payload?.upiId ? "UPI" : "MANUAL",
        notes: payload?.notes || "Manual transaction",
      };
      mockTransactions = [nextTransaction, ...mockTransactions];
      return makeResponse(nextTransaction, 201);
    }
  }

  if (url.startsWith("/api/transactions/")) {
    const transactionId = url.split("/").filter(Boolean).at(-1);
    if (method === "delete") {
      mockTransactions = mockTransactions.filter((tx) => tx.id !== transactionId);
      return makeResponse({ msg: "Transaction deleted successfully." });
    }
    if (method === "patch") {
      mockTransactions = mockTransactions.map((tx) => (tx.id === transactionId ? { ...tx, ...payload } : tx));
      const transaction = mockTransactions.find((tx) => tx.id === transactionId);
      return makeResponse({ message: "Transaction updated successfully", transaction });
    }
  }

  if (url === "/api/transactions/search") {
    let filtered = [...mockTransactions];
    const startDate = params.startDate ? new Date(params.startDate) : null;
    const endDate = params.endDate ? new Date(params.endDate) : null;
    const query = (params.query || "").trim().toLowerCase();

    if (startDate) {
      filtered = filtered.filter((tx) => {
        const txDate = new Date(tx.transactionDate);
        const afterStart = txDate >= startDate;
        const beforeEnd = !endDate || txDate <= endDate;
        return afterStart && beforeEnd;
      });
    }

    if (query) {
      filtered = filtered.filter((tx) => {
        const searchable = [
          tx.merchant,
          tx.upiId,
          tx.notes,
          tx.category,
          tx.source,
          tx.amount,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();

        return searchable.includes(query);
      });
    }

    return makeResponse(filtered);
  }

  return null;
};

const api = axios.create({
  baseURL,
  withCredentials: true,
});

api.interceptors.request.use((config) => {
  if (routeDevChat(config)) {
    return config;
  }

  const mockResponse = resolveMockRequest(config);
  if (mockResponse) {
    config.adapter = async () => mockResponse;
  }
  return config;
});

// Dev chat not reachable (server down, flag off, or not a local request):
// say how to turn it on instead of "something went wrong".
api.interceptors.response.use(undefined, (error) => {
  const status = error?.response?.status;
  if (error?.config?.devChat && (!error.response || status === 404 || status === 403)) {
    error.response = {
      ...(error.response || {}),
      status: 503,
      data: { message: DEV_CHAT_OFF_MESSAGE, code: "DEV_CHAT_OFF" },
    };
  }
  return Promise.reject(error);
});

export default api;
