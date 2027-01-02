// Payment during a live sale. The money settles to the seller's own Paystack subaccount,
// and an order counts as paid only after Paystack itself confirms it.
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { requireUser, emailOn, isVerified, invite } from "./accounts.js";
import { buildSummary, placeName, addSourceColumn } from "./livesummary.js";

const clean = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
// Only naira prices can be paid here. A price in another currency keeps the WhatsApp button.
export const payable = (kobo, price) => kobo >= 10_000 && !/[$£€]|usd|gbp|eur|ghs|kes|zar/i.test(price);

export function livePayRoutes(app, send = fetch) {
  const { PAYSTACK_SECRET_KEY: key, BASE_URL: base = "http://localhost:3000" } = process.env;
  const fee = Math.min(20, Math.max(0, Number(process.env.LIVE_FEE_PERCENT) || 0));
  const db = new DatabaseSync("data/app.db"), q = (sql) => db.prepare(sql);
  db.exec("CREATE TABLE IF NOT EXISTS payouts (email TEXT PRIMARY KEY, code TEXT, holder TEXT, last4 TEXT)");
  db.exec("CREATE TABLE IF NOT EXISTS sales (ref TEXT PRIMARY KEY, seller TEXT, order_id INTEGER, first TEXT, item TEXT, kobo INTEGER, announce INTEGER, paid INTEGER DEFAULT 0, made INTEGER)");
  // Card sales (livecard.js) share this table, so the columns that tell them apart are added when missing.
  for (const [col, def] of [["provider", "TEXT DEFAULT 'paystack'"], ["currency", "TEXT DEFAULT 'NGN'"], ["session", "TEXT"]])
    if (!q("PRAGMA table_info(sales)").all().some((c) => c.name === col)) db.exec(`ALTER TABLE sales ADD COLUMN ${col} ${def}`);
  db.exec("CREATE TABLE IF NOT EXISTS stripe_accounts (email TEXT PRIMARY KEY, acct TEXT, business TEXT, ready INTEGER DEFAULT 0)");
  addSourceColumn(db);
  const api = async (path, body) => {
    const r = await send(`https://api.paystack.co${path}`, {
      ...(body && { method: "POST", body: JSON.stringify(body) }),
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(20_000),
    });
    const out = await r.json();
    if (!r.ok || !out.status) throw new Error(out.message ?? `status ${r.status}`);
    return out.data;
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
  const payout = (email) => q("SELECT * FROM payouts WHERE email = ?").get(email);

  app.get("/api/pay/setup", requireUser, async (req, res) => {
    const p = payout(req.email);
    const banks = key ? await api("/bank?country=nigeria").catch(() => []) : [];
    res.json({ on: Boolean(key), fee, account: p ? `${p.holder}, ****${p.last4}` : "", banks: banks.map((b) => ({ name: b.name, code: b.code })) });
  });
  app.post("/api/pay/setup", requireUser, async (req, res) => {
    const bank = clean(req.body?.bank, 10), account = clean(req.body?.account, 10), business = clean(req.body?.business, 60);
    if (!key || !/^\w{3,10}$/.test(bank) || !/^\d{10}$/.test(account) || !business)
      return res.status(400).json({ error: "Add your shop name, bank and 10-digit account number." });
    if (emailOn() && !isVerified(req.email)) return res.status(403).json({ error: "Verify your email first, on the account page." });
    if (!allow(`setup:${req.email}`, 5)) return res.status(429).json({ error: "Too many tries. Try again later." });
    try {
      const { account_name: holder } = await api(`/bank/resolve?account_number=${account}&bank_code=${bank}`);
      const sub = await api("/subaccount", { business_name: business, settlement_bank: bank, account_number: account, percentage_charge: fee });
      q("INSERT OR REPLACE INTO payouts VALUES (?, ?, ?, ?)").run(req.email, sub.subaccount_code, holder, account.slice(-4));
      res.json({ account: `${holder}, ****${account.slice(-4)}` });
    } catch (e) {
      console.error("Payout setup:", e.message);
      res.status(502).json({ error: "Paystack could not confirm that account." });
    }
  });

  app.get("/api/watch/:id/payee", (req, res) => {
    const r = room(req.params.id), p = r && payout(r.email);
    const kobo = r ? amountOf(r.price) : 0;
    res.json(key && p && r.item && payable(kobo, r.price) ? { holder: p.holder } : {});
  });

  app.post("/api/watch/:id/pay", async (req, res) => {
    const r = room(req.params.id), p = r && payout(r.email);
    const name = clean(req.body?.name, 60), phone = String(req.body?.phone ?? "").replace(/[\s()+-]/g, "");
    const email = clean(req.body?.email, 100).toLowerCase(), kobo = r ? amountOf(r.price) : 0;
    if (!key || !p || !r.item || !payable(kobo, r.price)) return res.status(400).json({ error: "This product cannot be paid here." });
    // The price the buyer saw must still be the price pinned.
    if (req.body?.item !== r.item || req.body?.price !== r.price) return res.status(409).json({ error: "The product just changed. Check it and press again." });
    if (!name || !/^[1-9]\d{7,14}$/.test(phone) || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
      return res.status(400).json({ error: "Add your name, email, and phone number with country code." });
    if (!allow(`p:${r.id}:${req.ip}`, 10) || !allow(`p:${r.id}`, 200) || q("SELECT COUNT(*) AS n FROM orders WHERE email = ?").get(r.email).n >= 500)
      return res.status(429).json({ error: "Payments are busy. Please use WhatsApp." });
    const ref = `lp-${randomBytes(12).toString("hex")}`;
    try {
      const data = await api("/transaction/initialize", { email, amount: kobo, currency: "NGN", reference: ref, subaccount: p.code, bearer: "subaccount", callback_url: `${base}/receipt/${ref}` });
      const order = q("INSERT INTO orders (email, customer, phone, item, kobo, currency, made, source) VALUES (?, ?, ?, ?, ?, 'NGN', ?, ?)").run(r.email, name, phone, r.item, kobo, Date.now(), placeName(req.body?.from));
      q("INSERT INTO sales (ref, seller, order_id, first, item, kobo, announce, made) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
        .run(ref, r.email, Number(order.lastInsertRowid), name.split(" ")[0].slice(0, 16), r.item, kobo, req.body?.announce === true ? 1 : 0, Date.now());
      res.json({ url: data.authorization_url });
    } catch (e) {
      console.error("Live payment:", e.message);
      res.status(502).json({ error: "Could not start the payment." });
    }
  });

  async function settle(ref) {
    const s = q("SELECT * FROM sales WHERE ref = ?").get(ref);
    if (!s) return false;
    if (s.paid) return true;
    const t = await api(`/transaction/verify/${encodeURIComponent(ref)}`);
    if (t.status !== "success" || t.currency !== "NGN" || !(Number(t.amount) >= s.kobo)) return false;
    // `made` becomes the time of payment, so the announcement follows the money and not the click.
    if (q("UPDATE sales SET paid = 1, made = ? WHERE ref = ? AND paid = 0").run(Date.now(), ref).changes)
      q("UPDATE orders SET paid = 1 WHERE id = ? AND email = ?").run(s.order_id, s.seller);
    return true;
  }
  app.locals.settleSale = settle;

  app.get("/receipt/:ref", (req, res) => res.sendFile("receipt.html", { root: "public" }));
  app.get("/api/receipt/:ref", async (req, res) => {
    const ref = String(req.params.ref);
    // A card sale is confirmed with Stripe (livecard.js), a bank sale with Paystack.
    if (allow(`v:${ref}`, 60)) await Promise.resolve(ref.startsWith("lc-") ? app.locals.settleCardSale?.(ref) : settle(ref)).catch((e) => console.error("Receipt:", e.message));
    const s = q("SELECT s.*, COALESCE(p.holder, c.business) AS holder FROM sales s LEFT JOIN payouts p ON p.email = s.seller LEFT JOIN stripe_accounts c ON c.email = s.seller WHERE s.ref = ?").get(ref);
    if (!s) return res.status(404).json({ error: "No such order." });
    res.set("Cache-Control", "no-store").json({ item: s.item, naira: s.kobo / 100, amount: s.kobo / 100, currency: s.currency || "NGN", paid: Boolean(s.paid), holder: s.holder, ref });
  });
  app.get("/api/live/sales", requireUser, (req, res) => res.json(
    q("SELECT rowid AS id, first, item, kobo, currency, announce, made FROM sales WHERE seller = ? AND paid = 1 ORDER BY made DESC LIMIT 20").all(req.email)));

  // Who to chase after the live: unpaid orders with a ready message, and questions nobody answered.
  app.get("/api/live/followup", requireUser, (req, res) => {
    const since = Date.now() - 2 * 86_400_000;
    const orders = q("SELECT customer, phone, item FROM orders WHERE email = ? AND paid = 0 AND phone != '' AND made > ? ORDER BY id DESC LIMIT 50").all(req.email, since)
      .map((o) => ({ ...o, link: `https://wa.me/${o.phone}?text=${encodeURIComponent(`Hello ${o.customer}, thank you for joining my live. Do you still want the ${o.item}?`)}` }));
    const asks = q("SELECT a.name, a.text FROM asks a JOIN rooms r ON r.id = a.room WHERE r.email = ? AND a.reply = '' AND a.made > ? ORDER BY a.id DESC LIMIT 30").all(req.email, since);
    res.json({ orders, asks });
  });

  // After the live: the numbers, what sold, and who to message. Only what Paystack confirmed counts as paid.
  app.get("/api/live/summary", requireUser, (req, res) => {
    const hours = Math.min(168, Math.max(1, Math.round(Number(req.query?.hours)) || 24)), since = Date.now() - hours * 3_600_000;
    res.json(buildSummary({
      hours,
      opened: q("SELECT COUNT(*) AS n FROM link_opens WHERE email = ? AND made > ?").get(req.email, since).n,
      asks: q("SELECT a.name, a.text, a.reply FROM asks a JOIN rooms r ON r.id = a.room WHERE r.email = ? AND a.made > ? ORDER BY a.id DESC LIMIT 200").all(req.email, since),
      orders: q("SELECT customer, phone, item, kobo, currency, paid, source FROM orders WHERE email = ? AND made > ? ORDER BY id DESC LIMIT 500").all(req.email, since),
    }));
  });

  app.get("/invite/live/:id", (req, res) => invite(res, room(req.params.id)?.email));
}

// "₦5k" is 5,000 and "1.5m" is 1,500,000.
export function amountOf(price) {
  const m = String(price).replace(/,/g, "").match(/(\d+(?:\.\d+)?)\s*([km])?/i);
  return m ? Math.round(Number(m[1]) * ({ k: 1e3, m: 1e6 }[m[2]?.toLowerCase()] ?? 1) * 100) : 0;
}
