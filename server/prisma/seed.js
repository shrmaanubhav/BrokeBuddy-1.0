// Made-up data for local development (./brokebuddy-dev). Never for production.
//
// - Makes sure the phone test user exists (+91 99999 00001: a Firebase test
//   number, so the emulator can log in with code 123456 and no SMS).
// - Gives every user who has no transactions yet about two and a half months
//   of made-up payments (UPI, bank SMS, email and manual ones), budgets,
//   payee nicknames and a BUD chat. Run it again after logging in on the web
//   with Google for the first time, and that new account gets data too.
//
// Refuses to run unless DATABASE_URL points at this machine.

import { PrismaClient } from "@prisma/client";

const TEST_PHONE = "+919999900001";
const DAYS = 75;

const url = process.env.DATABASE_URL ?? "";
const host = url.replace(/^[a-z]+:\/\/(?:[^@/]*@)?([^:/?]+).*$/i, "$1");
if (!["localhost", "127.0.0.1", "::1"].includes(host)) {
  console.error("Refusing to seed: DATABASE_URL must point at a local database (localhost / 127.0.0.1).");
  process.exit(1);
}

const prisma = new PrismaClient();

// Same data for the same user every time: a small seeded random generator.
const rng = (text) => {
  let a = [...text].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const PAYEES = {
  swiggy: { merchant: "Swiggy", upiId: "swiggy@icici", category: "DINING" },
  zomato: { merchant: "Zomato", upiId: "zomato@hdfcbank", category: "DINING" },
  chai: { merchant: "Sharma Tea Stall", upiId: "sharmatea@okaxis", category: "DINING" },
  uber: { merchant: "Uber", upiId: "uber@axisbank", category: "TRAVEL" },
  ola: { merchant: "Ola", upiId: "olacabs@ybl", category: "TRAVEL" },
  irctc: { merchant: "IRCTC", upiId: "irctc@sbi", category: "TRAVEL" },
  fuel: { merchant: "Indian Oil", upiId: "indianoil@sbi", category: "TRAVEL" },
  amazon: { merchant: "Amazon", upiId: "amazon@apl", category: "SHOPPING" },
  dmart: { merchant: "DMart", upiId: "dmart@hdfcbank", category: "SHOPPING" },
  myntra: { merchant: "Myntra", upiId: "myntra@icici", category: "SHOPPING" },
  rent: { merchant: "R K Properties", upiId: "rkproperties@okaxis", category: "BILLS" },
  power: { merchant: "City Power Ltd", upiId: "citypower@sbi", category: "BILLS" },
  phone: { merchant: "Jio Prepaid", upiId: "jio@sbi", category: "BILLS" },
  netflix: { merchant: "Netflix", upiId: "netflix@hdfcbank", category: "SUBSCRIPTIONS" },
  spotify: { merchant: "Spotify", upiId: "spotify@icici", category: "SUBSCRIPTIONS" },
  friend: { merchant: "RAHUL VERMA", upiId: "rahul.verma@okicici", category: "OTHER" },
  friend2: { merchant: "PRIYA NAIR", upiId: "priya.nair@ybl", category: "OTHER" },
};

// A time on a past day; today's are never later than now.
const dayAt = (daysAgo, hour, minute) => {
  const now = new Date();
  const d = new Date(now);
  d.setHours(hour, minute, 0, 0);
  d.setDate(d.getDate() - daysAgo);
  return d > now ? new Date(now.getTime() - (hour + minute) * 60000) : d;
};

const transactionsFor = (userId) => {
  const r = rng(userId);
  const between = (lo, hi) => Math.round(lo + r() * (hi - lo));
  const rows = [];
  let ref = 600000000000 + Math.floor(r() * 1e8) * 1000;
  const sources = ["SMS", "SMS", "SMS", "EMAIL", "MANUAL"];

  const add = (daysAgo, payee, amount, { debited = true, source, notes, category, auto = false } = {}) => {
    const p = PAYEES[payee] ?? payee;
    const src = source ?? sources[Math.floor(r() * sources.length)];
    rows.push({
      userId,
      source: src,
      amount,
      debited,
      transactionDate: dayAt(daysAgo, between(8, 22), between(0, 59)),
      category: debited ? (category ?? p.category) : "OTHER",
      categoryAuto: auto,
      merchant: p.merchant,
      upiId: p.upiId ?? null,
      upiReference: src === "MANUAL" ? null : String((ref += between(1, 97))),
      notes: notes ?? null,
    });
  };

  for (let daysAgo = DAYS; daysAgo >= 0; daysAgo -= 1) {
    const date = dayAt(daysAgo, 12, 0);
    const dom = date.getDate();
    const dow = date.getDay();

    if (dom === 1) add(daysAgo, { merchant: "ACME Technologies Payroll", upiId: null }, 52000, { debited: false, source: "EMAIL", notes: "Salary" });
    if (dom === 3) add(daysAgo, "rent", 14000, { source: "SMS", notes: "Rent" });
    if (dom === 7) add(daysAgo, "power", between(1100, 1900), { source: "EMAIL" });
    if (dom === 12) add(daysAgo, "phone", 299);
    if (dom === 15) add(daysAgo, "netflix", 199, { source: "SMS" });
    if (dom === 18) add(daysAgo, "spotify", 119, { source: "SMS" });
    if (dom === 10 || dom === 24) add(daysAgo, "fuel", between(450, 800));

    if (r() < 0.38) add(daysAgo, r() < 0.5 ? "swiggy" : "zomato", between(180, 690));
    if (r() < 0.45) add(daysAgo, "chai", between(15, 60), { source: "SMS" });
    if (r() < 0.22) add(daysAgo, r() < 0.6 ? "uber" : "ola", between(140, 460));
    if (dow === 6) add(daysAgo, "dmart", between(650, 2100));
    if (r() < 0.07) add(daysAgo, "amazon", between(350, 2800));
    if (r() < 0.12) add(daysAgo, "friend", between(200, 900), { source: "SMS" });
    if (r() < 0.05) add(daysAgo, "friend2", between(150, 600), { debited: false, source: "SMS" });
  }

  add(between(20, 40), "irctc", 845, { source: "EMAIL", notes: "Train to Jaipur" });
  add(between(5, 25), "myntra", 1499);

  // A few imported payments still waiting for a category, so "Suggest
  // categories" and "(suggested)" have something to show.
  add(2, "zomato", 412, { source: "SMS", category: "OTHER" });
  add(4, "uber", 236, { source: "SMS", category: "OTHER" });
  add(1, "swiggy", 318, { source: "SMS", category: "DINING", auto: true });
  add(3, { merchant: "KUMAR GENERAL STORE", upiId: "kumarstore@okhdfcbank" }, 140, { source: "SMS", category: "OTHER" });

  return rows;
};

const seedUser = async (user) => {
  const rows = transactionsFor(user.id);
  await prisma.transaction.createMany({ data: rows });

  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);
  const dining = rows
    .filter((t) => t.debited && t.category === "DINING" && t.transactionDate >= monthStart)
    .reduce((sum, t) => sum + t.amount, 0);

  await prisma.budget.createMany({
    data: [
      { userId: user.id, period: "MONTHLY", category: null, scopeKey: "ALL", amount: 45000 },
      { userId: user.id, period: "MONTHLY", category: "DINING", scopeKey: "DINING", amount: 4000 },
      { userId: user.id, period: "WEEKLY", category: "TRAVEL", scopeKey: "TRAVEL", amount: 1200 },
    ],
    skipDuplicates: true,
  });

  await prisma.nickname.createMany({
    data: [
      { userId: user.id, upiId: "rkproperties@okaxis", nickname: "Landlord" },
      { userId: user.id, upiId: "rahul.verma@okicici", nickname: "Rahul (roommate)" },
    ],
    skipDuplicates: true,
  });

  await prisma.conversation.create({
    data: {
      userId: user.id,
      title: "Dining this month",
      messages: {
        create: [
          { role: "USER", content: "How much have I spent on dining this month?" },
          {
            role: "ASSISTANT",
            content: `You've spent ₹${dining.toLocaleString("en-IN")} on dining this month, against your ₹4,000 dining budget.`,
          },
        ],
      },
    },
  });

  return rows.length;
};

const main = async () => {
  const testUser = await prisma.user.upsert({
    where: { phone: TEST_PHONE },
    update: {},
    create: { name: "Test User", phone: TEST_PHONE },
  });

  const users = await prisma.user.findMany({
    where: { transactions: { none: {} } },
    select: { id: true, name: true, phone: true, email: true },
  });

  if (users.length === 0) {
    console.log("Seed: every user already has data; nothing added.");
    return;
  }
  for (const user of users) {
    const count = await seedUser(user);
    const who = user.id === testUser.id ? `${user.name} (phone test user)` : user.name;
    console.log(`Seed: ${count} made-up transactions, 3 budgets, 2 nicknames and 1 chat for ${who}.`);
  }
};

main()
  .catch((err) => {
    console.error("Seed failed:", err.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
