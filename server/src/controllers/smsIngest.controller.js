import { SMS_LIMITS, smsIngestService } from "../services/smsIngest.service.js";

/**
 * POST /api/ingest/sms { transactions: [...] } -> 200 { inserted, duplicates, accepted, rejected }
 * GET  /api/ingest/sms                         -> 200 { count, firstDate, lastDate }
 * DELETE /api/ingest/sms                       -> 200 { deleted }
 * The user is always the logged-in one (req.user), never from the body.
 */
export const createSmsIngestHandlers = (service = smsIngestService) => ({
  async ingest(req, res) {
    const items = req.body?.transactions;

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ msg: "transactions must be a non-empty list", code: "BAD_REQUEST" });
    }
    if (items.length > SMS_LIMITS.maxBatch) {
      return res.status(413).json({ msg: `At most ${SMS_LIMITS.maxBatch} transactions per request`, code: "BATCH_TOO_LARGE" });
    }

    try {
      return res.status(200).json(await service.ingest(req.user.id, items));
    } catch (err) {
      console.error("SMS ingest error:", err);
      return res.status(500).json({ msg: "Couldn't save the transactions. Please try again.", code: "SERVER_ERROR" });
    }
  },

  async summary(req, res) {
    try {
      return res.status(200).json(await service.summary(req.user.id));
    } catch (err) {
      console.error("SMS summary error:", err);
      return res.status(500).json({ msg: "Server error", code: "SERVER_ERROR" });
    }
  },

  async removeAll(req, res) {
    try {
      return res.status(200).json(await service.removeAll(req.user.id));
    } catch (err) {
      console.error("SMS delete error:", err);
      return res.status(500).json({ msg: "Server error", code: "SERVER_ERROR" });
    }
  },
});
