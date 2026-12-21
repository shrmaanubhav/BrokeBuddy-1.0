import { budgetService } from "../services/budget.service.js";
import { ValidationError } from "../services/transaction.validation.js";

const BUDGET_ID = /^[a-z0-9]{20,40}$/;

/** Handlers built around a service, so tests can pass a stub. Always the logged-in user's budgets. */
export const createBudgetHandlers = (service = budgetService) => ({
  /** GET /api/budgets: budgets with this week's / month's spending. */
  async list(req, res) {
    try {
      return res.json({ budgets: await service.status(req.user.id) });
    } catch (error) {
      console.error("Error loading budgets:", error);
      return res.status(500).json({ message: "Failed to load budgets" });
    }
  },

  /** PUT /api/budgets { period, category|null, amount }: create or replace. */
  async set(req, res) {
    try {
      return res.json({ budget: await service.set(req.user.id, req.body ?? {}) });
    } catch (error) {
      if (error instanceof ValidationError) {
        return res.status(400).json({ message: "Invalid budget", code: "VALIDATION_ERROR", fields: error.fields });
      }
      console.error("Error saving budget:", error);
      return res.status(500).json({ message: "Failed to save budget" });
    }
  },

  /** DELETE /api/budgets/:id */
  async remove(req, res) {
    const { id } = req.params;
    if (!BUDGET_ID.test(id ?? "")) return res.status(404).json({ message: "Budget not found" });
    try {
      await service.remove(req.user.id, id);
      return res.json({ message: "Budget deleted" });
    } catch (error) {
      if (error?.message === "BUDGET_NOT_FOUND") return res.status(404).json({ message: "Budget not found" });
      console.error("Error deleting budget:", error);
      return res.status(500).json({ message: "Failed to delete budget" });
    }
  },
});

export const { list: listBudgets, set: setBudget, remove: deleteBudget } = createBudgetHandlers();
