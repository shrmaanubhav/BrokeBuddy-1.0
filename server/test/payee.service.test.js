import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
  UNKNOWN_PAYEE,
  buildNicknameLookup,
  resolveDisplayName,
} from "../src/services/payee.service.js";

const lookup = buildNicknameLookup({ "rahul.k@okaxis": "Rahul" });

describe("resolveDisplayName", () => {
  test("the user's nickname wins over the merchant", () => {
    const tx = { upiId: "rahul.k@okaxis", merchant: "RAHUL KUMAR" };

    assert.equal(resolveDisplayName(tx, lookup), "Rahul");
  });

  test("nickname lookup ignores case and surrounding spaces", () => {
    const tx = { upiId: "  Rahul.K@OKAXIS ", merchant: null };

    assert.equal(resolveDisplayName(tx, lookup), "Rahul");
  });

  test("merchant is used when there is no nickname", () => {
    const tx = { upiId: "shop@ybl", merchant: "  Zepto Market  " };

    assert.equal(resolveDisplayName(tx, lookup), "Zepto Market");
  });

  test("a Gmail import with no merchant falls back to the full UPI ID", () => {
    const tx = { upiId: "rahul.kumar@okhdfc", merchant: null };

    assert.equal(resolveDisplayName(tx, lookup), "rahul.kumar@okhdfc");
  });

  test("blank merchant counts as missing", () => {
    const tx = { upiId: "shop@ybl", merchant: "   " };

    assert.equal(resolveDisplayName(tx, lookup), "shop@ybl");
  });

  test("nothing to go on gives Unknown", () => {
    assert.equal(resolveDisplayName({ upiId: null, merchant: null }, lookup), UNKNOWN_PAYEE);
    assert.equal(resolveDisplayName({}, new Map()), UNKNOWN_PAYEE);
  });

  test("works without a nickname lookup", () => {
    assert.equal(resolveDisplayName({ upiId: "a@ybl", merchant: "Cafe" }), "Cafe");
  });
});

describe("buildNicknameLookup", () => {
  test("keys are lower-cased and trimmed; blank entries are skipped", () => {
    const built = buildNicknameLookup({
      " Mom@OKSBI ": " Mom ",
      "blank@ybl": "   ",
      "": "No UPI",
    });

    assert.deepEqual([...built.entries()], [["mom@oksbi", "Mom"]]);
  });

  test("handles a missing map", () => {
    assert.equal(buildNicknameLookup().size, 0);
    assert.equal(buildNicknameLookup(undefined).size, 0);
  });
});
