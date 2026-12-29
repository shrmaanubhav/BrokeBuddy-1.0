import { ExpenseCategory, TransactionSource } from "@prisma/client";

import prisma from "../lib/prisma.js";

/**
 * A category for imported transactions (bank SMS and Gmail alerts), which
 * otherwise all arrive as OTHER. Plain rules, run here: nothing is sent
 * anywhere.
 *
 * 1. Money received is left alone (it shows as income).
 * 2. The user's own latest choice for the same payee: only categories the user
 *    chose (categoryAuto false), so a wrong guess never spreads.
 * 3. A short list of well-known Indian merchants.
 * 4. Otherwise nothing: the row stays OTHER.
 *
 * A guessed row gets categoryAuto true; editing the category clears it
 * (transaction.service), and that choice then guides later imports.
 */

const clean = (value) => (typeof value === "string" ? value.trim() : "");

/** "Chai Point Pvt. Ltd" -> "chai point pvt ltd". */
export const normaliseName = (value) =>
  clean(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

// First match wins, so the more specific names come first (Instamart before Swiggy).
const BRANDS = [
  [ExpenseCategory.SHOPPING, ["swiggy instamart", "instamart", "zepto", "blinkit", "grofers", "bigbasket", "dmart", "jiomart", "amazon fresh", "flipkart minutes"]],
  [ExpenseCategory.SUBSCRIPTIONS, ["netflix", "spotify", "hotstar", "jiocinema", "jiohotstar", "sonyliv", "zee5", "youtube", "google play", "apple services", "apple media services", "audible"]],
  [ExpenseCategory.DINING, ["swiggy", "zomato", "dominos", "mcdonalds", "kfc", "burger king", "pizza hut", "starbucks", "eatsure", "box8", "faasos", "chaayos", "haldiram"]],
  [ExpenseCategory.TRAVEL, ["uber", "ola cabs", "olacabs", "rapido", "irctc", "redbus", "makemytrip", "goibibo", "ixigo", "indigo", "air india", "akasa", "dmrc", "metro rail", "fastag", "petrol", "fuel", "indian oil", "iocl", "hpcl", "bpcl", "bharat petroleum", "hindustan petroleum", "shell"]],
  [ExpenseCategory.SHOPPING, ["amazon", "flipkart", "myntra", "ajio", "meesho", "nykaa", "tata cliq", "decathlon", "ikea", "croma", "reliance digital", "lenskart"]],
  [ExpenseCategory.BILLS, ["airtel", "jio", "bsnl", "vodafone", "act fibernet", "tata power", "adani electricity", "bescom", "msedcl", "tneb", "electricity", "broadband", "recharge", "lic", "indane", "bharatgas"]],
];

// Long names also match inside run-together words ("SWIGGYINSTAMART",
// "amazonpay"); short ones only as whole words, so "ola" or "lic" don't match
// "Coca Cola" or "Public".
const LONG_NAME = 6;

const BRAND_RULES = BRANDS.flatMap(([category, names]) =>
  names.map((name) => {
    const words = normaliseName(name);
    const joined = words.replace(/ /g, "");
    return { category, words, joined, long: joined.length >= LONG_NAME };
  })
);

/** The text a brand is looked for in: the payee name and the UPI ID's handle. */
const brandText = ({ merchant, upiId }) => {
  const handle = clean(upiId).split("@")[0];
  return normaliseName(`${clean(merchant)} ${handle}`);
};

/** A well-known merchant's category, or null. */
export const brandCategory = (transaction) => {
  const text = brandText(transaction);
  if (!text) return null;
  const spaced = ` ${text} `;
  const joined = text.replace(/ /g, "");
  const rule = BRAND_RULES.find((brand) => (brand.long ? joined.includes(brand.joined) : spaced.includes(` ${brand.words} `)));
  return rule ? rule.category : null;
};

/**
 * The user's latest chosen category per payee, for the payees in `rows`:
 * { byUpiId: Map, byName: Map }. One query.
 */
const findChoices = async (db, userId, rows) => {
  const upiIds = [...new Set(rows.map((row) => clean(row.upiId).toLowerCase()).filter(Boolean))];
  const merchants = [...new Set(rows.map((row) => clean(row.merchant)).filter(Boolean))];
  const byUpiId = new Map();
  const byName = new Map();
  if (upiIds.length === 0 && merchants.length === 0) return { byUpiId, byName };

  const chosen = await db.transaction.findMany({
    where: {
      userId,
      debited: true,
      categoryAuto: false,
      category: { not: ExpenseCategory.OTHER },
      OR: [
        ...(upiIds.length > 0 ? [{ upiId: { in: upiIds } }] : []),
        ...merchants.map((merchant) => ({ merchant: { equals: merchant, mode: "insensitive" } })),
      ],
    },
    select: { upiId: true, merchant: true, category: true },
    orderBy: [{ transactionDate: "desc" }, { updatedAt: "desc" }],
  });

  // Newest first, so the first one seen per payee is the latest choice.
  for (const row of chosen) {
    const upiId = clean(row.upiId).toLowerCase();
    const name = normaliseName(row.merchant);
    if (upiId && !byUpiId.has(upiId)) byUpiId.set(upiId, row.category);
    if (name && !byName.has(name)) byName.set(name, row.category);
  }
  return { byUpiId, byName };
};

/**
 * Copies of `rows` (new transactions of one user, ready for createMany) with a
 * suggested category: { category, categoryAuto: true }. Rows with no
 * suggestion, and money received, are returned unchanged.
 */
// Rows looked at per lookup of the user's choices.
const BATCH = 200;

export const createCategorySuggester = ({ db = prisma } = {}) => ({
  async suggest(userId, rows) {
    const spends = rows.filter((row) => row.debited === true);
    if (spends.length === 0) return rows;

    const { byUpiId, byName } = await findChoices(db, userId, spends);

    return rows.map((row) => {
      if (row.debited !== true) return row;
      const upiId = clean(row.upiId).toLowerCase();
      const category =
        (upiId && byUpiId.get(upiId)) || byName.get(normaliseName(row.merchant)) || brandCategory(row);
      return category && category !== ExpenseCategory.OTHER ? { ...row, category, categoryAuto: true } : row;
    });
  },

  /**
   * The "Suggest categories" button: the same suggestions for this user's
   * imported spends (SMS and Gmail) that are still OTHER and were never
   * given a category. Manual transactions and categories the user chose are
   * not touched. Returns { checked, updated }.
   */
  async suggestForExisting(userId) {
    const where = {
      userId,
      source: { in: [TransactionSource.SMS, TransactionSource.EMAIL] },
      debited: true,
      category: ExpenseCategory.OTHER,
      categoryAuto: false,
    };
    const rows = await db.transaction.findMany({ where, select: { id: true, debited: true, merchant: true, upiId: true } });

    const idsByCategory = new Map();
    for (let start = 0; start < rows.length; start += BATCH) {
      const suggested = await this.suggest(userId, rows.slice(start, start + BATCH));
      for (const row of suggested) {
        if (!row.categoryAuto) continue;
        if (!idsByCategory.has(row.category)) idsByCategory.set(row.category, []);
        idsByCategory.get(row.category).push(row.id);
      }
    }
    if (idsByCategory.size === 0) return { checked: rows.length, updated: 0 };

    // Still OTHER and unchosen when written: a row the user edits meanwhile is skipped.
    const results = await db.$transaction(
      [...idsByCategory].map(([category, ids]) =>
        db.transaction.updateMany({ where: { ...where, id: { in: ids } }, data: { category, categoryAuto: true } })
      )
    );
    return { checked: rows.length, updated: results.reduce((sum, result) => sum + (result.count ?? 0), 0) };
  },
});

export const categorySuggester = createCategorySuggester();
