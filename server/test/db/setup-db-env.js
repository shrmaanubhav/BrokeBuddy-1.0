// Database tests: the normal test env, but pointed at a throwaway database.
// Run them with `npm run test:db`, which starts and removes that database.
import "../setup-env.js";

if (!process.env.TEST_DATABASE_URL) {
  throw new Error("TEST_DATABASE_URL is not set. Run the database tests with: npm run test:db");
}
if (!/@(127\.0\.0\.1|localhost)[:/]/.test(process.env.TEST_DATABASE_URL)) {
  // These tests delete every row. Never point them at a real database.
  throw new Error("TEST_DATABASE_URL must be a local throwaway database");
}

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
