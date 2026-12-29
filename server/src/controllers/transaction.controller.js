import * as transactionService from "../services/transaction.service.js";
import { categorySuggester } from "../services/categorySuggest.service.js";
import { ValidationError } from "../services/transaction.validation.js";

/** 400 with one message per invalid field, e.g. { amount: "Amount is required." }. */
const sendValidationError = (res, error) =>
  res.status(400).json({
    message: "Invalid transaction details",
    code: "VALIDATION_ERROR",
    fields: error.fields,
  });

/** Handlers built around a service, so tests can pass a stub. */
export const createTransactionHandlers = (service = transactionService, categories = categorySuggester) => {
  const getTransactions = async (req, res) => {
    try {
      const transactions = await service.getTransactions(
        req.user.id
      );

      return res.status(200).json(transactions);
    } catch (error) {
      console.error("Error fetching transactions:", error);

      return res.status(500).json({
        message: "Failed to fetch transactions",
      });
    }
  };

  const searchTransactions = async (req, res) => {
    try {
      const transactions = await service.searchTransactions(
        req.user.id,
        req.query
      );

      return res.status(200).json(transactions);
    } catch (error) {
      if (error instanceof ValidationError) {
        return sendValidationError(res, error);
      }

      console.error("Error searching transactions:", error);

      return res.status(500).json({
        message: "Failed to search transactions",
      });
    }
  };

  const createTransaction = async (req, res) => {
    try {
      const transaction = await service.createTransaction(
        req.user.id,
        req.body
      );

      return res.status(201).json({
        message: "Transaction created successfully",
        transaction,
      });
    } catch (error) {
      if (error instanceof ValidationError) {
        return sendValidationError(res, error);
      }

      console.error("Error creating transaction:", error);

      return res.status(500).json({
        message: "Failed to create transaction",
      });
    }
  };

  const updateTransaction = async (req, res) => {
    try {
      const transaction = await service.updateTransaction(
        req.user.id,
        req.params.id,
        req.body
      );

      return res.status(200).json({
        message: "Transaction updated successfully",
        transaction,
      });
    } catch (error) {
      if (error instanceof ValidationError) {
        return sendValidationError(res, error);
      }

      console.error("Error updating transaction:", error);

      switch (error.message) {
        case "TRANSACTION_NOT_FOUND":
          return res.status(404).json({
            message: "Transaction not found",
          });

        case "TRANSACTION_CHANGED":
          return res.status(409).json({
            message: "This transaction changed. Reload and try again.",
          });

        case "EMAIL_TRANSACTION_READ_ONLY":
          return res.status(403).json({
            message: "Only the category and notes of an imported (bank email or SMS) transaction can be changed",
          });

        default:
          return res.status(500).json({
            message: "Failed to update transaction",
          });
      }
    }
  };

  /** GET: how many of the payee's other spends could take this category. */
  const samePayee = async (req, res) => {
    try {
      return res.status(200).json(await service.countSamePayee(req.user.id, req.params.id));
    } catch (error) {
      if (error.message === "TRANSACTION_NOT_FOUND") {
        return res.status(404).json({ message: "Transaction not found" });
      }
      console.error("Error counting same-payee transactions:", error);
      return res.status(500).json({ message: "Failed to look up the payee's transactions" });
    }
  };

  /** POST: give them this transaction's category. */
  const applyToSamePayee = async (req, res) => {
    try {
      return res.status(200).json(await service.applyCategoryToSamePayee(req.user.id, req.params.id));
    } catch (error) {
      switch (error.message) {
        case "TRANSACTION_NOT_FOUND":
          return res.status(404).json({ message: "Transaction not found" });
        case "TRANSACTION_CHANGED":
          return res.status(409).json({ message: "Some of these transactions changed. Try again." });
        default:
          console.error("Error applying category to same payee:", error);
          return res.status(500).json({ message: "Failed to update the payee's transactions" });
      }
    }
  };

  /** POST: suggest categories for the user's imported spends still marked Other. */
  const suggestCategories = async (req, res) => {
    try {
      return res.status(200).json(await categories.suggestForExisting(req.user.id));
    } catch (error) {
      console.error("Error suggesting categories:", error);
      return res.status(500).json({ message: "Failed to suggest categories" });
    }
  };

  const deleteTransaction = async (req, res) => {
    try {
      await service.deleteTransaction(
        req.user.id,
        req.params.id
      );

      return res.status(200).json({
        message: "Transaction deleted successfully",
      });
    } catch (error) {
      console.error("Error deleting transaction:", error);

      switch (error.message) {
        case "TRANSACTION_NOT_FOUND":
          return res.status(404).json({
            message: "Transaction not found",
          });

        case "EMAIL_TRANSACTION_READ_ONLY":
          return res.status(403).json({
            message: "Email imported transactions cannot be deleted",
          });

        default:
          return res.status(500).json({
            message: "Failed to delete transaction",
          });
      }
    }
  };

  return {
    getTransactions,
    searchTransactions,
    createTransaction,
    updateTransaction,
    samePayee,
    applyToSamePayee,
    suggestCategories,
    deleteTransaction,
  };
};

export const {
  getTransactions,
  searchTransactions,
  createTransaction,
  updateTransaction,
  samePayee,
  applyToSamePayee,
  suggestCategories,
  deleteTransaction,
} = createTransactionHandlers();
