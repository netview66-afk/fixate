// Buying credits with crypto through NOWPayments. Off unless CRYPTO_ENABLED=true and both keys are set.
// In Nigeria, read .env.example before turning it on.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { requireUser, refund, rewardReferrer } from "./accounts.js";
import { PACKS, USD_PER_CREDIT } from "./pricing.js";

const sorted = (v) => Array.isArray(v) ? v.map(sorted) : v && typeof v === "object"
  ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v;

// NOWPayments signs the body with its keys sorted.
export function signedByNow(body, signature, secret) {
  const want = Buffer.from(createHmac("sha512", secret).update(JSON.stringify(sorted(body))).digest("hex"));
  const got = Buffer.from(String(signature ?? ""));
  return want.length === got.length && timingSafeEqual(want, got);
}

export function cryptoRoutes(app, send = fetch) {
  const { CRYPTO_ENABLED, NOWPAYMENTS_API_KEY: key, NOWPAYMENTS_IPN_SECRET: secret, BASE_URL = "http://localhost:3000" } = process.env;
  const on = CRYPTO_ENABLED === "true" && Boolean(key && secret);
  const db = new DatabaseSync("data/app.db");
  db.exec("CREATE TABLE IF NOT EXISTS crypto_payments (ref TEXT PRIMARY KEY, email TEXT, credits INTEGER, amount INTEGER, paid INTEGER DEFAULT 0, made INTEGER)");
  const q = (sql) => db.prepare(sql);

  app.get("/api/crypto", (req, res) => res.json({ on, packs: on ? PACKS : [], usdPerCredit: USD_PER_CREDIT }));

  app.post("/api/crypto/buy", requireUser, async (req, res) => {
    const credits = Number(req.body?.credits);
    if (!on || !PACKS.includes(credits)) return res.status(400).json({ error: "Crypto payments are not available." });
    const ref = randomBytes(12).toString("hex"), amount = Math.round(credits * USD_PER_CREDIT * 100);
    try {
      const r = await send("https://api.nowpayments.io/v1/invoice", {
        method: "POST",
        headers: { "x-api-key": key, "Content-Type": "application/json" },
        body: JSON.stringify({ price_amount: amount / 100, price_currency: "usd", order_id: ref, order_description: `${credits} Live Studio credits`,
          ipn_callback_url: `${BASE_URL}/api/crypto/ipn`, success_url: `${BASE_URL}/crypto.html#sent`, cancel_url: `${BASE_URL}/crypto.html` }),
        signal: AbortSignal.timeout(20_000),
      });
      const data = await r.json();
      if (!r.ok || !String(data.invoice_url).startsWith("https://")) throw new Error(data.message ?? `status ${r.status}`);
      q("INSERT INTO crypto_payments (ref, email, credits, amount, made) VALUES (?, ?, ?, ?, ?)").run(ref, req.email, credits, amount, Date.now());
      res.json({ url: data.invoice_url });
    } catch (e) {
      console.error("Crypto payment:", e.message);
      res.status(502).json({ error: "Could not start the payment." });
    }
  });

  // The only thing that adds credits: a signed notice that the full amount arrived. Once per order.
  // Stays on even if the button is switched off, so payments already started are not lost.
  app.post("/api/crypto/ipn", (req, res) => {
    if (!secret) return res.sendStatus(404);
    let body = req.body;
    try { if (Buffer.isBuffer(body)) body = JSON.parse(body); } catch { return res.sendStatus(400); }
    if (!signedByNow(body, req.get("x-nowpayments-sig"), secret)) return res.sendStatus(401);
    const p = q("SELECT * FROM crypto_payments WHERE ref = ?").get(String(body.order_id ?? ""));
    const full = body.payment_status === "finished" && String(body.price_currency).toLowerCase() === "usd" && Math.round(Number(body.price_amount) * 100) === p?.amount;
    if (p && full && q("UPDATE crypto_payments SET paid = 1 WHERE ref = ? AND paid = 0").run(p.ref).changes) { refund(p, p.credits); rewardReferrer(p.email); }
    else if (body.payment_status === "partially_paid") console.error(`Crypto payment ${p?.ref} is short. Settle it by hand.`);
    res.sendStatus(200);
  });
}
