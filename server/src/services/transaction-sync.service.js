import prisma from "../lib/prisma.js";
import { TransactionSource } from "@prisma/client";

import * as parserService from "./parser.service.js";
import { categorySuggester } from "./categorySuggest.service.js";

const MONTHS = {
  Jan: 0,
  Feb: 1,
  Mar: 2,
  Apr: 3,
  May: 4,
  Jun: 5,
  Jul: 6,
  Aug: 7,
  Sep: 8,
  Oct: 9,
  Nov: 10,
  Dec: 11,
};

function parseTransactionDate(dateStr) {
  if (!dateStr) return null;

  const [day, month, year] = dateStr.split("-");

  // Always normalize to UTC midnight
  return new Date(Date.UTC(Number(year), MONTHS[month], Number(day)));
}

const cleanText = (value) => (typeof value === "string" ? value.trim() : "");

/** One parsed Gmail alert from the Python service -> a Transaction row. */
export const toEmailTransaction = (txn, userId) => ({
  userId,
  source: TransactionSource.EMAIL,
  amount: Number(txn.COST),
  debited: txn.DEBITED,
  transactionDate: parseTransactionDate(txn.date),
  upiReference: cleanText(txn.UPI_REFERENCE) || null,
  upiId: cleanText(txn.UPI_ID).toLowerCase() || null,
  // Payee name from the alert (e.g. "ASHA VERMA"); null when the bank gave none.
  merchant: cleanText(txn.MERCHANT) || null,
});

/**
 * Transactions synced before payee names were read have no merchant, and
 * createMany skips them as duplicates. Fill in the name where it is still
 * empty. Email transactions can't be edited by users, so nothing a user
 * typed is overwritten.
 */
const fillMissingMerchants = async (userId, rows) => {
  const named = rows.filter((row) => row.merchant && row.upiReference);
  if (named.length === 0) return 0;

  const unnamed = await prisma.transaction.findMany({
    where: {
      userId,
      source: TransactionSource.EMAIL,
      merchant: null,
      upiReference: { in: named.map((row) => row.upiReference) },
    },
    select: { upiReference: true },
  });
  if (unnamed.length === 0) return 0;

  const merchantFor = new Map(named.map((row) => [row.upiReference, row.merchant]));
  const results = await prisma.$transaction(
    unnamed.map(({ upiReference }) =>
      prisma.transaction.updateMany({
        where: {
          userId,
          source: TransactionSource.EMAIL,
          upiReference,
          merchant: null,
        },
        data: { merchant: merchantFor.get(upiReference) },
      })
    )
  );

  return results.reduce((sum, result) => sum + (result.count ?? 0), 0);
};

/**
 * How the old parser stored a UPI ID: cut at the first "-", so
 * "rahul-k@okaxis" became "rahul". Null when the ID was never affected.
 */
export const legacyTruncatedUpiId = (upiId) => {
  const at = upiId?.indexOf("@") ?? -1;
  const dash = upiId?.indexOf("-") ?? -1;
  return dash > 0 && at > dash ? upiId.slice(0, dash) : null;
};

/**
 * Transactions synced before hyphenated UPI IDs were parsed correctly keep the
 * cut-off ID, and createMany skips them as duplicates. Correct the ID on this
 * user's email transactions (matched by UPI reference), and copy any nickname
 * saved on the cut-off ID to the full one so it keeps showing. The old
 * nickname is kept: several full IDs can share one cut-off ID, and
 * transactions older than the sync window still use it.
 */
const repairTruncatedUpiIds = async (userId, rows) => {
  const affected = rows
    .map((row) => ({ ...row, legacyId: legacyTruncatedUpiId(row.upiId) }))
    .filter((row) => row.legacyId && row.upiReference);
  if (affected.length === 0) return 0;

  const stale = await prisma.transaction.findMany({
    where: {
      userId,
      source: TransactionSource.EMAIL,
      upiReference: { in: affected.map((row) => row.upiReference) },
      upiId: { in: [...new Set(affected.map((row) => row.legacyId))] },
    },
    select: { upiReference: true, upiId: true },
  });

  const byReference = new Map(affected.map((row) => [row.upiReference, row]));
  const fixes = stale
    .map(({ upiReference, upiId }) => ({ ...byReference.get(upiReference), staleId: upiId }))
    .filter((row) => row.upiId && row.staleId === row.legacyId);
  if (fixes.length === 0) return 0;

  const results = await prisma.$transaction(
    fixes.map(({ upiReference, legacyId, upiId }) =>
      prisma.transaction.updateMany({
        where: { userId, source: TransactionSource.EMAIL, upiReference, upiId: legacyId },
        data: { upiId },
      })
    )
  );

  // Carry nicknames over to the corrected IDs.
  const legacyIds = [...new Set(fixes.map((fix) => fix.legacyId))];
  const fullIds = [...new Set(fixes.map((fix) => fix.upiId))];
  const nicknames = await prisma.nickname.findMany({
    where: { userId, upiId: { in: [...legacyIds, ...fullIds] } },
    select: { upiId: true, nickname: true },
  });
  const nicknameFor = new Map(nicknames.map((row) => [row.upiId, row.nickname]));

  const copies = new Map();
  for (const { legacyId, upiId } of fixes) {
    if (nicknameFor.has(legacyId) && !nicknameFor.has(upiId)) {
      copies.set(upiId, nicknameFor.get(legacyId));
    }
  }

  if (copies.size > 0) {
    await prisma.nickname.createMany({
      data: [...copies].map(([upiId, nickname]) => ({ userId, upiId, nickname })),
      skipDuplicates: true,
    });
  }

  return results.reduce((sum, result) => sum + (result.count ?? 0), 0);
};

/** `parser` defaults to the real Python client; tests pass a stub. */
export const createSyncService = ({ parser = parserService, categories = categorySuggester } = {}) => ({
  syncUserData: async (userId) => {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        email: true,
        bankSenderEmail: true,
      },
    });

    if (!user) {
      throw new Error("USER_NOT_FOUND");
    }

    // Phone (mobile) accounts have no Google account, so no Gmail to read.
    if (!user.email) {
      throw new Error("GMAIL_NOT_CONNECTED");
    }

    const date = new Date();
    date.setDate(date.getDate() - 60);

    const day = date.getDate();
    const month = date.toLocaleString("en-US", { month: "short" });
    const year = date.getFullYear();

    const date_2mon = `${day}-${month}-${year}`;

    if (!user.bankSenderEmail) {
      throw new Error("BANK_SENDER_EMAIL_NOT_CONFIGURED");
    }

    const transactions = await parser.parseExpenses({
      userId,
      email: user.email,
      date: date_2mon,
      bankSenderEmail: user.bankSenderEmail,
    });

    const formattedTransactions = transactions.map((txn) => toEmailTransaction(txn, userId));

    let inserted = 0;

    if (formattedTransactions.length > 0) {
      const result = await prisma.transaction.createMany({
        data: await categories.suggest(userId, formattedTransactions),
        skipDuplicates: true,
      });

      inserted = result.count ?? 0;
    }

    const upiIdsRepaired = await repairTruncatedUpiIds(userId, formattedTransactions);
    const namesAdded = await fillMissingMerchants(userId, formattedTransactions);

    return {
      inserted,
      skipped: formattedTransactions.length - inserted,
      total: formattedTransactions.length,
      namesAdded,
      upiIdsRepaired,
    };
  },
});

export const { syncUserData } = createSyncService();
