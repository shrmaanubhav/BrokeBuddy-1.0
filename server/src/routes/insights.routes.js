import express from "express";
import { protectRoute } from "../middleware/auth.middleware.js";
import { getMonthlyInsights } from "../controllers/insights.controller.js";

const router = express.Router();

router.use(protectRoute);
router.get("/", getMonthlyInsights);

export default router;
