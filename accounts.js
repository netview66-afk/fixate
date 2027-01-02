import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { mkdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { rates, PACKS, USD_PER_CREDIT } from "./pricing.js";

mkdirSync("data", { recursive: true });
export const db = new DatabaseSync("data/app.db");
db.exec(`
  CREATE TABLE IF NOT EXISTS users (email TEXT PRIMARY KEY, salt TEXT, hash TEXT, credits INTEGER DEFAULT 0, banned INTEGER DEFAULT 0, accepted TEXT);
  CREATE TABLE IF NOT EXISTS payments (ref TEXT PRIMARY KEY, email TEXT, credits INTEGER, amount INTEGER, paid INTEGER DEFAULT 0);
  CREATE TABLE IF NOT EXISTS sessions (email TEXT, started TEXT, credits INTEGER);
  CREATE TABLE IF NOT EXISTS grants (nonce TEXT PRIMARY KEY, email TEXT, credits INTEGER, refunded INTEGER DEFAULT 0);
  CREATE TABLE IF NOT EXISTS reports (at TEXT, reporter TEXT, text TEXT);
`);
const q = (sql) => db.prepare(sql);
db.exec("CREATE TABLE IF NOT EXISTS verified (email TEXT PRIMARY KEY)");
db.exec("CREATE TABLE IF NOT EXISTS invite_codes (email TEXT PRIMARY KEY, code TEXT UNIQUE)");
db.exec("CREATE TABLE IF NOT EXISTS referrals (invited TEXT PRIMARY KEY, referrer TEXT, rewarded INTEGER DEFAULT 0)");
db.exec("CREATE TABLE IF NOT EXISTS members (owner TEXT, email TEXT, role TEXT, accepted INTEGER, PRIMARY KEY (owner, email))");
// Whose business a signed-in person works for. Membership counts only for a verified address.
export function teamOf(email) {
  const m = isVerified(email) && q("SELECT owner, role FROM members WHERE email = ? AND accepted = 1").get(email);
  return m ? { owner: m.owner, role: m.role } : { owner: email, role: "owner" };
}
// For managing a business: marketing acts on the owner's records, representatives are refused.
export function requireManager(req, res, next) {
  return requireUser(req, res, () => {
    const { owner, role } = teamOf(req.email);
    if (role === "representative") return res.status(403).json({ error: "Your team role does not allow this." });
    req.actor = req.email;
    req.email = owner;
    return next();
  });
}
export const emailOn = () => Boolean(process.env.EMAIL_API_KEY && process.env.EMAIL_FROM);
export const isVerified = (email) => Boolean(q("SELECT 1 FROM verified WHERE email = ?").get(email));
const find = (email) => q("SELECT * FROM users WHERE email = ?").get(email);
// Logins are kept in the database (token hashes only), so a redeploy does not sign people out.
db.exec("CREATE TABLE IF NOT EXISTS logins (token TEXT PRIMARY KEY, email TEXT, expires INTEGER)");
const digest = (id) => createHash("sha256").update(String(id)).digest("hex");
const logins = {
  get: (id) => q("SELECT email FROM logins WHERE token = ? AND expires > ?").get(digest(id), Date.now())?.email,
  set: (id, email) => {
    q("DELETE FROM logins WHERE expires <= ?").run(Date.now());
    q("INSERT INTO logins VALUES (?, ?, ?)").run(digest(id), email, Date.now() + 86_400_000);
  },
  delete: (id) => q("DELETE FROM logins WHERE token = ?").run(digest(id)),
};
const attempts = new Map(); // ip -> { n, since }
const hash = (pw, salt) => scryptSync(pw, salt, 64);

// The settings each mode still lacks before it can start a session.
function missing() {
  const { DECART_API_KEY, WORKER_SECRET = "", WORKER_URL, JOY_WORKER_URL, CHARACTER_WORKER_URL, VOICE_WORKER_URL } = process.env;
  const price = rates();
  const secret = WORKER_SECRET.length >= 24;
  const lacking = (needs) => Object.keys(needs).filter((name) => !needs[name]);
  return {
    decart: lacking({ DECART_API_KEY, DECART_USD_SECOND: price.decart > 0 }),
    joy: lacking({ WORKER_SECRET: secret, JOY_WORKER_URL, JOY_POD_USD_HOUR: price.joy > 0 }),
    styles: lacking({ WORKER_SECRET: secret, WORKER_URL, SD_POD_USD_HOUR: price.styles > 0 }),
    character: lacking({ WORKER_SECRET: secret, CHARACTER_WORKER_URL, CHARACTER_POD_USD_HOUR: price.character > 0 }),
    voice: lacking({ WORKER_SECRET: secret, VOICE_WORKER_URL, VOICE_POD_USD_HOUR: price.voice > 0 }),
  };
}
const readyModes = () => Object.fromEntries(Object.entries(missing()).map(([mode, list]) => [mode, !list.length]));

const { STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, STRIPE_CONNECT_WEBHOOK_SECRET, BASE_URL = "http://localhost:3000" } = process.env;
export const isTester = (email) => isFree(email);
const stripe = async (path, form) => {
  const r = await fetch(`https://api.stripe.com/v1${path}`, {
    method: form ? "POST" : "GET",
    headers: { Authorization: `Bearer ${STRIPE_SECRET_KEY}`, ...(form && { "Content-Type": "application/x-www-form-urlencoded" }) },
    body: form && new URLSearchParams(form),
  });
  const json = await r.json();
  if (!r.ok) throw new Error(json.error?.message ?? `Stripe ${r.status}`);
  return json;
};
// One Stripe Checkout page for a single US-dollar payment. amount is in cents.
export const checkout = ({ email, amount, name, back, home }) => stripe("/checkout/sessions", {
  mode: "payment", customer_email: email,
  success_url: `${back}?reference={CHECKOUT_SESSION_ID}`, cancel_url: home,
  "line_items[0][quantity]": "1", "line_items[0][price_data][currency]": "usd",
  "line_items[0][price_data][unit_amount]": String(amount), "line_items[0][price_data][product_data][name]": name,
});
// True only when Stripe itself says this exact amount was paid in US dollars.
export const paidInFull = async (ref, amount) => {
  const s = await stripe(`/checkout/sessions/${encodeURIComponent(ref)}`);
  return s.payment_status === "paid" && s.amount_total === amount && s.currency === "usd";
};
// Stripe signs "time.body"; old signatures are refused so a captured one cannot be replayed.
export const signedByStripe = (body, header, secret, now = Date.now()) => {
  const parts = String(header ?? "").split(",").map((p) => p.split("="));
  const t = parts.find(([k]) => k === "t")?.[1];
  if (!secret || !t || !(Math.abs(now / 1000 - Number(t)) <= 300)) return false;
  const real = Buffer.from(createHmac("sha256", secret).update(`${t}.`).update(body).digest("hex"));
  return parts.some(([k, v]) => k === "v1" && v?.length === real.length && timingSafeEqual(Buffer.from(v), real));
};

export function requireUser(req, res, next) {
  const id = /(?:^|; )sid=([a-f0-9]+)/.exec(req.headers.cookie ?? "")?.[1];
  req.email = logins.get(id);
  if (!req.email) return res.status(401).json({ error: "Sign in first." });
  req.user = find(req.email);
  if (!req.user || req.user.banned) return res.status(403).json({ error: "This account is closed." });
  next();
}

// Testing only: emails listed in FREE_EMAILS are never charged.
const isFree = (email) => (process.env.FREE_EMAILS ?? "").toLowerCase().split(",").map((e) => e.trim()).includes(email) && (!emailOn() || isVerified(email));
export const charge = (user, price) => (isFree(user.email) ? 0 : price);

export function spend(user, amount) {
  const ok = q("UPDATE users SET credits = credits - ? WHERE email = ? AND credits >= ?").run(amount, user.email, amount).changes === 1;
  if (ok) q("INSERT INTO sessions VALUES (?, ?, ?)").run(user.email, new Date().toISOString(), amount);
  return ok;
}
export const refund = (user, amount) => q("UPDATE users SET credits = credits + ? WHERE email = ?").run(amount, user.email);

export const grant = (nonce, email, credits) => q("INSERT INTO grants (nonce, email, credits) VALUES (?, ?, ?)").run(nonce, email, credits);
export function refundGrant(nonce) {
  if (!q("UPDATE grants SET refunded = 1 WHERE nonce = ? AND refunded = 0").run(nonce).changes) return false;
  const g = q("SELECT * FROM grants WHERE nonce = ?").get(nonce);
  refund(g, g.credits);
  return true;
}

const referralCredits = () => Math.max(0, Number(process.env.REFERRAL_CREDITS ?? 50) || 0);
function codeOf(email) {
  q("INSERT OR IGNORE INTO invite_codes VALUES (?, ?)").run(email, randomBytes(6).toString("base64url"));
  return q("SELECT code FROM invite_codes WHERE email = ?").get(email).code;
}
// Remembers who sent a visitor, then opens the sign-up form.
export function invite(res, referrer) {
  if (referrer) res.append("Set-Cookie", `ref=${codeOf(referrer)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000`);
  res.redirect("/signin.html?new=1&next=studio.html");
}
// Paid once, and only when the invited person has really bought something.
export function rewardReferrer(email) {
  const r = q("SELECT referrer FROM referrals WHERE invited = ? AND rewarded = 0").get(email), credits = referralCredits();
  if (r && credits && q("UPDATE referrals SET rewarded = ? WHERE invited = ? AND rewarded = 0").run(credits, email).changes) refund({ email: r.referrer }, credits);
}

export function routes(app) {
  app.get("/invite/:code", (req, res) => invite(res, q("SELECT email FROM invite_codes WHERE code = ?").get(String(req.params.code))?.email));
  app.get("/api/referral", requireUser, (req, res) => {
    const n = q("SELECT COUNT(*) AS invited, COALESCE(SUM(rewarded), 0) AS earned FROM referrals WHERE referrer = ?").get(req.email);
    res.json({ url: `${process.env.BASE_URL || "http://localhost:3000"}/invite/${codeOf(req.email)}`, credits: referralCredits(), ...n });
  });
  // Owner-only password reset, until the app can send email. It also signs that account out.
  app.post("/api/admin/password", (req, res) => {
    const { ADMIN_KEY = "" } = process.env;
    const given = Buffer.from(req.get("x-admin-key") ?? ""), real = Buffer.from(ADMIN_KEY);
    if (real.length < 24 || given.length !== real.length || !timingSafeEqual(given, real)) return res.status(404).end();
    const email = String(req.body?.email ?? "").trim().toLowerCase();
    const password = String(req.body?.password ?? "");
    if (password.length < 8) return res.status(400).json({ error: "Use 8+ characters." });
    const salt = randomBytes(16).toString("hex");
    const { changes } = q("UPDATE users SET salt = ?, hash = ? WHERE email = ?").run(salt, hash(password, salt).toString("hex"), email);
    q("DELETE FROM logins WHERE email = ?").run(email);
    res.json({ changed: changes });
  });

  // Public, so the page can say what is unavailable before anyone signs in.
  app.get("/api/modes", (req, res) => res.json(readyModes()));

  const signIn = (res, email) => {
    const id = randomBytes(32).toString("hex");
    logins.set(id, email);
    const secure = BASE_URL.startsWith("https") ? "; Secure" : "";
    res.setHeader("Set-Cookie", `sid=${id}; HttpOnly; SameSite=Lax; Path=/; Max-Age=86400${secure}`);
    res.json({ email });
  };

  app.post("/api/auth", (req, res) => {
    const now = Date.now();
    // Railway puts the visitor's address in X-Real-IP; req.ip may be one of its proxies.
    const ip = (process.env.RAILWAY_ENVIRONMENT_NAME && req.get("x-real-ip")) || req.ip;
    let a = attempts.get(ip);
    if (!a || now - a.since > 600_000) attempts.set(ip, (a = { n: 0, since: now }));
    if (++a.n > 10) return res.status(429).json({ error: "Too many tries. Wait ten minutes." });

    const { email = "", password = "", accept, create } = req.body ?? {};
    const key = String(email).trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(key) || String(password).length < 8)
      return res.status(400).json({ error: "Enter an email and a password of 8+ characters." });
    if (create) {
      if (find(key)) return res.status(409).json({ error: "That account exists. Sign in." });
      if (!accept) return res.status(400).json({ error: "Accept the rules to create an account." });
      const salt = randomBytes(16).toString("hex");
      q("INSERT INTO users (email, salt, hash, accepted) VALUES (?, ?, ?, ?)").run(key, salt, hash(password, salt).toString("hex"), new Date().toISOString());
      const code = /(?:^|; )ref=([\w-]+)/.exec(req.headers.cookie ?? "")?.[1];
      const from = code && q("SELECT email FROM invite_codes WHERE code = ?").get(code)?.email;
      if (from && from !== key) q("INSERT OR IGNORE INTO referrals (invited, referrer) VALUES (?, ?)").run(key, from);
    } else {
      const u = find(key);
      if (!u || !timingSafeEqual(hash(password, u.salt), Buffer.from(u.hash, "hex")))
        return res.status(401).json({ error: "Wrong email or password." });
    }
    signIn(res, key);
  });

  app.get("/api/me", requireUser, (req, res) => res.json({
    email: req.email,
    credits: req.user.credits,
    unlimited: isFree(req.email),
    rates: rates(),
    ready: readyModes(),
    usdPerCredit: USD_PER_CREDIT,
    payments: q("SELECT credits, amount FROM payments WHERE email = ? AND paid = 1 ORDER BY rowid DESC LIMIT 20").all(req.email),
  }));

  // Anyone can see which modes work; only test accounts see which settings are missing.
  app.get("/api/modes", (req, res) => {
    const tester = isFree(logins.get(/(?:^|; )sid=([a-f0-9]+)/.exec(req.headers.cookie ?? "")?.[1]));
    res.json(Object.fromEntries(Object.entries(missing()).map(([mode, list]) => [mode, { ready: !list.length, ...(tester && { missing: list }) }])));
  });

  app.post("/api/logout", (req, res) => {
    logins.delete(/(?:^|; )sid=([a-f0-9]+)/.exec(req.headers.cookie ?? "")?.[1]);
    res.setHeader("Set-Cookie", "sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0");
    res.json({ ok: true });
  });

  app.post("/api/buy", requireUser, async (req, res) => {
    const credits = Number(req.body?.credits);
    if (!PACKS.includes(credits) || !STRIPE_SECRET_KEY)
      return res.status(400).json({ error: "Payments are not set up." });
    try {
      const amount = Math.round(credits * USD_PER_CREDIT * 100); // cents
      const session = await checkout({ email: req.email, amount, name: `${credits} Live Studio credits`,
        back: `${BASE_URL}/api/paid${req.body.tab === true ? "/tab" : ""}`, home: `${BASE_URL}/studio.html#wallet` });
      q("INSERT INTO payments (ref, email, credits, amount) VALUES (?, ?, ?, ?)").run(session.id, req.email, credits, amount);
      res.json({ url: session.url });
    } catch (e) {
      console.error(e.message);
      res.status(502).json({ error: "Could not start the payment." });
    }
  });

  // Credit only after Stripe confirms the amount, and only once per reference.
  const settle = async (ref) => {
    const p = q("SELECT * FROM payments WHERE ref = ?").get(ref);
    if (p && !p.paid) {
      try {
        if (await paidInFull(ref, p.amount)) {
          if (q("UPDATE payments SET paid = 1 WHERE ref = ? AND paid = 0").run(ref).changes) { refund(p, p.credits); rewardReferrer(p.email); }
        }
      } catch (e) { console.error(e.message); }
    }
    return Boolean(q("SELECT paid FROM payments WHERE ref = ?").get(ref)?.paid);
  };
  app.get("/api/paid", async (req, res) => {
    await settle(String(req.query.reference ?? ""));
    res.redirect("/studio.html#wallet");
  });
  // Payments started inside the editor end here, in their own tab, and point the person back.
  app.get("/api/paid/tab", async (req, res) => {
    const paid = await settle(String(req.query.reference ?? ""));
    res.send(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Payment · Live Studio</title><link rel="stylesheet" href="/app.css">
<main style="max-width:32em;margin:15vh auto;padding:16px;text-align:center">${paid
      ? "<h1>Credits added</h1><p>Close this tab and go back to your editor. Your photo and request are still there. Nothing runs until you press Continue.</p>"
      : "<h1>Payment not confirmed yet</h1><p>No credits have been added so far. If you paid, reload this page in a minute. Please do not pay twice.</p>"}</main></html>`);
  });

  // Stripe tells the server itself, so a closed tab or lost signal cannot lose a payment.
  app.post("/api/stripe/webhook", async (req, res) => {
    // Payments on sellers' own Stripe accounts (live card sales) come from a second Stripe endpoint with its own secret.
    const secrets = [STRIPE_WEBHOOK_SECRET, STRIPE_CONNECT_WEBHOOK_SECRET].filter(Boolean);
    if (!STRIPE_SECRET_KEY || !secrets.length || !Buffer.isBuffer(req.body)) return res.sendStatus(404);
    if (!secrets.some((secret) => signedByStripe(req.body, req.get("stripe-signature"), secret))) return res.sendStatus(401);
    let event;
    try { event = JSON.parse(req.body); } catch { return res.sendStatus(400); }
    if (!["checkout.session.completed", "checkout.session.async_payment_succeeded"].includes(event.type)) return res.sendStatus(200);
    const ref = String(event.data?.object?.id ?? "");
    // Some payment methods finish later; Stripe then sends the second event.
    if (event.data?.object?.payment_status !== "paid") return res.sendStatus(200);
    const known = q("SELECT 1 FROM payments WHERE ref = ?").get(ref);
    const done = known ? await settle(ref) : ((await app.locals.settlePlan?.(ref)) ?? true) && ((await app.locals.settleCardSale?.(ref)) ?? true);
    res.sendStatus(done ? 200 : 500); // an error makes Stripe send it again
  });

  app.post("/api/report", requireUser, (req, res) => {
    const text = String(req.body?.text ?? "").trim().slice(0, 1000);
    if (!text) return res.status(400).json({ error: "Describe the problem." });
    q("INSERT INTO reports VALUES (?, ?, ?)").run(new Date().toISOString(), req.email, text);
    res.json({ ok: true });
  });

  // Admin actions need the ADMIN_KEY header; they are off if no long key is set.
  const admin = (req, res, next) => {
    const key = process.env.ADMIN_KEY ?? "";
    const given = Buffer.from(req.headers["x-admin-key"] ?? "");
    if (key.length < 24 || given.length !== Buffer.byteLength(key) || !timingSafeEqual(given, Buffer.from(key)))
      return res.sendStatus(404);
    next();
  };
  app.get("/api/admin/overview", admin, (req, res) => res.json({
    users: q("SELECT email, credits, banned FROM users").all(),
    sessions: q("SELECT * FROM sessions ORDER BY started DESC LIMIT 100").all(),
    reports: q("SELECT * FROM reports ORDER BY at DESC LIMIT 100").all(),
  }));
  // For cases the app cannot verify itself, such as a failed Decart session.
  app.post("/api/admin/credit", admin, (req, res) => {
    const amount = Number(req.body?.credits);
    if (!Number.isInteger(amount) || amount <= 0) return res.sendStatus(400);
    res.json({ changed: q("UPDATE users SET credits = credits + ? WHERE email = ?").run(amount, String(req.body.email)).changes });
  });
  app.post("/api/admin/ban", admin, (req, res) =>
    res.json({ changed: q("UPDATE users SET banned = ? WHERE email = ?").run(req.body?.banned === false ? 0 : 1, String(req.body?.email)).changes }));
}
