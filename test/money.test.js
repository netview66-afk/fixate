import { test } from "node:test";
import assert from "node:assert/strict";
await import("../public/money.js");
const { money } = globalThis;

test("dollars by default, and only plain amounts are read", () => {
  assert.equal(money.code, "USD");
  assert.equal(money.parse("$1,250.50"), 125050);
  assert.equal(money.parse("₦5,000"), 500000);
  for (const bad of ["5,50", "about 5", "-4", ""]) assert.equal(money.parse(bad), null, bad);
  assert.match(money.format(2900), /29/);
});
