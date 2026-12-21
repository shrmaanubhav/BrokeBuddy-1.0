import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import toast from "react-hot-toast";

import api from "../../lib/api";
import { TRANSACTIONS_CHANGED_EVENT } from "../Chat/pendingAction";
import BudgetBar from "./BudgetBar";
import { CATEGORIES, PERIODS, budgetLabel, formatINR, sortBudgets } from "./budgets";
import "../Dashboard/Dashboard.css";
import "./Budgets.css";

const EMPTY_FORM = { period: "MONTHLY", category: "", amount: "" };

export default function Budgets() {
  const [budgets, setBudgets] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [isSaving, setIsSaving] = useState(false);

  const load = async () => {
    try {
      const { data } = await api.get("/api/budgets");
      setBudgets(sortBudgets(data?.budgets ?? []));
      setError(null);
    } catch (err) {
      setError(err.response?.data?.message || "Couldn't load your budgets.");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    load();
    // Spending changed, or BUD changed a budget after you confirmed.
    window.addEventListener(TRANSACTIONS_CHANGED_EVENT, load);
    return () => window.removeEventListener(TRANSACTIONS_CHANGED_EVENT, load);
  }, []);

  const save = async (data) => {
    setIsSaving(true);
    try {
      await api.put("/api/budgets", data);
      toast.success(`${budgetLabel(data)} budget saved`);
      await load();
      return true;
    } catch (err) {
      const fields = err.response?.data?.fields;
      toast.error(fields ? Object.values(fields)[0] : err.response?.data?.message || "Couldn't save the budget.");
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    const ok = await save({ period: form.period, category: form.category || null, amount: form.amount });
    if (ok) setForm(EMPTY_FORM);
  };

  // Editing reuses the form: same period and scope replace the existing budget.
  const handleEdit = (budget) => {
    setForm({ period: budget.period, category: budget.category ?? "", amount: String(budget.amount) });
    document.getElementById("budget-amount")?.focus();
  };

  const handleDelete = async (budget) => {
    if (!window.confirm(`Delete the ${budgetLabel(budget)} budget of ${formatINR(budget.amount)}?`)) return;
    try {
      await api.delete(`/api/budgets/${budget.id}`);
      toast.success("Budget deleted");
      setBudgets((prev) => prev.filter((b) => b.id !== budget.id));
    } catch (err) {
      toast.error(err.response?.data?.message || "Couldn't delete the budget.");
    }
  };

  const existing = budgets.find((b) => b.period === form.period && (b.category ?? "") === form.category);

  return (
    <div className="dashboard-page">
      <main className="dashboard-main dashboard-container budgets-page">
        <section className="dashboard-overview">
          <div className="dashboard-overview-intro">
            <p className="dashboard-kicker">Budgets</p>
            <h1>Budgets</h1>
            <p className="dashboard-overview-sub">
              Weekly (Monday to Sunday) and monthly limits, for all spending or one category. You can also ask BUD,
              e.g. "Set a monthly dining budget of ₹5,000".
            </p>
          </div>
        </section>

        <section className="budgets-layout">
          <article className="dashboard-panel">
            <div className="panel-header">
              <h2>This period</h2>
            </div>

            {isLoading ? (
              <p className="budgets-muted">Loading…</p>
            ) : error ? (
              <div className="dashboard-empty-state">
                <h3>Couldn&apos;t load budgets</h3>
                <p>{error}</p>
              </div>
            ) : budgets.length === 0 ? (
              <div className="dashboard-empty-state">
                <h3>No budgets yet</h3>
                <p>Set one with the form, or ask BUD.</p>
              </div>
            ) : (
              <ul className="budgets-list">
                {budgets.map((budget) => (
                  <li key={budget.id}>
                    <BudgetBar
                      budget={budget}
                      actions={
                        <span className="budget-actions">
                          <button type="button" onClick={() => handleEdit(budget)}>Edit</button>
                          <button type="button" className="danger" onClick={() => handleDelete(budget)}>Delete</button>
                        </span>
                      }
                    />
                  </li>
                ))}
              </ul>
            )}
          </article>

          <article className="dashboard-panel">
            <div className="panel-header">
              <h2>Set a budget</h2>
            </div>
            <form className="budget-form" onSubmit={handleSubmit}>
              <label>
                <span>Period</span>
                <select value={form.period} onChange={(e) => setForm((f) => ({ ...f, period: e.target.value }))}>
                  {PERIODS.map((p) => (
                    <option key={p.value} value={p.value}>{p.label}</option>
                  ))}
                </select>
              </label>
              <label>
                <span>For</span>
                <select value={form.category} onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}>
                  <option value="">All spending</option>
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c.charAt(0) + c.slice(1).toLowerCase()}</option>
                  ))}
                </select>
              </label>
              <label>
                <span>Limit (₹)</span>
                <input
                  id="budget-amount"
                  type="number"
                  inputMode="decimal"
                  min="0.01"
                  step="0.01"
                  required
                  value={form.amount}
                  onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
                />
              </label>
              {existing && (
                <p className="budgets-muted">Replaces the current limit of {formatINR(existing.amount)}.</p>
              )}
              <button type="submit" className="dashboard-action-btn primary" disabled={isSaving}>
                {isSaving ? "Saving…" : existing ? "Update budget" : "Save budget"}
              </button>
            </form>
            <Link to="/chatbot" className="panel-link">Or ask BUD →</Link>
          </article>
        </section>
      </main>
    </div>
  );
}
