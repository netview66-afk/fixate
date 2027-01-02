// WhatsApp Cloud API: approved answers go out automatically, everything else waits in the inbox.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { requireManager, emailOn, isVerified } from "./accounts.js"; // also creates the data folder
import { businesses, envOwner, LIMIT } from "./business.js";
import { deliver as sendEmail } from "./email.js";
import { answer, HANDOVER } from "./chat.js";

const DAY = 86_400_000;
async function deliver(to, body, { token, phone_id }) {
  const version = process.env.WHATSAPP_API_VERSION || "v26.0";
  const r = await fetch(`https://graph.facebook.com/${version}/${phone_id}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to, type: "text", text: { body } }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!r.ok) throw new Error(`WhatsApp refused the message (${r.status})`);
}

// No customer details in the email; they stay in the inbox.
const emailAlert = async (owner) => {
  if (emailOn()) await sendEmail(owner, "A customer is waiting for you", `A customer chat needs a person. Open your inbox: ${process.env.BASE_URL ?? ""}/inbox.html`);
};

export function whatsappRoutes(app, { send = deliver, ask, mail = emailAlert } = {}) {
  const db = new DatabaseSync("data/app.db");
  const biz = businesses(db);
  const q = (sql) => db.prepare(sql);
  const add = (owner, phone, who, text, wamid = null) => q("INSERT OR IGNORE INTO messages (wamid, owner, phone, who, text, at) VALUES (?, ?, ?, ?, ?, ?)").run(wamid, owner, phone, who, text, Date.now()).changes === 1;
  const chat = (owner, phone) => q("SELECT * FROM chats WHERE owner = ? AND phone = ?").get(owner, phone);
  const wait = (owner, phone, waiting) => q("UPDATE chats SET waiting = ? WHERE owner = ? AND phone = ?").run(waiting ? 1 : 0, owner, phone);
  const queues = new Map(); // one reply at a time per customer, in order

  // At most one email an hour for each waiting chat; a new message after that reminds again.
  async function alert(owner, phone) {
    if (Date.now() - chat(owner, phone).alerted < 3_600_000) return;
    q("UPDATE chats SET alerted = ? WHERE owner = ? AND phone = ?").run(Date.now(), owner, phone);
    await mail(owner).catch((e) => console.error("Alert failed:", e.message));
  }

  async function respond(owner, phone, text) {
    if (chat(owner, phone).waiting) return alert(owner, phone); // a person has this conversation
    const business = biz.byOwner(owner);
    const first = !q("SELECT 1 FROM messages WHERE owner = ? AND phone = ? AND who != 'customer'").get(owner, phone);
    const result = text ? await answer(business.knowledge, text, ask) : { reply: HANDOVER, handover: true };
    if (chat(owner, phone).waiting) return;
    // WhatsApp requires a clear route to a person, and customers should know this is automatic.
    const reply = first ? `${process.env.WHATSAPP_GREETING || "This is an automated assistant. Ask for a person at any time."}\n\n${result.reply}` : result.reply;
    if (result.handover) wait(owner, phone, true);
    try {
      await send(phone, reply, business);
      add(owner, phone, "assistant", reply);
    } catch (e) {
      console.error(e.message);
      wait(owner, phone, true);
      add(owner, phone, "failed", reply);
    }
    if (chat(owner, phone).waiting) await alert(owner, phone);
  }

  // Order codes: each ad gets one, and a customer's first message carries it back.
  db.exec("CREATE TABLE IF NOT EXISTS adcodes (code TEXT PRIMARY KEY, owner TEXT, label TEXT, at INTEGER); CREATE TABLE IF NOT EXISTS adhits (code TEXT, phone TEXT, PRIMARY KEY (code, phone))");
  try { db.exec("ALTER TABLE adcodes ADD COLUMN sold INTEGER DEFAULT 0"); } catch {} // already added
  const mine = [requireManager, (req, res, next) => (biz.byOwner(req.email)?.number ? next() : res.status(403).json({ error: "Order codes need your WhatsApp business number connected." }))];
  app.get("/api/adcodes", ...mine, (req, res) => res.json({ number: String(biz.byOwner(req.email).number).replace(/\D/g, ""),
    ads: q("SELECT c.code, c.label, c.sold, COUNT(h.phone) AS people FROM adcodes c LEFT JOIN adhits h ON h.code = c.code WHERE c.owner = ? GROUP BY c.code ORDER BY c.sold DESC, people DESC, c.at DESC LIMIT 100").all(req.email) }));
  app.post("/api/adcodes", ...mine, (req, res) => {
    const labels = (Array.isArray(req.body?.labels) ? req.body.labels : []).slice(0, 50).map((l) => String(l).slice(0, 100));
    const codes = labels.map((label) => {
      const code = `AD-${randomBytes(4).toString("hex").toUpperCase()}`;
      q("INSERT INTO adcodes (code, owner, label, at) VALUES (?, ?, ?, ?)").run(code, req.email, label, Date.now());
      return code;
    });
    res.json({ codes });
  });

  app.post("/api/adcodes/sold", ...mine, (req, res) => {
    const by = req.body?.by === -1 ? -1 : 1;
    res.json({ changed: q("UPDATE adcodes SET sold = MAX(0, sold + ?) WHERE code = ? AND owner = ?").run(by, String(req.body?.code ?? ""), req.email).changes });
  });

  // Meta calls this once to check that the address is ours.
  app.get("/api/whatsapp/webhook", (req, res) => {
    const verify = process.env.WHATSAPP_VERIFY_TOKEN;
    if (verify && req.query["hub.mode"] === "subscribe" && req.query["hub.verify_token"] === verify)
      return res.status(200).send(String(req.query["hub.challenge"]));
    res.status(403).end();
  });

  app.post("/api/whatsapp/webhook", (req, res) => {
    const secret = process.env.WHATSAPP_APP_SECRET; // one Meta app serves every number
    if (!secret || !Buffer.isBuffer(req.body)) return res.status(404).end();
    const real = Buffer.from(`sha256=${createHmac("sha256", secret).update(req.body).digest("hex")}`);
    const given = Buffer.from(req.get("x-hub-signature-256") ?? "");
    if (given.length !== real.length || !timingSafeEqual(given, real)) return res.status(401).end();
    let data;
    try { data = JSON.parse(req.body); } catch { return res.status(400).end(); }
    res.status(200).end(); // answer Meta first; the reply can take a few seconds
    // Customer messages are kept for 30 days.
    q("DELETE FROM messages WHERE at < ?").run(Date.now() - 30 * DAY);
    q("DELETE FROM chats WHERE last_in < ?").run(Date.now() - 30 * DAY);
    for (const change of (data.entry ?? []).flatMap((e) => e.changes ?? [])) {
      const owner = biz.byPhoneId(String(change.value?.metadata?.phone_number_id ?? ""))?.owner;
      if (!owner) continue;
      for (const m of change.value.messages ?? []) {
        const phone = String(m.from ?? ""), text = m.type === "text" ? String(m.text?.body ?? "").slice(0, 500) : "";
        // Meta may deliver a message twice; the id stops a second reply.
        if (!phone || !m.id || !add(owner, phone, "customer", text || `[${m.type}]`, m.id)) continue;
        q("INSERT INTO chats (owner, phone, last_in) VALUES (?, ?, ?) ON CONFLICT(owner, phone) DO UPDATE SET last_in = excluded.last_in").run(owner, phone, Date.now());
        const code = text.toUpperCase().match(/\bAD-[0-9A-F]{8}\b/)?.[0];
        if (code && q("SELECT 1 FROM adcodes WHERE code = ? AND owner = ?").get(code, owner)) q("INSERT OR IGNORE INTO adhits VALUES (?, ?)").run(code, phone);
        const key = `${owner} ${phone}`;
        const next = (queues.get(key) ?? Promise.resolve()).then(() => respond(owner, phone, text)).catch((e) => console.error(e.message));
        queues.set(key, next);
        next.then(() => queues.get(key) === next && queues.delete(key));
      }
    }
  });

  // You (the server's admin) connect each business, so nobody can claim another's number.
  app.post("/api/admin/business", (req, res) => {
    const key = Buffer.from(process.env.ADMIN_KEY ?? ""), given = Buffer.from(req.get("x-admin-key") ?? "");
    if (key.length < 24 || given.length !== key.length || !timingSafeEqual(given, key)) return res.status(404).end();
    const [email, phoneId, token, number] = ["email", "phoneId", "token", "number"].map((k) => String(req.body?.[k] ?? "").trim());
    const owner = email.toLowerCase();
    if (!owner.includes("@") || !/^\d+$/.test(phoneId) || !token) return res.status(400).json({ error: "Send email, phoneId, token and number." });
    const taken = biz.byPhoneId(phoneId);
    if (owner === envOwner() || (taken && taken.owner !== owner)) return res.status(409).json({ error: "That number or owner is already set up." });
    biz.create(owner);
    q("UPDATE businesses SET phone_id = ?, token = ?, number = ? WHERE owner = ?").run(phoneId, token, number.replace(/\D/g, ""), owner);
    res.json({ talk: `/talk.html?b=${biz.byOwner(owner).slug}` });
  });

  const owner = [requireManager, (req, res, next) => (biz.byOwner(req.email) && (!emailOn() || isVerified(req.email)) ? next() : res.status(403).json({ error: "Only a connected business can open the inbox, with a verified email." }))];

  app.get("/api/inbox", ...owner, (req, res) => {
    const chats = q("SELECT * FROM chats WHERE owner = ? ORDER BY waiting DESC, last_in DESC LIMIT 50").all(req.email).map((c) => ({
      ...c, messages: q("SELECT who, text FROM messages WHERE owner = ? AND phone = ? ORDER BY id DESC LIMIT 20").all(req.email, c.phone).reverse(),
    }));
    const { knowledge, slug } = biz.byOwner(req.email);
    res.json({ knowledge, talk: `/talk.html?b=${slug}`, alerts: emailOn(), chats });
  });
  app.post("/api/inbox/knowledge", ...owner, (req, res) => {
    const text = String(req.body?.knowledge ?? "");
    if (text.length > LIMIT) return res.status(413).json({ error: `Not saved. The answers are over ${LIMIT} characters; shorten them.` });
    q("UPDATE businesses SET knowledge = ? WHERE owner = ?").run(text, req.email);
    res.json({ ok: true });
  });
  app.post("/api/inbox/reply", ...owner, async (req, res) => {
    const phone = String(req.body?.phone ?? ""), text = String(req.body?.text ?? "").trim().slice(0, 4000);
    const found = chat(req.email, phone);
    if (!found || !text) return res.status(400).json({ error: "Write a reply first." });
    if (Date.now() - found.last_in > DAY) return res.status(409).json({ error: "More than 24 hours have passed. WhatsApp allows only an approved template now." });
    wait(req.email, phone, true); // the assistant stays quiet while a person is talking
    try { await send(phone, text, biz.byOwner(req.email)); } catch (e) { return res.status(502).json({ error: e.message }); }
    add(req.email, phone, "staff", text);
    res.json({ ok: true });
  });
  app.post("/api/inbox/done", ...owner, (req, res) => {
    wait(req.email, String(req.body?.phone ?? ""), false);
    res.json({ ok: true });
  });
}
