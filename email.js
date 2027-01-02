// Email verification and password reset. Off until EMAIL_API_KEY and EMAIL_FROM are set.
import { createHash, randomBytes, scryptSync } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { requireUser, emailOn, isVerified } from "./accounts.js";

export async function deliver(to, subject, text) {
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.EMAIL_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ from: process.env.EMAIL_FROM, to, subject, text }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!r.ok) throw new Error(`Email was refused (${r.status})`);
}

export function emailRoutes(app, { send = deliver } = {}) {
  const db = new DatabaseSync("data/app.db");
  db.exec("CREATE TABLE IF NOT EXISTS email_links (token TEXT PRIMARY KEY, email TEXT, kind TEXT, expires INTEGER)");
  const q = (sql) => db.prepare(sql);
  const digest = (t) => createHash("sha256").update(String(t)).digest("hex");
  const recent = new Map(); // address or visitor -> last requests
  const allow = (key, most) => {
    const now = Date.now(), times = (recent.get(key) ?? []).filter((t) => now - t < 600_000);
    recent.set(key, [...times, now]);
    return times.length < most;
  };

  // Only a fingerprint of the link is stored, and the newest link replaces older ones.
  async function mail(email, kind, subject, minutes) {
    const token = randomBytes(32).toString("hex");
    q("DELETE FROM email_links WHERE (email = ? AND kind = ?) OR expires < ?").run(email, kind, Date.now());
    q("INSERT INTO email_links VALUES (?, ?, ?, ?)").run(digest(token), email, kind, Date.now() + minutes * 60_000);
    // The token sits after #, so it does not appear in server logs.
    const link = `${(process.env.BASE_URL || "http://localhost:3000").replace(/\/$/, "")}/account.html#${kind}=${token}`;
    await send(email, subject, `${subject}:\n${link}\n\nIf you did not ask for this, ignore it.`);
  }
  // A link works once.
  const use = (token, kind) => {
    const row = q("DELETE FROM email_links WHERE token = ? AND kind = ? AND expires > ? RETURNING email").get(digest(token), kind, Date.now());
    return row?.email;
  };
  const off = (res) => res.status(503).json({ error: "Email is not set up on this server." });
  const expired = (res) => res.status(400).json({ error: "That link has expired. Ask for a new one." });
  const confirm = (email) => q("INSERT OR IGNORE INTO verified VALUES (?)").run(email);

  app.post("/api/email/verify/send", requireUser, async (req, res) => {
    if (!emailOn()) return off(res);
    if (isVerified(req.email)) return res.json({ message: "Your email is already verified." });
    if (!allow(req.email, 3)) return res.status(429).json({ error: "Wait ten minutes, then try again." });
    try {
      await mail(req.email, "verify", "Verify your email", 60);
      res.json({ message: "Check your email for the link." });
    } catch (e) { console.error(e.message); res.status(502).json({ error: "Could not send the email." }); }
  });
  app.post("/api/email/verify", (req, res) => {
    const email = use(req.body?.token, "verify");
    if (!email) return expired(res);
    confirm(email);
    res.json({ message: "Your email is verified." });
  });
  app.post("/api/email/forgot", (req, res) => {
    if (!emailOn()) return off(res);
    const email = String(req.body?.email ?? "").trim().toLowerCase();
    if (!allow(req.ip, 5)) return res.status(429).json({ error: "Wait ten minutes, then try again." });
    // The same answer either way, so nobody can find out who has an account.
    if (q("SELECT 1 FROM users WHERE email = ?").get(email) && allow(email, 3)) mail(email, "reset", "Choose a new password", 30).catch((e) => console.error(e.message));
    res.json({ message: "If that account exists, a link is on its way." });
  });
  app.post("/api/email/reset", (req, res) => {
    const password = String(req.body?.password ?? "");
    if (password.length < 8) return res.status(400).json({ error: "Use 8+ characters." });
    const email = use(req.body?.token, "reset");
    if (!email) return expired(res);
    const salt = randomBytes(16).toString("hex");
    q("UPDATE users SET salt = ?, hash = ? WHERE email = ?").run(salt, scryptSync(password, salt, 64).toString("hex"), email);
    q("DELETE FROM logins WHERE email = ?").run(email); // signs out anyone else
    confirm(email); // they can read the address
    res.json({ message: "Password changed. Sign in with the new one." });
  });
}
