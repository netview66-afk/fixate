import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { signedByNow } from "../cryptopay.js";

test("crypto: only a notice signed with our secret is accepted", () => {
  const sig = createHmac("sha512", "s").update('{"a":{"b":2,"c":1},"z":1}').digest("hex");
  assert.equal(signedByNow({ z: 1, a: { c: 1, b: 2 } }, sig, "s"), true);
  assert.equal(signedByNow({ z: 2, a: { c: 1, b: 2 } }, sig, "s"), false);
  assert.equal(signedByNow({ z: 1 }, undefined, "s"), false);
});
