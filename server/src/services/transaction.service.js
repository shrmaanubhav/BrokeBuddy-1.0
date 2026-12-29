import prisma from "../lib/prisma.js";
import { ExpenseCategory, TransactionSource } from "@prisma/client";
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

// Gmail-imported rows mirror the bank alert: only the user's own labels
// (category and notes) may change. Amount, date, direction and payee stay.
export const EMAIL_EDITABLE_FIELDS = Object.freeze(["category", "notes"]);

/** A category the user sets is theirs: no longer the app's guess. */
const withUserCategory = (fields) => (fields.category !== undefined ? { ...fields, categoryAuto: false } : fields);

/** Throws if `fields` can't be applied to this transaction. */
const assertEditable = (transaction, fields) => {
  if (!transaction) {
    throw new Error("TRANSACTION_NOT_FOUND");
  }

  if (
    transaction.source !== TransactionSource.MANUAL &&
    Object.keys(fields).some((field) => !EMAIL_EDITABLE_FIELDS.includes(field))
  ) {
    throw new Error("EMAIL_TRANSACTION_READ_ONLY");
  }
};

/**
 * Update a transaction: any field of a manual one, only category and notes
 * of a Gmail-imported one.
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

  assertEditable(transaction, fields);

  return prisma.transaction.update({
    where: {
      id: transactionId,
    },
    data: withUserCategory(fields),
  });
};

/**
 * Apply the same change to several of the user's transactions, all or
 * nothing (e.g. "categorise all Swiggy orders as Dining"). Each target is
 * { id, updatedAt }: if any row changed since, nothing is updated.
 */
export const updateTransactions = async (userId, targets, data) => {
  const fields = validateTransactionInput(data, { partial: true });
  const ids = targets.map((target) => target.id);

  return prisma.$transaction(async (tx) => {
    const rows = await tx.transaction.findMany({ where: { userId, id: { in: ids } } });
    const byId = new Map(rows.map((row) => [row.id, row]));

    for (const target of targets) {
      assertEditable(byId.get(target.id), fields);
    }

    // Only rows still exactly as previewed; if one changed meanwhile, roll back.
    const updated = await tx.transaction.updateMany({
      where: {
        userId,
        OR: targets.map((target) => ({ id: target.id, updatedAt: new Date(target.updatedAt) })),
      },
      data: withUserCategory(fields),
    });
    if (updated.count !== targets.length) {
      throw new Error("TRANSACTION_CHANGED");
    }
    return tx.transaction.findMany({ where: { userId, id: { in: ids } }, orderBy: { transactionDate: "desc" } });
  });
};

/**
 * The user's other spends to the same payee as `transaction` that haven't
 * been given a category by the user: still OTHER, or only suggested
 * (categoryAuto). Same payee: the UPI ID when there is one, else the payee
 * name in any case. Rows the user already chose a category for are left out.
 */
const samePayeeWhere = (userId, transaction) => {
  const upiId = transaction.upiId?.trim();
  const merchant = transaction.merchant?.trim();
  if (!upiId && !merchant) return null;
  return {
    userId,
    id: { not: transaction.id },
    debited: true,
    category: { not: transaction.category },
    OR: [{ categoryAuto: true }, { category: ExpenseCategory.OTHER }],
    ...(upiId ? { upiId: { equals: upiId, mode: "insensitive" } } : { merchant: { equals: merchant, mode: "insensitive" } }),
  };
};

/** Only a category the user chose for a spend is offered to its payee's other spends. */
const offersCategory = (transaction) =>
  transaction.debited === true && transaction.categoryAuto === false && transaction.category !== ExpenseCategory.OTHER;

/**
 * After the user sets a category: how many of the payee's other spends could
 * take it too. { category, count }; count 0 when there is nothing to offer.
 */
export const countSamePayee = async (userId, transactionId) => {
  const transaction = await getTransactionById(userId, transactionId);
  if (!transaction) throw new Error("TRANSACTION_NOT_FOUND");

  const where = offersCategory(transaction) ? samePayeeWhere(userId, transaction) : null;
  const count = where ? await prisma.transaction.count({ where }) : 0;
  return { category: transaction.category, count };
};

/**
 * Give those spends this transaction's category, all or nothing (the user
 * asked for it, so it becomes their choice: categoryAuto false).
 * Returns { category, updated }.
 */
export const applyCategoryToSamePayee = async (userId, transactionId) => {
  const transaction = await getTransactionById(userId, transactionId);
  if (!transaction) throw new Error("TRANSACTION_NOT_FOUND");

  const where = offersCategory(transaction) ? samePayeeWhere(userId, transaction) : null;
  if (!where) return { category: transaction.category, updated: 0 };

  const targets = await prisma.transaction.findMany({ where, select: { id: true, updatedAt: true } });
  if (targets.length === 0) return { category: transaction.category, updated: 0 };

  await updateTransactions(userId, targets, { category: transaction.category });
  return { category: transaction.category, updated: targets.length };
};

/**
 * Delete a manual transaction.
 */
export const deleteTransaction = async (
  userId,
  transactionId,
  { expectedUpdatedAt } = {}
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

  if (expectedUpdatedAt) {
    // Delete only if it's still exactly as the user saw it.
    const deleted = await prisma.transaction.deleteMany({
      where: { id: transactionId, userId, updatedAt: new Date(expectedUpdatedAt) },
    });
    if (deleted.count !== 1) {
      throw new Error("TRANSACTION_CHANGED");
    }
    return transaction;
  }

  await prisma.transaction.delete({
    where: {
      id: transactionId,
    },
  });
};