import express from "express";

import { protectRoute } from "../middleware/auth.middleware.js";
import { createRateLimiter } from "../middleware/chatRateLimit.js";
import { createSmsIngestHandlers } from "../controllers/smsIngest.controller.js";

const MINUTE_MS = 60 * 1000;

// Per user. A history import sends a few batches in a row; after that the
// phone sends about one batch per new bank SMS.
export const SMS_UPLOAD_LIMITS = [
  { name: "minute", windowMs: MINUTE_MS, max: 30, message: "Too many uploads. Please wait a moment." },
  { name: "day", windowMs: 24 * 60 * MINUTE_MS, max: 500, message: "Daily upload limit reached. Please try again tomorrow." },
];

export const createSmsIngestRouter = ({ handlers = createSmsIngestHandlers(), uploadLimit = createRateLimiter({ limits: SMS_UPLOAD_LIMITS }) } = {}) => {
  const router = express.Router();
  router.use(protectRoute);
  router.get("/", handlers.summary);
  router.post("/", uploadLimit, handlers.ingest);
  router.delete("/", handlers.removeAll);
  return router;
};

export default createSmsIngestRouter();
