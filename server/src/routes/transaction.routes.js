import express from "express";
import { protectRoute } from "../middleware/auth.middleware.js";
import {
  getTransactions,
  searchTransactions,
  createTransaction,
  updateTransaction,
  samePayee,
  applyToSamePayee,
  deleteTransaction,
} from "../controllers/transaction.controller.js";

const router = express.Router();

router.use(protectRoute);
router.get("/", getTransactions);
router.get("/search", searchTransactions);
router.post("/", createTransaction);
router.patch("/:id", updateTransaction);
router.get("/:id/same-payee", samePayee);
router.post("/:id/same-payee", applyToSamePayee);
router.delete("/:id", deleteTransaction);

export default router;