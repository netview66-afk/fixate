// Card payment during a live sale, through Stripe. The seller connects their own Stripe account (Stripe Connect, Express), so the buyer pays on
// Stripe's page and the money goes to the seller's Stripe balance. The seller pays Stripe's fee; this site keeps LIVE_FEE_PERCENT, if set.
// An order counts as paid only after Stripe itself says so. Naira prices keep the Paystack button (livepay.js).
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { requireUser, emailOn, isVerified } from "./accounts.js";
import { amountOf } from "./livepay.js";
import { placeName } from "./livesummary.js";

const clean = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

// "$25", "£40", "€12.50", "C$30", "USD 25" -> { currency: "usd", minor: 2500 }. Anything else (naira, cedi, a price with no sign) is not payable by card here.
export function cardPrice(price) {
  const s = String(price);
  const words = s.match(/(?<![a-z])(usd|gbp|eur|cad|aud)(?![a-z])/i)?.[1]?.toLowerCase();
  const signs = [/C\$/.test(s) && "cad", /A\$/.test(s) && "aud", s.includes("£") && "gbp", s.includes("€") && "eur", /(?<![CA])\$/.test(s) && "usd"].filter(Boolean);
  const sign = signs[0] ?? null, currency = words ?? sign;
  if (!currency || signs.length > 1 || /₦|ngn|naira|ghs|kes|zar|inr|₹/i.test(s) || (words && sign && words !== sign)) return null;
  const minor = amountOf(s);
  return minor >= 100 && minor <= 100_000_000 ? { currency, minor } : null; // Stripe's own minimum is about 50 cents
}

export function liveCardRoutes(app, send = fetch) {
  const { BASE_URL: base = "http://localhost:3000" } = process.env;
  const fee = Math.min(20, Math.max(0, Number(process.env.LIVE_FEE_PERCENT) || 0));
  const on = () => Boolean(process.env.STRIPE_SECRET_KEY);
  const db = new DatabaseSync("data/app.db"), q = (sql) => db.prepare(sql);
  db.exec("CREATE TABLE IF NOT EXISTS stripe_accounts (email TEXT PRIMARY KEY, acct TEXT, business TEXT, ready INTEGER DEFAULT 0)");
  db.exec("CREATE TABLE IF NOT EXISTS sales (ref TEXT PRIMARY KEY, seller TEXT, order_id INTEGER, first TEXT, item TEXT, kobo INTEGER, announce INTEGER, paid INTEGER DEFAULT 0, made INTEGER)");
  for (const [col, def] of [["provider", "TEXT DEFAULT 'paystack'"], ["currency", "TEXT DEFAULT 'NGN'"], ["session", "TEXT"]])
    if (!q("PRAGMA table_info(sales)").all().some((c) => c.name === col)) db.exec(`ALTER TABLE sales ADD COLUMN ${col} ${def}`);

  const api = async (path, form, acct) => {
    const r = await send(`https://api.stripe.com/v1${path}`, {
      method: form ? "POST" : "GET",
      headers: { Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`, ...(acct && { "Stripe-Account": acct }), ...(form && { "Content-Type": "application/x-www-form-urlencoded" }) },
      body: form && new URLSearchParams(form),
      signal: AbortSignal.timeout(20_000),
    });
    const out = await r.json();
    if (!r.ok) throw new Error(out.error?.message ?? `Stripe ${r.status}`);
    return out;
  };
  const tries = new Map();
  const allow = (what, max) => {
    const now = Date.now();
    if (tries.size > 10_000) tries.clear();
    let u = tries.get(what);
    if (!u || now - u.since > 3_600_000) tries.set(what, (u = { since: now, n: 0 }));
    return ++u.n <= max;
  };
  const room = (id) => q("SELECT r.* FROM rooms r JOIN users u ON u.email = r.email WHERE r.id = ? AND u.banned = 0").get(String(id));
  const account = (email) => q("SELECT * FROM stripe_accounts WHERE email = ?").get(email);

  // Asks Stripe whether the seller finished onboarding, and remembers the answer.
  async function check(email) {
    const a = account(email);
    if (!a || a.ready || !on()) return a;
    const s = await api(`/accounts/${a.acct}`);
    const ready = s.charges_enabled && s.details_submitted ? 1 : 0;
    if (ready) q("UPDATE stripe_accounts SET ready = 1 WHERE email = ?").run(email);
    return { ...a, ready };
  }

  // ---- the seller ----
  app.get("/api/card/setup", requireUser, async (req, res) => {
    const a = await check(req.email).catch(() => account(req.email));
    res.json({ on: on(), fee, status: !a ? "none" : a.ready ? "ready" : "pending", business: a?.business ?? "" });
  });
  app.post("/api/card/setup", requireUser, async (req, res) => {
    const business = clean(req.body?.business, 60);
    if (!on()) return res.status(400).json({ error: "Card payments are not set up on this site yet." });
    if (!business) return res.status(400).json({ error: "Add your shop name first." });
    if (emailOn() && !isVerified(req.email)) return res.status(403).json({ error: "Verify your email first, on the account page." });
    if (!allow(`cs:${req.email}`, 10)) return res.status(429).json({ error: "Too many tries. Try again later." });
    try {
      let a = account(req.email);
      if (!a) {
        const made = await api("/accounts", { type: "express", email: req.email, "business_profile[name]": business, "capabilities[card_payments][requested]": "true", "capabilities[transfers][requested]": "true" });
        q("INSERT INTO stripe_accounts (email, acct, business) VALUES (?, ?, ?)").run(req.email, made.id, business);
        a = account(req.email);
      } else if (a.business !== business) q("UPDATE stripe_accounts SET business = ? WHERE email = ?").run(business, req.email);
      // A link works once; finishing or coming back later just asks for a new one.
      const link = await api("/account_links", { account: a.acct, type: "account_onboarding", refresh_url: `${base}/studio.html?card=again`, return_url: `${base}/studio.html?card=done` });
      res.json({ url: link.url });
    } catch (e) {
      console.error("Card setup:", e.message);
      res.status(502).json({ error: "Stripe could not start the setup." });
    }
  });

  // ---- the buyer ----
  app.get("/api/watch/:id/card", (req, res) => {
    const r = room(req.params.id), a = r && account(r.email), c = r && cardPrice(r.price);
    res.json(on() && a?.ready && r.item && c ? { holder: a.business, currency: c.currency.toUpperCase(), amount: c.minor / 100 } : {});
  });

  app.post("/api/watch/:id/card-pay", async (req, res) => {
    const r = room(req.params.id), a = r && account(r.email), c = r && cardPrice(r.price);
    const name = clean(req.body?.name, 60), phone = String(req.body?.phone ?? "").replace(/[\s()+-]/g, "");
    const email = clean(req.body?.email, 100).toLowerCase();
    if (!on() || !a?.ready || !r.item || !c) return res.status(400).json({ error: "This product cannot be paid by card here." });
    if (req.body?.item !== r.item || req.body?.price !== r.price) return res.status(409).json({ error: "The product just changed. Check it and press again." });
    if (!name || !/^[1-9]\d{7,14}$/.test(phone) || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
      return res.status(400).json({ error: "Add your name, email, and phone number with country code." });
    if (!allow(`c:${r.id}:${req.ip}`, 10) || !allow(`c:${r.id}`, 200) || q("SELECT COUNT(*) AS n FROM orders WHERE email = ?").get(r.email).n >= 500)
      return res.status(429).json({ error: "Payments are busy. Please use WhatsApp." });
    const ref = `lc-${randomBytes(12).toString("hex")}`;
    try {
      const form = {
        mode: "payment", customer_email: email, client_reference_id: ref,
        success_url: `${base}/receipt/${ref}`, cancel_url: `${base}/live/${r.id}${placeName(req.body?.from) ? `?from=${req.body.from}` : ""}`,
        "line_items[0][quantity]": "1", "line_items[0][price_data][currency]": c.currency,
        "line_items[0][price_data][unit_amount]": String(c.minor), "line_items[0][price_data][product_data][name]": r.item,
      };
      if (fee) form["payment_intent_data[application_fee_amount]"] = String(Math.round(c.minor * fee / 100));
      const session = await api("/checkout/sessions", form, a.acct); // a direct charge: the seller's own Stripe account is paid
      const order = q("INSERT INTO orders (email, customer, phone, item, kobo, currency, made, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(r.email, name, phone, r.item, c.minor, c.currency.toUpperCase(), Date.now(), placeName(req.body?.from));
      q("INSERT INTO sales (ref, seller, order_id, first, item, kobo, announce, made, provider, currency, session) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'stripe', ?, ?)")
        .run(ref, r.email, Number(order.lastInsertRowid), name.split(" ")[0].slice(0, 16), r.item, c.minor, req.body?.announce === true ? 1 : 0, Date.now(), c.currency.toUpperCase(), session.id);
      res.json({ url: session.url });
    } catch (e) {
      console.error("Card payment:", e.message);
      res.status(502).json({ error: "Could not start the payment." });
    }
  });

  // Paid only when Stripe says this session was paid, in this currency, for at least this amount. The reference can be our own (lc-...) or Stripe's session id.
  async function settle(ref) {
    const s = q("SELECT * FROM sales WHERE provider = 'stripe' AND (ref = ? OR session = ?)").get(ref, ref);
    if (!s) return true; // not a card sale: nothing waiting
    if (s.paid) return true;
    const a = account(s.seller);
    const t = await api(`/checkout/sessions/${encodeURIComponent(s.session)}`, undefined, a?.acct);
    if (t.payment_status !== "paid" || String(t.currency).toLowerCase() !== s.currency.toLowerCase() || !(Number(t.amount_total) >= s.kobo)) return false;
    if (q("UPDATE sales SET paid = 1, made = ? WHERE ref = ? AND paid = 0").run(Date.now(), s.ref).changes)
      q("UPDATE orders SET paid = 1 WHERE id = ? AND email = ?").run(s.order_id, s.seller);
    return true;
  }
  app.locals.settleCardSale = settle;

  // A buyer who closed the tab before the receipt page loaded is still found: the seller's own screen asks for the newest unpaid card sales.
  app.get("/api/card/refresh", requireUser, async (req, res) => {
    const since = Date.now() - 2 * 86_400_000;
    const open = q("SELECT ref FROM sales WHERE seller = ? AND provider = 'stripe' AND paid = 0 AND made > ? ORDER BY made DESC LIMIT 8").all(req.email, since);
    let changed = 0;
    for (const { ref } of open) if (await settle(ref).catch(() => false) && q("SELECT paid FROM sales WHERE ref = ?").get(ref).paid) changed++;
    res.json({ checked: open.length, paid: changed });
  });
}
