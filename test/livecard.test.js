import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

process.chdir(mkdtempSync(join(tmpdir(), "lc-")));
mkdirSync("data");
Object.assign(process.env, { STRIPE_SECRET_KEY: "sk_test_x", LIVE_FEE_PERCENT: "5", BASE_URL: "https://shop.example" });

test("which prices can be paid by card", async () => {
  const { cardPrice } = await import("../livecard.js");
  assert.deepEqual(cardPrice("$25"), { currency: "usd", minor: 2500 });
  assert.deepEqual(cardPrice("£40"), { currency: "gbp", minor: 4000 });
  assert.deepEqual(cardPrice("€12.50"), { currency: "eur", minor: 1250 });
  assert.deepEqual(cardPrice("C$30"), { currency: "cad", minor: 3000 });
  assert.deepEqual(cardPrice("USD 1.5k"), { currency: "usd", minor: 150000 });
  for (const no of ["₦5k", "5000", "GHS 50", "$0.20", "€ and £ 5", "free", "NGN 5000"]) assert.equal(cardPrice(no), null, no);
});

test("a card sale is paid only when Stripe itself says so, and the seller's Stripe account receives it", async () => {
  await import("../accounts.js"); // makes the users table
  const { livePayRoutes } = await import("../livepay.js");
  const { liveCardRoutes } = await import("../livecard.js");
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync("data/app.db");
  db.exec(`CREATE TABLE rooms (email TEXT, id TEXT, item TEXT, price TEXT);
    CREATE TABLE orders (id INTEGER PRIMARY KEY, email TEXT, customer TEXT, phone TEXT, item TEXT, kobo INTEGER, currency TEXT, paid INTEGER DEFAULT 0, made INTEGER);
    INSERT INTO users (email) VALUES ('s@x.co'); INSERT INTO rooms VALUES ('s@x.co', 'r1', 'red bag', '$25');`);
  const seen = [];
  let session = { payment_status: "unpaid", currency: "usd", amount_total: 2500 }, account = { charges_enabled: false, details_submitted: false };
  const stripe = async (url, init = {}) => {
    const path = new URL(url).pathname, body = Object.fromEntries(new URLSearchParams(init.body ?? ""));
    seen.push({ path, body, account: init.headers?.["Stripe-Account"] });
    if (path === "/v1/accounts" && init.method === "POST") return Response.json({ id: "acct_1" });
    if (path === "/v1/account_links") return Response.json({ url: "https://connect.stripe.com/setup/x" });
    if (path === "/v1/accounts/acct_1") return Response.json(account);
    if (path === "/v1/checkout/sessions" && init.method === "POST") return Response.json({ id: "cs_1", url: "https://checkout.stripe.com/c/pay/cs_1" });
    if (path === "/v1/checkout/sessions/cs_1") return Response.json(session);
    return Response.json({ error: { message: "unexpected " + path } }, { status: 404 });
  };
  const routes = {}, locals = {};
  const app = { locals, get: (p, ...f) => (routes[`GET ${p}`] = f.at(-1)), post: (p, ...f) => (routes[`POST ${p}`] = f.at(-1)) };
  livePayRoutes(app); liveCardRoutes(app, stripe);
  const call = async (name, req) => {
    let out, code = 200;
    await routes[name]({ ip: "1", email: "s@x.co", ...req }, { status(c) { code = c; return this; }, json: (v) => (out = v), set() { return this; } });
    return { code, out };
  };

  // Before the seller finishes Stripe's form, nothing can be paid by card.
  assert.equal((await call("GET /api/card/setup", {})).out.status, "none");
  assert.deepEqual((await call("GET /api/watch/:id/card", { params: { id: "r1" } })).out, {});
  assert.equal((await call("POST /api/card/setup", { body: {} })).code, 400);
  const started = await call("POST /api/card/setup", { body: { business: "Ada Shop" } });
  assert.equal(started.out.url, "https://connect.stripe.com/setup/x");
  assert.equal(seen.find((s) => s.path === "/v1/accounts").body.type, "express");
  assert.equal((await call("GET /api/card/setup", {})).out.status, "pending");
  assert.deepEqual((await call("GET /api/watch/:id/card", { params: { id: "r1" } })).out, {});
  account = { charges_enabled: true, details_submitted: true };
  assert.equal((await call("GET /api/card/setup", {})).out.status, "ready");
  assert.deepEqual((await call("GET /api/watch/:id/card", { params: { id: "r1" } })).out, { holder: "Ada Shop", currency: "USD", amount: 25 });

  const body = { name: "Ada Obi", phone: "2348030000000", email: "a@b.co", item: "red bag", price: "$25", announce: true };
  assert.equal((await call("POST /api/watch/:id/card-pay", { params: { id: "r1" }, body: { ...body, price: "$1" } })).code, 409, "the price must be the pinned price");
  const pay = await call("POST /api/watch/:id/card-pay", { params: { id: "r1" }, body });
  assert.equal(pay.out.url, "https://checkout.stripe.com/c/pay/cs_1");
  const made = seen.findLast((s) => s.path === "/v1/checkout/sessions");
  assert.equal(made.account, "acct_1", "a direct charge on the seller's account");
  assert.equal(made.body["line_items[0][price_data][unit_amount]"], "2500");
  assert.equal(made.body["payment_intent_data[application_fee_amount]"], "125", "5% of $25");
  const { ref } = db.prepare("SELECT ref FROM sales").get();
  assert.match(ref, /^lc-/);
  const order = () => ({ ...db.prepare("SELECT paid, kobo, currency FROM orders").get() });
  assert.equal(await locals.settleCardSale(ref), false);
  session = { payment_status: "paid", currency: "usd", amount_total: 100 };
  assert.equal(await locals.settleCardSale(ref), false, "too little money is not paid");
  session = { payment_status: "paid", currency: "eur", amount_total: 2500 };
  assert.equal(await locals.settleCardSale(ref), false, "another currency is not paid");
  assert.equal(order().paid, 0);
  session = { payment_status: "paid", currency: "usd", amount_total: 2500 };
  assert.equal(await locals.settleCardSale("cs_1"), true, "found by Stripe's own session id too (webhook)");
  assert.deepEqual(order(), { paid: 1, kobo: 2500, currency: "USD" });
  assert.equal(await locals.settleCardSale("not-a-card-sale"), true);

  // The receipt reads from the same table.
  const receipt = await call("GET /api/receipt/:ref", { params: { ref } });
  assert.deepEqual({ paid: receipt.out.paid, currency: receipt.out.currency, amount: receipt.out.amount, holder: receipt.out.holder }, { paid: true, currency: "USD", amount: 25, holder: "Ada Shop" });
});
