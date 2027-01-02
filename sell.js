// Order links with tap counts, and the monthly plan.
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import qrcode from "qrcode-generator";
import { requireUser, refund, checkout, paidInFull, isTester, invite, rewardReferrer } from "./accounts.js";
import { addSourceColumn } from "./livesummary.js";

const CURRENCIES = ["USD", "EUR", "GBP", "NGN", "GHS", "KES", "ZAR", "INR", "CAD", "AUD", "BRL", "AED"];
export function sellRoutes(app) {
  const db = new DatabaseSync("data/app.db");
  db.exec("CREATE TABLE IF NOT EXISTS links (id TEXT PRIMARY KEY, email TEXT, name TEXT, phone TEXT, message TEXT, taps INTEGER DEFAULT 0)");
  db.exec("CREATE TABLE IF NOT EXISTS plans (ref TEXT PRIMARY KEY, email TEXT, amount INTEGER, credits INTEGER, paid INTEGER DEFAULT 0, until INTEGER)");
  const q = (sql) => db.prepare(sql);
  const base = process.env.BASE_URL || "http://localhost:3000";
  const show = (l) => {
    const url = `${base}/o/${l.id}`, qr = qrcode(0, "M");
    qr.addData(url); qr.make();
    return { id: l.id, name: l.name, taps: l.taps, url, qr: qr.createDataURL(8, 16) };
  };

  app.post("/api/links", requireUser, (req, res) => {
    const name = String(req.body?.name ?? "").trim().slice(0, 60);
    const phone = String(req.body?.phone ?? "").replace(/[\s()+-]/g, "");
    // wa.me needs the country code, so a number starting with 0 is refused.
    if (!name || !/^[1-9]\d{7,14}$/.test(phone)) return res.status(400).json({ error: "Enter a WhatsApp number with its country code, such as 234 803 000 0000." });
    if (q("SELECT COUNT(*) AS n FROM links WHERE email = ?").get(req.email).n >= 500) return res.status(409).json({ error: "You have reached 500 order links." });
    const l = { id: randomBytes(6).toString("base64url"), name, taps: 0 };
    q("INSERT INTO links (id, email, name, phone, message) VALUES (?, ?, ?, ?, ?)").run(l.id, req.email, name, phone, `Hello, I want to order: ${name}`);
    res.json(show(l));
  });
  app.get("/api/links", requireUser, (req, res) => res.json(q("SELECT * FROM links WHERE email = ? ORDER BY rowid DESC LIMIT 100").all(req.email).map(show)));

  // One public page per account. Publishing again replaces it; no items takes it down.
  db.exec("CREATE TABLE IF NOT EXISTS shops (email TEXT PRIMARY KEY, id TEXT UNIQUE, name TEXT, items TEXT)");
  app.post("/api/shop", requireUser, (req, res) => {
    const items = req.body?.items, name = String(req.body?.name ?? "").trim().slice(0, 60);
    if (Array.isArray(items) && !items.length) {
      q("UPDATE shops SET items = '[]' WHERE email = ?").run(req.email);
      return res.json({});
    }
    const phone = String(req.body?.phone ?? "").replace(/[\s()+-]/g, "");
    const good = (i) => String(i?.name ?? "").trim() && String(i.price ?? "").trim() && /^[A-Za-z0-9+/]+=*$/.test(i.photo);
    if (!name || !/^[1-9]\d{7,14}$/.test(phone) || !Array.isArray(items) || items.length > 20 || !items.every(good))
      return res.status(400).json({ error: "Add a shop name, a WhatsApp number with country code, and up to 20 products." });
    const saved = items.map((i) => {
      const item = String(i.name).trim().slice(0, 60);
      let link = q("SELECT id FROM links WHERE email = ? AND name = ? AND phone = ?").get(req.email, item, phone)?.id;
      if (!link) {
        link = randomBytes(6).toString("base64url");
        q("INSERT INTO links (id, email, name, phone, message) VALUES (?, ?, ?, ?, ?)").run(link, req.email, item, phone, `Hello, I want to order: ${item}`);
      }
      return { name: item, price: String(i.price).trim().slice(0, 20), photo: i.photo, link };
    });
    q("INSERT INTO shops VALUES (?, ?, ?, ?) ON CONFLICT(email) DO UPDATE SET name = excluded.name, items = excluded.items")
      .run(req.email, randomBytes(6).toString("base64url"), name, JSON.stringify(saved));
    res.json({ url: `${base}/shop/${q("SELECT id FROM shops WHERE email = ?").get(req.email).id}` });
  });

  const safe = (t) => String(t).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  app.get("/shop/:id", (req, res) => {
    const shop = q("SELECT s.name, s.items FROM shops s JOIN users u ON u.email = s.email WHERE s.id = ? AND u.banned = 0").get(String(req.params.id));
    const items = JSON.parse(shop?.items ?? "[]");
    if (!items.length) return res.status(404).send("This shop page is not active.");
    res.send(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${safe(shop.name)}</title><link rel="stylesheet" href="/app.css"><main><h1>${safe(shop.name)}</h1>${items.map((i) =>
      `<section class="card"><img src="data:image/jpeg;base64,${i.photo}" alt="${safe(i.name)}" style="max-width:100%"><h2>${safe(i.name)}</h2><p><strong>${safe(i.price)}</strong></p><p><a class="button primary" href="/o/${i.link}">Order on WhatsApp</a></p></section>`).join("")}<p><a href="/invite/shop/${safe(req.params.id)}">Sell like this with Live Studio</a></p></main></html>`);
  });

  app.get("/invite/shop/:id", (req, res) => invite(res, q("SELECT email FROM shops WHERE id = ?").get(String(req.params.id))?.email));

  // The owner's order list. Every query is limited to the signed-in account.
  db.exec("CREATE TABLE IF NOT EXISTS orders (id INTEGER PRIMARY KEY, email TEXT, customer TEXT, phone TEXT, item TEXT, kobo INTEGER, paid INTEGER DEFAULT 0, made INTEGER)");
  // Orders saved before there was a choice were entered in naira.
  if (!q("PRAGMA table_info(orders)").all().some((c) => c.name === "currency")) db.exec("ALTER TABLE orders ADD COLUMN currency TEXT DEFAULT 'NGN'");
  addSourceColumn(db);
  const orders = (email) => q("SELECT id, customer, phone, item, kobo, currency, paid, made, source FROM orders WHERE email = ? ORDER BY paid, id DESC LIMIT 500").all(email);
  app.get("/api/orders", requireUser, (req, res) => res.json(orders(req.email)));
  app.post("/api/orders", requireUser, (req, res) => {
    const text = (key, max) => String(req.body?.[key] ?? "").trim().slice(0, max);
    const customer = text("customer", 60), item = text("item", 80), phone = text("phone", 30).replace(/[\s()+-]/g, "");
    const amount = Number(text("amount", 20).replace(/^[^\d-]{0,4}|[,\s]/g, ""));
    if (!customer || !item || !(amount > 0 && amount < 1e10) || (phone && !/^[1-9]\d{7,14}$/.test(phone)))
      return res.status(400).json({ error: "Enter a name, item and amount. A phone number needs its country code, such as 234." });
    if (q("SELECT COUNT(*) AS n FROM orders WHERE email = ?").get(req.email).n >= 500) return res.status(409).json({ error: "The list is full. Delete old orders first." });
    q("INSERT INTO orders (email, customer, phone, item, kobo, currency, made) VALUES (?, ?, ?, ?, ?, ?, ?)").run(req.email, customer, phone, item, Math.round(amount * 100), CURRENCIES.includes(req.body?.currency) ? req.body.currency : "USD", Date.now());
    res.json(orders(req.email));
  });
  app.post("/api/orders/:id", requireUser, (req, res) => {
    if (req.body?.remove === true) q("DELETE FROM orders WHERE id = ? AND email = ?").run(Number(req.params.id), req.email);
    else q("UPDATE orders SET paid = ? WHERE id = ? AND email = ?").run(req.body?.paid ? 1 : 0, Number(req.params.id), req.email);
    res.json(orders(req.email));
  });

  app.get("/o/:id", (req, res) => {
    const l = q("SELECT * FROM links WHERE id = ?").get(String(req.params.id));
    if (!l) return res.status(404).send("This order link is not active.");
    // Link previews are not people, so they are not counted.
    if (req.method === "GET" && !/^WhatsApp|bot|crawl|spider|facebookexternalhit/i.test(req.get("user-agent") ?? ""))
      q("UPDATE links SET taps = taps + 1 WHERE id = ?").run(l.id);
    res.set("Cache-Control", "no-store").redirect(`https://wa.me/${l.phone}?text=${encodeURIComponent(l.message)}`);
  });

  // The plan is one payment for 30 days. It does not renew by itself. It is off until a price is set.
  const price = Number(process.env.PLAN_PRICE_USD) || 0, credits = Number(process.env.PLAN_CREDITS) || 0;
  const currency = "USD";
  const offered = price > 0 && credits > 0 && Boolean(process.env.STRIPE_SECRET_KEY);
  const until = (email) => q("SELECT MAX(until) AS t FROM plans WHERE email = ? AND paid = 1").get(email).t ?? 0;

  app.get("/api/plan", requireUser, (req, res) => res.json({ offered, price, credits, currency,
    until: until(req.email), active: !offered || isTester(req.email) || until(req.email) > Date.now() }));

  app.post("/api/plan", requireUser, async (req, res) => {
    if (!offered) return res.status(400).json({ error: "The plan is not on sale yet." });
    try {
      const amount = Math.round(price * 100);
      const session = await checkout({ email: req.email, amount, name: "Live Studio 30 day plan", back: `${base}/api/plan/paid`, home: `${base}/sell.html` });
      q("INSERT INTO plans (ref, email, amount, credits) VALUES (?, ?, ?, ?)").run(session.id, req.email, amount, credits);
      res.json({ url: session.url });
    } catch (e) { console.error(e.message); res.status(502).json({ error: "Could not start the payment." }); }
  });

  // True when nothing is left to do for this reference.
  const settlePlan = async (ref) => {
    const p = q("SELECT * FROM plans WHERE ref = ?").get(ref);
    if (p && !p.paid) {
      try {
        const paid = await paidInFull(p.ref, p.amount);
        const end = Math.max(Date.now(), until(p.email)) + 30 * 86_400_000;
        if (paid && q("UPDATE plans SET paid = 1, until = ? WHERE ref = ? AND paid = 0").run(end, p.ref).changes) { refund(p, p.credits); rewardReferrer(p.email); }
      } catch (e) { console.error(e.message); }
    }
    return !p || Boolean(q("SELECT paid FROM plans WHERE ref = ?").get(ref)?.paid);
  };
  app.locals.settlePlan = settlePlan;
  app.get("/api/plan/paid", async (req, res) => {
    await settlePlan(String(req.query.reference ?? ""));
    res.redirect("/sell.html");
  });
}
