// For BUD's evaluation (scripts/run-evals.sh): loads python/evals/fixture.json
// into a throwaway database, then serves the real internal tool API and a
// local-only endpoint that mints a tool context for a fixture user.
//
// Never run against a real database: it deletes every row first.
import http from "node:http";
import { readFile } from "node:fs/promises";

import prisma from "../src/lib/prisma.js";
import { DEFAULT_SERVICES, createInternalApp } from "../src/internal/app.js";
import { SCOPES, mintToolContext } from "../src/internal/toolContext.js";
import { createBudgetService } from "../src/services/budget.service.js";

const LOCAL_DB = /@(127\.0\.0\.1|localhost)[:/]/;
if (!LOCAL_DB.test(process.env.DATABASE_URL ?? "")) {
  console.error("eval-server: DATABASE_URL must be a local throwaway database");
  process.exit(1);
}

const TOOLS_PORT = Number(process.env.EVAL_TOOLS_PORT ?? 4201);
const MINT_PORT = Number(process.env.EVAL_MINT_PORT ?? 4202);
const fixturePath = new URL("../../python/evals/fixture.json", import.meta.url);
const fixture = JSON.parse(await readFile(fixturePath, "utf8"));

await prisma.transaction.deleteMany();
await prisma.nickname.deleteMany();
await prisma.user.deleteMany();

const users = {};
for (const name of fixture.users) {
  const user = await prisma.user.create({ data: { name, email: `${name}@example.test`, googleId: `eval-${name}` } });
  users[name] = user.id;
}

await prisma.transaction.createMany({
  data: fixture.transactions.map((tx) => ({
    userId: users[tx.user],
    source: tx.source ?? "MANUAL",
    amount: tx.amount,
    debited: tx.debited,
    transactionDate: new Date(`${tx.date}T00:00:00.000Z`),
    category: tx.category,
    merchant: tx.merchant,
    upiId: tx.upiId,
  })),
});
await prisma.nickname.createMany({
  data: fixture.nicknames.map((n) => ({ userId: users[n.user], upiId: n.upiId, nickname: n.nickname })),
});

await prisma.budget.createMany({
  data: (fixture.budgets ?? []).map((b) => ({
    userId: users[b.user],
    period: b.period,
    category: b.category ?? null,
    scopeKey: b.category ?? "ALL",
    amount: b.amount,
  })),
});

// Budget periods follow the fixture's fixed "today" (10:00 in India), not the clock.
const services = {
  ...DEFAULT_SERVICES,
  budgets: createBudgetService({ now: () => new Date(`${fixture.today}T04:30:00Z`) }),
};
createInternalApp({ log: {}, services }).listen(TOOLS_PORT, "127.0.0.1");

http
  .createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    const userId = users[url.searchParams.get("user")];
    if (!userId) {
      res.writeHead(404).end();
      return;
    }
    // As in a real chat: read, and propose changes (which nothing here confirms).
    const toolContext = mintToolContext({
      userId,
      requestId: url.searchParams.get("rid") ?? "eval",
      scopes: [SCOPES.READ, SCOPES.PROPOSE],
    });
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ toolContext }));
  })
  .listen(MINT_PORT, "127.0.0.1", () => {
    console.log(`EVAL SERVER READY: ${fixture.transactions.length} transactions; tools on ${TOOLS_PORT}, contexts on ${MINT_PORT}`);
  });
