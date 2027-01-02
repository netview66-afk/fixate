import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { signedByPaystack } from "../paystack.js";

const sign = (secret, text) => createHmac("sha512", secret).update(text).digest("hex");
test("paystack: old and new signatures are checked", () => {
  const raw = Buffer.from('{"a":1}'), keys = { key: "sk", signing: "whsec_x" }, now = 1_000_000_000;
  assert.equal(signedByPaystack(raw, { "x-paystack-signature": sign("sk", raw) }, keys, now), true);
  assert.equal(signedByPaystack(raw, { "paystack-signature": `t=1000000,v1=whk_1:${sign("whsec_x", '1000000.{"a":1}')}` }, keys, now), true);
  assert.equal(signedByPaystack(raw, { "paystack-signature": `t=1,v1=whk_1:${sign("whsec_x", '1.{"a":1}')}` }, keys, now), false);
  assert.equal(signedByPaystack(raw, {}, keys, now), false);
});
