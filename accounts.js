import { createHash, randomBytes, scryptSync, timingSafeEqual, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { rates, PACKS, USD_PER_CREDIT } from "./pricing.js";

mkdirSync("data", { recursive: true });
const db = new DatabaseSync("data/app.db");
db.exec(`
  CREATE TABLE IF NOT EXISTS users (email TEXT PRIMARY KEY, salt TEXT, hash TEXT, credits INTEGER DEFAULT 0, banned INTEGER DEFAULT 0, accepted TEXT);
  CREATE TABLE IF NOT EXISTS payments (ref TEXT PRIMARY KEY, email TEXT, credits INTEGER, amount INTEGER, paid INTEGER DEFAULT 0);
  CREATE TABLE IF NOT EXISTS sessions (email TEXT, started TEXT, credits INTEGER);
  CREATE TABLE IF NOT EXISTS grants (nonce TEXT PRIMARY KEY, email TEXT, credits INTEGER, refunded INTEGER DEFAULT 0);
  CREATE TABLE IF NOT EXISTS reports (at TEXT, reporter TEXT, text TEXT);
`);
const q = (sql) => db.prepare(sql);
db.exec("CREATE TABLE IF NOT EXISTS verified (email TEXT PRIMARY KEY)");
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
  const { DECART_API_KEY, WORKER_SECRET = "", WORKER_URL, JOY_WORKER_URL } = process.env;
  const price = rates();
  const secret = WORKER_SECRET.length >= 24;
  const lacking = (needs) => Object.keys(needs).filter((name) => !needs[name]);
  return {
    decart: lacking({ DECART_API_KEY, DECART_USD_SECOND: price.decart > 0 }),
    joy: lacking({ WORKER_SECRET: secret, JOY_WORKER_URL, JOY_POD_USD_HOUR: price.joy > 0 }),
    styles: lacking({ WORKER_SECRET: secret, WORKER_URL, SD_POD_USD_HOUR: price.styles > 0 }),
  };
}
const readyModes = () => Object.fromEntries(Object.entries(missing()).map(([mode, list]) => [mode, !list.length]));

const { PAYSTACK_SECRET_KEY, BASE_URL = "http://localhost:3000" } = process.env;
export const isTester = (email) => isFree(email);
export const paystack = async (path, body) => {
  const r = await fetch(`https://api.paystack.co${path}`, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`, "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });
  const json = await r.json();
  if (!json.status) throw new Error(json.message);
  return json.data;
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

export function routes(app) {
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
    if (!PACKS.includes(credits) || !PAYSTACK_SECRET_KEY)
      return res.status(400).json({ error: "Payments are not set up." });
    try {
      const reference = randomUUID();
      const amount = Math.round(credits * USD_PER_CREDIT * 100); // cents
      q("INSERT INTO payments (ref, email, credits, amount) VALUES (?, ?, ?, ?)").run(reference, req.email, credits, amount);
      const data = await paystack("/transaction/initialize", {
        email: req.email, amount, reference, currency: "USD", callback_url: `${BASE_URL}/api/paid`,
      });
      res.json({ url: data.authorization_url });
    } catch (e) {
      console.error(e.message);
      res.status(502).json({ error: "Could not start the payment." });
    }
  });

  // Credit only after Paystack confirms the amount, and only once per reference.
  app.get("/api/paid", async (req, res) => {
    const ref = String(req.query.reference ?? "");
    const p = q("SELECT * FROM payments WHERE ref = ?").get(ref);
    if (p && !p.paid) {
      try {
        const d = await paystack(`/transaction/verify/${encodeURIComponent(ref)}`);
        if (d.status === "success" && d.amount === p.amount && d.currency === "USD") {
          if (q("UPDATE payments SET paid = 1 WHERE ref = ? AND paid = 0").run(ref).changes) refund(p, p.credits);
        }
      } catch (e) { console.error(e.message); }
    }
    res.redirect("/studio.html#wallet");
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
