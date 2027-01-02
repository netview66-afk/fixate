// Buying credits in naira through Paystack. On when PAYSTACK_SECRET_KEY and NGN_PER_USD are set.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { requireUser, refund, rewardReferrer } from "./accounts.js";
import { PACKS, USD_PER_CREDIT } from "./pricing.js";

const same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const hmac = (secret, data) => createHmac("sha512", secret).update(data).digest("hex");

// Paystack's newer header uses a separate signing secret; the older one uses the secret key.
export function signedByPaystack(raw, headers, { key, signing }, now = Date.now()) {
  const header = String(headers["paystack-signature"] ?? "");
  if (signing && header) {
    const parts = header.split(","), t = parts.find((p) => p.startsWith("t="))?.slice(2) ?? "";
    if (!/^\d+$/.test(t) || Math.abs(now / 1000 - Number(t)) > 300) return false;
    const want = hmac(signing, Buffer.concat([Buffer.from(`${t}.`), raw]));
    return parts.some((p) => p.startsWith("v1=") && same(p.slice(p.indexOf(":") + 1), want));
  }
  return same(String(headers["x-paystack-signature"] ?? ""), hmac(key, raw));
}

export function paystackRoutes(app, send = fetch) {
  const { PAYSTACK_SECRET_KEY: key, PAYSTACK_WEBHOOK_SECRET: signing, NGN_PER_USD, BASE_URL = "http://localhost:3000" } = process.env;
  const rate = Number(NGN_PER_USD), on = Boolean(key) && rate > 0;
  const naira = (credits) => Math.ceil(credits * USD_PER_CREDIT * rate);
  const db = new DatabaseSync("data/app.db");
  db.exec("CREATE TABLE IF NOT EXISTS naira_payments (ref TEXT PRIMARY KEY, email TEXT, credits INTEGER, amount INTEGER, paid INTEGER DEFAULT 0, made INTEGER)");
  const q = (sql) => db.prepare(sql);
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

  // Credits are added only after Paystack itself confirms the full amount, and only once.
  async function settle(ref) {
    const p = q("SELECT * FROM naira_payments WHERE ref = ?").get(ref);
    if (!p) return false;
    if (p.paid) return true;
    const t = await api(`/transaction/verify/${encodeURIComponent(ref)}`);
    if (t.status !== "success" || t.currency !== "NGN" || !(Number(t.amount) >= p.amount)) return false;
    if (q("UPDATE naira_payments SET paid = 1 WHERE ref = ? AND paid = 0").run(ref).changes) { refund(p, p.credits); rewardReferrer(p.email); }
    return true;
  }

  app.get("/api/naira", (req, res) => res.json({ on, packs: on ? PACKS.map((credits) => ({ credits, naira: naira(credits) })) : [] }));

  app.post("/api/naira/buy", requireUser, async (req, res) => {
    const credits = Number(req.body?.credits);
    if (!on || !PACKS.includes(credits)) return res.status(400).json({ error: "Naira payments are not available." });
    const ref = `ls-${randomBytes(12).toString("hex")}`, amount = naira(credits) * 100; // kobo
    try {
      const data = await api("/transaction/initialize", { email: req.email, amount, currency: "NGN", reference: ref, callback_url: `${BASE_URL}/api/naira/done` });
      q("INSERT INTO naira_payments (ref, email, credits, amount, made) VALUES (?, ?, ?, ?, ?)").run(ref, req.email, credits, amount, Date.now());
      res.json({ url: data.authorization_url });
    } catch (e) {
      console.error("Paystack:", e.message);
      res.status(502).json({ error: "Could not start the payment." });
    }
  });

  app.get("/api/naira/done", async (req, res) => {
    const paid = await settle(String(req.query.reference ?? "")).catch(() => false);
    res.redirect(`/naira.html#${paid ? "paid" : "waiting"}`);
  });

  app.post("/api/paystack/webhook", async (req, res) => {
    if (!key || !Buffer.isBuffer(req.body)) return res.sendStatus(404);
    if (!signedByPaystack(req.body, req.headers, { key, signing })) return res.sendStatus(401);
    let event;
    try { event = JSON.parse(req.body); } catch { return res.sendStatus(400); }
    if (event.event !== "charge.success") return res.sendStatus(200);
    try {
      const ref = String(event.data?.reference ?? "");
      await (ref.startsWith("lp-") ? app.locals.settleSale(ref) : settle(ref));
      res.sendStatus(200);
    } catch (e) {
      console.error("Paystack:", e.message);
      res.sendStatus(500); // Paystack sends it again
    }
  });
}
