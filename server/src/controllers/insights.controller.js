import { insightsService } from "../services/insights.service.js";
import { ValidationError } from "../services/transaction.validation.js";

/** Handlers built around a service, so tests can pass a stub. Always the logged-in user's data. */
export const createInsightsHandlers = (service = insightsService) => ({
  /** GET /api/insights?month=YYYY-MM (default: this month, in India). */
  async monthly(req, res) {
    const { month } = req.query ?? {};
    if (month !== undefined && typeof month !== "string") {
      return res.status(400).json({ message: "Invalid month", code: "VALIDATION_ERROR", fields: { month: "must be YYYY-MM" } });
    }
    try {
      return res.json(await service.monthly(req.user.id, month));
    } catch (error) {
      if (error instanceof ValidationError) {
        return res.status(400).json({ message: "Invalid month", code: "VALIDATION_ERROR", fields: error.fields });
      }
      console.error("Error loading insights:", error);
      return res.status(500).json({ message: "Failed to load insights" });
    }
  },
});

export const { monthly: getMonthlyInsights } = createInsightsHandlers();
