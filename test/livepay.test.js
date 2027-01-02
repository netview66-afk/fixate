import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

test("only Paystack's confirmation marks a live order paid, and referrals pay once", async () => {
  process.chdir(mkdtempSync(join(tmpdir(), "lp-")));
  mkdirSync("data");
  Object.assign(process.env, { PAYSTACK_SECRET_KEY: "sk_test_x", REFERRAL_CREDITS: "50" });
  const { rewardReferrer } = await import("../accounts.js");
  const { livePayRoutes, payable } = await import("../livepay.js");
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync("data/app.db");
  db.exec(`CREATE TABLE rooms (email TEXT, id TEXT, item TEXT, price TEXT);
    CREATE TABLE orders (id INTEGER PRIMARY KEY, email TEXT, customer TEXT, phone TEXT, item TEXT, kobo INTEGER, currency TEXT, paid INTEGER DEFAULT 0, made INTEGER);
    INSERT INTO users (email) VALUES ('s@x.co'); INSERT INTO rooms VALUES ('s@x.co', 'r1', 'red bag', '₦5k');`);
  let paid = { status: "abandoned" };
  const routes = {}, locals = {};
  const app = { locals, get: (p, ...f) => (routes[`GET ${p}`] = f.at(-1)), post: (p, ...f) => (routes[`POST ${p}`] = f.at(-1)) };
  livePayRoutes(app, async (url) => Response.json({ status: true, data: url.includes("verify") ? paid : { authorization_url: "https://pay" } }));
  db.exec("INSERT INTO payouts VALUES ('s@x.co', 'ACCT_1', 'Ada Shop', '1234')");
  const call = async (name, req) => {
    let out;
    await routes[name]({ ip: "1", ...req }, { status() { return this; }, json: (v) => (out = v) });
    return out;
  };
  const body = { name: "Ada Obi", phone: "2348030000000", email: "a@b.co", item: "red bag", price: "₦5k", announce: true };
  assert.equal((await call("POST /api/watch/:id/pay", { params: { id: "r1" }, body })).url, "https://pay");
  const { ref } = db.prepare("SELECT ref FROM sales").get();
  const order = () => db.prepare("SELECT paid, kobo FROM orders").get();
  assert.equal(await locals.settleSale(ref), false);
  paid = { status: "success", currency: "NGN", amount: 100 };
  assert.equal(await locals.settleSale(ref), false, "too little money is not paid");
  assert.equal(order().paid, 0);
  paid = { status: "success", currency: "NGN", amount: 500_000 };
  assert.equal(await locals.settleSale(ref), true);
  assert.deepEqual({ ...order() }, { paid: 1, kobo: 500_000 });
  assert.equal(payable(500_000, "$5000"), false);

  db.exec("INSERT INTO referrals (invited, referrer) VALUES ('new@x.co', 's@x.co')");
  rewardReferrer("new@x.co");
  rewardReferrer("new@x.co");
  assert.equal(db.prepare("SELECT credits FROM users WHERE email = 's@x.co'").get().credits, 50);
});
