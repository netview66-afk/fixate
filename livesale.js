// Live selling: pin a product, one viewer page, and questions and order requests beside the camera.
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { requireUser } from "./accounts.js";
import { answer } from "./chat.js";
import { placeName, addSourceColumn } from "./livesummary.js";

const clean = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
// "₦5k" is 5,000 and "1.5m" is 1,500,000, not 5 and 1.5.
export const money = (price) => {
  const m = String(price).replace(/,/g, "").match(/(\d+(?:\.\d+)?)\s*([km])?/i);
  return m ? Math.round(Number(m[1]) * ({ k: 1e3, m: 1e6 }[m[2]?.toLowerCase()] ?? 1) * 100) : 0;
};
const number = (v) => String(v ?? "").replace(/[\s()+-]/g, "");

export function liveSaleRoutes(app) {
  const db = new DatabaseSync("data/app.db"), q = (sql) => db.prepare(sql);
  const base = process.env.BASE_URL || "http://localhost:3000";
  db.exec("CREATE TABLE IF NOT EXISTS rooms (email TEXT PRIMARY KEY, id TEXT UNIQUE, item TEXT, price TEXT, link TEXT, answers TEXT)");
  db.exec("CREATE TABLE IF NOT EXISTS asks (id INTEGER PRIMARY KEY, room TEXT, key TEXT UNIQUE, name TEXT, text TEXT, reply TEXT, made INTEGER)");
  // One short, permanent address per seller, for a bio and for the video. It always shows what is pinned now.
  db.exec("CREATE TABLE IF NOT EXISTS handles (email TEXT PRIMARY KEY, handle TEXT UNIQUE)");
  db.exec("CREATE TABLE IF NOT EXISTS link_opens (email TEXT, made INTEGER)");
  // Opens of the short link, then how far those viewers got with paying.
  addSourceColumn(db);
  app.get("/api/live/stats", requireUser, (req, res) => {
    const count = (sql, since) => q(sql).get(req.email, since).n;
    res.json(Object.fromEntries([["day", 1], ["week", 7]].map(([name, days]) => {
      const since = Date.now() - days * 86_400_000;
      return [name, {
        opened: count("SELECT COUNT(*) AS n FROM link_opens WHERE email = ? AND made > ?", since),
        started: count("SELECT COUNT(*) AS n FROM sales WHERE seller = ? AND made > ?", since),
        paid: count("SELECT COUNT(*) AS n FROM sales WHERE seller = ? AND made > ? AND paid = 1", since),
      }];
    })));
  });
  const handleOf = (email) => {
    q("INSERT OR IGNORE INTO handles VALUES (?, ?)").run(email, randomBytes(4).toString("hex").slice(0, 6));
    return q("SELECT handle FROM handles WHERE email = ?").get(email).handle;
  };
  app.get("/api/live/link", requireUser, (req, res) => { const handle = handleOf(req.email); res.json({ handle, url: `${base}/b/${handle}` }); });
  app.post("/api/live/link", requireUser, (req, res) => {
    const handle = String(req.body?.handle ?? "").trim().toLowerCase();
    if (!/^[a-z0-9]{3,20}$/.test(handle)) return res.status(400).json({ error: "Use 3 to 20 letters or numbers." });
    handleOf(req.email);
    if (!q("UPDATE OR IGNORE handles SET handle = ? WHERE email = ?").run(handle, req.email).changes) return res.status(409).json({ error: "That name is taken." });
    res.json({ handle, url: `${base}/b/${handle}` });
  });
  app.get("/b/:handle{/:from}", (req, res) => {
    const from = placeName(req.params.from) ? req.params.from : "";
    const r = q("SELECT r.id, r.email FROM handles h JOIN rooms r ON r.email = h.email WHERE h.handle = ?").get(String(req.params.handle).toLowerCase());
    if (!r || !room(r.id)) return res.status(404).send("This seller is not selling right now.");
    // Link previews are not people, and one browser counts once in 12 hours.
    const seen = String(req.headers.cookie ?? "").includes(`seen_${r.id}=1`);
    if (req.method === "GET" && !seen && !/^WhatsApp|bot|crawl|spider|facebookexternalhit/i.test(req.get("user-agent") ?? "")) {
      q("DELETE FROM link_opens WHERE made < ?").run(Date.now() - 30 * 86_400_000);
      q("INSERT INTO link_opens VALUES (?, ?)").run(r.email, Date.now());
      res.append("Set-Cookie", `seen_${r.id}=1; HttpOnly; SameSite=Lax; Path=/b; Max-Age=43200`);
    }
    res.set("Cache-Control", "no-store").redirect(`/live/${r.id}${from ? `?from=${from}` : ""}`);
  });
  const used = new Map(); // viewers are not signed in, so every public action is limited
  const allow = (what, max) => {
    const now = Date.now();
    if (used.size > 10_000) used.clear();
    let u = used.get(what);
    if (!u || now - u.since > 3_600_000) used.set(what, (u = { since: now, n: 0 }));
    return ++u.n <= max;
  };
  const room = (id) => q("SELECT r.* FROM rooms r JOIN users u ON u.email = r.email WHERE r.id = ? AND u.banned = 0").get(String(id));

  app.post("/api/live/pin", requireUser, (req, res) => {
    const item = clean(req.body?.item, 40), price = clean(req.body?.price, 20), phone = number(req.body?.phone);
    if (!item || !price || !/^[1-9]\d{7,14}$/.test(phone)) return res.status(400).json({ error: "Add a WhatsApp number with its country code, then pin again." });
    let link = q("SELECT id FROM links WHERE email = ? AND name = ? AND phone = ?").get(req.email, item, phone)?.id;
    if (!link) {
      if (q("SELECT COUNT(*) AS n FROM links WHERE email = ?").get(req.email).n >= 500) return res.status(409).json({ error: "You have reached 500 order links." });
      link = randomBytes(6).toString("base64url");
      q("INSERT INTO links (id, email, name, phone, message) VALUES (?, ?, ?, ?, ?)").run(link, req.email, item, phone, `Hello, I want to order: ${item}`);
    }
    q("INSERT INTO rooms VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(email) DO UPDATE SET item = excluded.item, price = excluded.price, link = excluded.link, answers = excluded.answers")
      .run(req.email, randomBytes(8).toString("base64url"), item, price, link, String(req.body?.answers ?? "").slice(0, 6000));
    res.json({ view: `${base}/live/${q("SELECT id FROM rooms WHERE email = ?").get(req.email).id}`, short: `${base}/b/${handleOf(req.email)}` });
  });
  app.post("/api/live/unpin", requireUser, (req, res) => { q("UPDATE rooms SET item = '' WHERE email = ?").run(req.email); res.json({}); });
  app.get("/api/live/inbox", requireUser, (req, res) => {
    const r = q("SELECT id FROM rooms WHERE email = ?").get(req.email);
    res.json({ asks: r ? q("SELECT id, name, text, reply FROM asks WHERE room = ? ORDER BY id DESC LIMIT 30").all(r.id) : [],
      orders: q("SELECT id, customer, phone, item, kobo, currency, source FROM orders WHERE email = ? AND paid = 0 ORDER BY id DESC LIMIT 10").all(req.email) });
  });
  app.post("/api/live/reply", requireUser, (req, res) => {
    // onlyIfEmpty: a one-tap answer must not overwrite a reply the seller or the approved answers already gave.
    const changes = q(`UPDATE asks SET reply = ? WHERE id = ? AND room = (SELECT id FROM rooms WHERE email = ?)${req.body?.onlyIfEmpty ? " AND reply = ''" : ""}`)
      .run(clean(req.body?.reply, 300), Number(req.body?.id), req.email).changes;
    res.json({ saved: Boolean(changes) });
  });

  app.get("/live/:id", (req, res) => (room(req.params.id) ? res.sendFile("watch.html", { root: "public" }) : res.status(404).send("This page is not active.")));
  app.get("/api/watch/:id", (req, res) => {
    const r = room(req.params.id);
    if (!r) return res.status(404).json({ error: "This page is not active." });
    res.json(r.item ? { item: r.item, price: r.price, link: `/o/${r.link}` } : {});
  });
  app.post("/api/watch/:id/ask", async (req, res) => {
    const r = room(req.params.id), name = clean(req.body?.name, 30), text = clean(req.body?.text, 200);
    if (!r || !name || !text) return res.status(400).json({ error: "Add your name and question." });
    if (!allow(`a:${r.id}:${req.ip}`, 20) || !allow(`a:${r.id}`, 200)) return res.status(429).json({ error: "Too many questions. Try again later." });
    const key = randomBytes(12).toString("base64url");
    q("DELETE FROM asks WHERE made < ?").run(Date.now() - 7 * 86_400_000);
    q("INSERT INTO asks (room, key, name, text, reply, made) VALUES (?, ?, ?, ?, '', ?)").run(r.id, key, name, text, Date.now());
    // Only the seller's approved answers are sent back automatically. Anything else waits for the seller.
    if (r.answers && process.env.ANTHROPIC_API_KEY && allow(`ai:${r.id}`, 100)) {
      try {
        const out = await answer(r.answers, text);
        if (!out.handover) q("UPDATE asks SET reply = ? WHERE key = ?").run(out.reply, key);
      } catch (e) { console.error("Live answer:", e.message); } // the question is saved and waits for the seller
    }
    res.json({ key });
  });
  app.get("/api/reply/:key", (req, res) => res.json({ reply: q("SELECT reply FROM asks WHERE key = ?").get(String(req.params.key))?.reply ?? "" }));
  app.post("/api/watch/:id/order", (req, res) => {
    const r = room(req.params.id), name = clean(req.body?.name, 60), phone = number(req.body?.phone);
    if (!r?.item || !name || !/^[1-9]\d{7,14}$/.test(phone)) return res.status(400).json({ error: "Add your name and phone number with its country code." });
    if (!allow(`o:${r.id}:${req.ip}`, 5) || !allow(`o:${r.id}`, 60) || q("SELECT COUNT(*) AS n FROM orders WHERE email = ?").get(r.email).n >= 500)
      return res.status(429).json({ error: "Orders are busy. Please use WhatsApp." });
    const currency = r.price.includes("₦") ? "NGN" : r.price.includes("£") ? "GBP" : r.price.includes("€") ? "EUR" : r.price.includes("$") ? "USD" : "NGN";
    q("INSERT INTO orders (email, customer, phone, item, kobo, currency, made, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(r.email, name, phone, r.item, money(r.price), currency, Date.now(), placeName(req.body?.from));
    res.json({});
  });
}
