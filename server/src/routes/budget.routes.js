import express from "express";
import { protectRoute } from "../middleware/auth.middleware.js";
import { deleteBudget, listBudgets, setBudget } from "../controllers/budget.controller.js";

const router = express.Router();

router.use(protectRoute);
router.get("/", listBudgets);
router.put("/", setBudget);
router.delete("/:id", deleteBudget);

export default router;
