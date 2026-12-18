import prisma from "../lib/prisma.js";
import { TransactionSource } from "@prisma/client";
import {
  validateSearchFilters,
  validateTransactionInput,
} from "./transaction.validation.js";

/**
 * Returns  transactions.
 */
export const getTransactions = async (userId) => {
  return prisma.transaction.findMany({
    where: {
      userId,
    },
    orderBy: {
      transactionDate: "desc",
    },
  });
};

/**
 * Search transactions using optional filters.
 * Throws ValidationError for malformed filters.
 */
export const searchTransactions = async (
  userId,
  filters = {}
) => {
  const {
    startDate,
    endDate,
    category,
    source,
    debited,
    query,
  } = validateSearchFilters(filters);

  const where = {
    userId,
  };

  if (startDate || endDate) {
    where.transactionDate = {};

    if (startDate) {
      where.transactionDate.gte = startDate;
    }

    if (endDate) {
      where.transactionDate.lte = endDate;
    }
  }

  if (category) {
    where.category = category;
  }

  if (source) {
    where.source = source;
  }

  if (debited !== undefined) {
    where.debited =
      debited === true || debited === "true";
  }

  if (query) {
    // Find nicknames matching the search query
    const nicknameMatches = await prisma.nickname.findMany({
      where: {
        userId,
        nickname: {
          contains: query,
          mode: "insensitive",
        },
      },
      select: {
        upiId: true,
      },
    });

    const matchingUpiIds = nicknameMatches.map(
      (item) => item.upiId
    );

    where.OR = [
      {
        merchant: {
          contains: query,
          mode: "insensitive",
        },
      },
      {
        upiId: {
          contains: query,
          mode: "insensitive",
        },
      },
      {
        notes: {
          contains: query,
          mode: "insensitive",
        },
      },
      ...(matchingUpiIds.length
        ? [
            {
              upiId: {
                in: matchingUpiIds,
              },
            },
          ]
        : []),
    ];
  }

  return prisma.transaction.findMany({
    where,
    orderBy: {
      transactionDate: "desc",
    },
  });
};

/**
 * Create a manual transaction.
 * Throws ValidationError for invalid input; nothing is written.
 */
export const createTransaction = async (
  userId,
  data
) => {
  const fields = validateTransactionInput(data);

  return prisma.transaction.create({
    data: {
      ...fields,
      userId,
      source: TransactionSource.MANUAL,
    },
  });
};

/**
 * Fetch a single transaction.
 */
export const getTransactionById = async (
  userId,
  transactionId
) => {
  return prisma.transaction.findFirst({
    where: {
      id: transactionId,
      userId,
    },
  });
};

/**
 * Update a manual transaction.
 */
export const updateTransaction = async (
  userId,
  transactionId,
  data
) => {
  // Validate first: bad input is rejected without touching the database.
  const fields = validateTransactionInput(data, { partial: true });

  const transaction =
    await getTransactionById(
      userId,
      transactionId
    );

  if (!transaction) {
    throw new Error("TRANSACTION_NOT_FOUND");
  }

  if (transaction.source !== TransactionSource.MANUAL) {
    throw new Error("EMAIL_TRANSACTION_READ_ONLY");
  }

  return prisma.transaction.update({
    where: {
      id: transactionId,
    },
    data: fields,
  });
};

/**
 * Delete a manual transaction.
 */
export const deleteTransaction = async (
  userId,
  transactionId
) => {
  const transaction =
    await getTransactionById(
      userId,
      transactionId
    );

  if (!transaction) {
    throw new Error("TRANSACTION_NOT_FOUND");
  }

  if (transaction.source !== TransactionSource.MANUAL) {
    throw new Error("EMAIL_TRANSACTION_READ_ONLY");
  }

  await prisma.transaction.delete({
    where: {
      id: transactionId,
    },
  });
};