import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Importing accounts.js opens a database, so do it in a scratch folder.
const dir = mkdtempSync(join(tmpdir(), "stripe-"));
mkdirSync(join(dir, "data"));
process.chdir(dir);
const { signedByStripe } = await import("../accounts.js").catch(async () => import(new URL("../accounts.js", import.meta.url)));

test("only a fresh, correctly signed Stripe message is accepted", () => {
  const body = Buffer.from('{"type":"checkout.session.completed"}'), t = 1_800_000_000;
  const v1 = createHmac("sha256", "whsec_test").update(`${t}.`).update(body).digest("hex");
  const ok = (header, now = t * 1000, b = body) => signedByStripe(b, header, "whsec_test", now);
  assert.equal(ok(`t=${t},v1=${v1}`), true);
  assert.equal(ok(`t=${t},v1=${v1}`, (t + 600) * 1000), false, "too old");
  assert.equal(ok(`t=${t},v1=${v1}`, t * 1000, Buffer.from("{}")), false, "changed body");
  assert.equal(ok(""), false);
});
