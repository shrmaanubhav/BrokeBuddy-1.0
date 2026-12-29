import { createApi, errorMessage, fieldErrors } from "../src/api/endpoints";

const fakeHttp = (reply = {}) => {
  const calls = [];
  const record = (method) => (url, a, b) => {
    calls.push({ method, url, a, b });
    return Promise.resolve({ data: reply });
  };
  return { calls, get: record("get"), post: record("post"), patch: record("patch"), put: record("put"), delete: record("delete") };
};

describe("createApi", () => {
  it("searches with only the filters given, never a user id", async () => {
    const http = fakeHttp([{ id: "t1" }]);
    const api = createApi(http);
    await expect(api.transactions()).resolves.toEqual([{ id: "t1" }]);
    await api.transactions({ query: "  swiggy ", debited: false });
    expect(http.calls[0]).toMatchObject({ method: "get", url: "/api/transactions/search", a: { params: {} } });
    expect(http.calls[1].a.params).toEqual({ query: "swiggy", debited: "false" });
  });

  it("escapes ids in paths", async () => {
    const http = fakeHttp({ transaction: { id: "x" } });
    const api = createApi(http);
    await api.updateTransaction("a/../b", { notes: "n" });
    await api.deleteBudget("../users");
    expect(http.calls[0]).toMatchObject({ method: "patch", url: "/api/transactions/a%2F..%2Fb", a: { notes: "n" } });
    expect(http.calls[1].url).toBe("/api/budgets/..%2Fusers");
  });

  it("asks about and updates the same payee's spends by transaction id only", async () => {
    const http = fakeHttp({ category: "DINING", count: 3 });
    const api = createApi(http);
    await expect(api.samePayee("t/1")).resolves.toEqual({ category: "DINING", count: 3 });
    await api.applyToSamePayee("t/1");
    expect(http.calls[0]).toMatchObject({ method: "get", url: "/api/transactions/t%2F1/same-payee" });
    expect(http.calls[1]).toMatchObject({ method: "post", url: "/api/transactions/t%2F1/same-payee", a: undefined });
    await api.suggestCategories();
    expect(http.calls[2]).toMatchObject({ method: "post", url: "/api/transactions/suggest-categories", a: undefined });
  });

  it("unwraps budgets and insights", async () => {
    const http = fakeHttp({ budgets: [{ id: "b" }] });
    const api = createApi(http);
    await expect(api.budgets()).resolves.toEqual([{ id: "b" }]);
    await api.insights("2026-11");
    await api.insights();
    expect(http.calls[1].a).toEqual({ params: { month: "2026-11" } });
    expect(http.calls[2].a).toEqual({ params: {} });
  });
});

describe("errorMessage", () => {
  const response = (status, data) => ({ response: { status, data } });

  it("words network and server failures", () => {
    expect(errorMessage(new Error("Network Error"))).toMatch(/Can't reach BrokeBuddy/);
    expect(errorMessage(response(500, { message: "Failed to fetch transactions" }), "Couldn't load.")).toBe("Couldn't load.");
    expect(errorMessage(response(429, {}))).toMatch(/Too many/);
  });

  it("shows the server's message for a refused change", () => {
    const refused = response(403, { message: "Only the category and notes of an imported (bank email or SMS) transaction can be changed" });
    expect(errorMessage(refused)).toMatch(/Only the category and notes/);
  });

  it("hands field errors to the form", () => {
    const invalid = response(400, { code: "VALIDATION_ERROR", fields: { amount: "Amount is required." } });
    expect(errorMessage(invalid)).toBe("Check the highlighted fields.");
    expect(fieldErrors(invalid)).toEqual({ amount: "Amount is required." });
    expect(fieldErrors(response(500, { fields: { x: 1 } }))).toEqual({});
  });
});
