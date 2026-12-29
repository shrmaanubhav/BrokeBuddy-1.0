/**
 * The server calls the screens make, on the session's client (which adds the
 * login token). User identity always comes from the token, never from these
 * arguments.
 */
export const createApi = (http) => ({
  profile: () => http.get("/api/profile/me").then((res) => res.data),

  /** Newest first. With no filters, every transaction. */
  transactions: ({ query, debited } = {}) => {
    const params = {};
    if (query && query.trim()) params.query = query.trim();
    if (debited === true || debited === false) params.debited = String(debited);
    return http.get("/api/transactions/search", { params }).then((res) => (Array.isArray(res.data) ? res.data : []));
  },
  createTransaction: (payload) => http.post("/api/transactions", payload).then((res) => res.data.transaction),
  updateTransaction: (id, payload) =>
    http.patch(`/api/transactions/${encodeURIComponent(id)}`, payload).then((res) => res.data.transaction),
  deleteTransaction: (id) => http.delete(`/api/transactions/${encodeURIComponent(id)}`).then(() => true),
  /** After the user sets a category: { category, count } of the payee's other unsorted or suggested spends. */
  samePayee: (id) => http.get(`/api/transactions/${encodeURIComponent(id)}/same-payee`).then((res) => res.data),
  /** Give them that category: { category, updated }. */
  applyToSamePayee: (id) => http.post(`/api/transactions/${encodeURIComponent(id)}/same-payee`).then((res) => res.data),
  /** Suggest categories for imported spends still marked Other: { checked, updated }. */
  suggestCategories: () => http.post("/api/transactions/suggest-categories").then((res) => res.data),

  /** { upiId: nickname } */
  nicknames: () => http.get("/api/nicknames").then((res) => res.data ?? {}),

  budgets: () => http.get("/api/budgets").then((res) => res.data?.budgets ?? []),
  setBudget: (payload) => http.put("/api/budgets", payload).then((res) => res.data.budget),
  deleteBudget: (id) => http.delete(`/api/budgets/${encodeURIComponent(id)}`).then(() => true),

  /** month: "YYYY-MM", or omitted for this month. */
  insights: (month) => http.get("/api/insights", { params: month ? { month } : {} }).then((res) => res.data),

  /** BUD: { response, conversationId, pendingAction? }. BUD answers can take a while. */
  chat: ({ query, conversationId }) =>
    http
      .post(
        "/api/chat",
        { query, context: { page: "chat" }, ...(conversationId ? { conversationId } : {}) },
        { timeout: 90000 }
      )
      .then((res) => res.data),
  resolveAction: (id, method) => {
    if (method !== "confirm" && method !== "cancel") throw new Error(`Unknown action method: ${method}`);
    return http.post(`/api/chat/actions/${encodeURIComponent(id)}/${method}`).then((res) => res.data);
  },
  /** Bank SMS import: parsed fields only, never message text. */
  uploadSms: (transactions) => http.post("/api/ingest/sms", { transactions }).then((res) => res.data),
  smsSummary: () => http.get("/api/ingest/sms").then((res) => res.data),
  deleteSmsData: () => http.delete("/api/ingest/sms").then((res) => res.data),

  conversations: () => http.get("/api/chat/conversations").then((res) => res.data?.conversations ?? []),
  conversation: (id) => http.get(`/api/chat/conversations/${encodeURIComponent(id)}`).then((res) => res.data.conversation),
  deleteConversation: (id) => http.delete(`/api/chat/conversations/${encodeURIComponent(id)}`).then(() => true),
});

/**
 * A short message for a failed call. Field errors come back separately
 * (fieldErrors) so a form can show them next to the field.
 */
export const errorMessage = (error, fallback = "Something went wrong. Try again.") => {
  if (!error?.response) {
    if (error?.name === "LoggedOutError") return "You've been logged out.";
    return "Can't reach BrokeBuddy. Check your connection and try again.";
  }
  const { status, data } = error.response;
  if (status === 400 && data?.fields) return "Check the highlighted fields.";
  if (status === 404) return "That item no longer exists. Pull down to refresh.";
  if (status === 429) return "Too many requests. Wait a minute and try again.";
  if (status >= 500) return fallback;
  return typeof data?.message === "string" ? data.message : fallback;
};

/** { field: message } from a 400 VALIDATION_ERROR, else {}. */
export const fieldErrors = (error) => {
  const fields = error?.response?.status === 400 ? error.response.data?.fields : null;
  return fields && typeof fields === "object" ? fields : {};
};
