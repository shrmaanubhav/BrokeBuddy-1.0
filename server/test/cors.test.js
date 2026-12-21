// Every method a public route uses must be allowed cross-origin, or the
// browser blocks it at the preflight (PATCH once was missing: edits failed
// in the deployed web app while working in dev mode).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";

import { CORS_METHODS } from "../src/lib/corsMethods.js";

const routesDir = new URL("../src/routes/", import.meta.url);

test("CORS allows every method the routers use", async () => {
  const used = new Set();
  for (const file of readdirSync(routesDir).filter((f) => f.endsWith(".routes.js"))) {
    const { default: router } = await import(new URL(file, routesDir));
    for (const layer of router.stack ?? []) {
      for (const method of Object.keys(layer.route?.methods ?? {})) used.add(method.toUpperCase());
    }
  }
  assert.ok(used.has("PATCH"), "expected the transactions PATCH route");
  for (const method of used) assert.ok(CORS_METHODS.includes(method), `${method} is used by a route but not allowed by CORS`);
});
