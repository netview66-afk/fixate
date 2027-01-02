// "Comment BUY": someone writes it on a seller's Instagram Live and gets the product link as a private reply.
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { requireUser } from "./accounts.js";

const API = "https://graph.instagram.com";
const SCOPES = "instagram_business_basic,instagram_business_manage_comments,instagram_business_manage_messages";
// Only a comment that starts with the word, so "I will not buy" sends nothing.
export const wantsToBuy = (text) => /^\W*buy\b/i.test(String(text ?? ""));

export function instagramRoutes(app, send = fetch) {
  const { INSTAGRAM_APP_ID: id, INSTAGRAM_APP_SECRET: secret, INSTAGRAM_VERIFY_TOKEN: verify, BASE_URL: base = "http://localhost:3000" } = process.env;
  const on = Boolean(id && secret && verify), redirect = `${base}/api/instagram/callback`;
  const db = new DatabaseSync("data/app.db"), q = (sql) => db.prepare(sql);
  db.exec("CREATE TABLE IF NOT EXISTS instagram (email TEXT PRIMARY KEY, ig TEXT UNIQUE, username TEXT, token TEXT, made INTEGER)");
  db.exec("CREATE TABLE IF NOT EXISTS ig_replies (comment TEXT PRIMARY KEY, email TEXT, sent INTEGER DEFAULT 0, made INTEGER)");

  // Tokens can message people, so they are not kept as plain text.
  const key = () => createHash("sha256").update(`ig:${secret}`).digest();
  const lock = (text) => {
    const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", key(), iv);
    return Buffer.concat([iv, c.update(text), c.final(), c.getAuthTag()]).toString("base64");
  };
  const unlock = (stored) => {
    const b = Buffer.from(stored, "base64"), d = createDecipheriv("aes-256-gcm", key(), b.subarray(0, 12));
    d.setAuthTag(b.subarray(-16));
    return Buffer.concat([d.update(b.subarray(12, -16)), d.final()]).toString();
  };
  const call = async (url, options) => {
    const r = await send(url, { ...options, signal: AbortSignal.timeout(20_000) });
    const out = await r.json();
    if (!r.ok || out.error) throw new Error(out.error?.message ?? out.error_message ?? `status ${r.status}`);
    return out;
  };

  const states = new Map(); // one-time values that tie Instagram's answer to the person who asked
  app.get("/api/instagram", requireUser, (req, res) => {
    const a = q("SELECT username FROM instagram WHERE email = ?").get(req.email);
    const replies = q("SELECT COUNT(*) AS n FROM ig_replies WHERE email = ? AND sent = 1 AND made > ?").get(req.email, Date.now() - 86_400_000).n;
    res.json({ on, username: a?.username ?? "", replies });
  });
  app.get("/api/instagram/connect", requireUser, (req, res) => {
    if (!on) return res.status(404).send("Instagram is not set up on this site yet.");
    const state = randomBytes(18).toString("base64url");
    for (const [s, v] of states) if (v.until < Date.now()) states.delete(s);
    states.set(state, { email: req.email, until: Date.now() + 600_000 });
    res.redirect(`https://www.instagram.com/oauth/authorize?${new URLSearchParams({ client_id: id, redirect_uri: redirect, response_type: "code", scope: SCOPES, state })}`);
  });
  app.get("/api/instagram/callback", requireUser, async (req, res) => {
    const wanted = states.get(String(req.query.state ?? ""));
    states.delete(String(req.query.state ?? ""));
    if (!on || !wanted || wanted.email !== req.email || wanted.until < Date.now() || !req.query.code)
      return res.status(400).send("The connection was not completed. Go back and try again.");
    try {
      const short = await call("https://api.instagram.com/oauth/access_token", { method: "POST",
        body: new URLSearchParams({ client_id: id, client_secret: secret, grant_type: "authorization_code", redirect_uri: redirect, code: String(req.query.code) }) });
      const first = short.access_token ?? short.data?.[0]?.access_token;
      const { access_token: token } = await call(`${API}/access_token?${new URLSearchParams({ grant_type: "ig_exchange_token", client_secret: secret, access_token: first })}`);
      const me = await call(`${API}/me?${new URLSearchParams({ fields: "user_id,username", access_token: token })}`);
      await call(`${API}/me/subscribed_apps?${new URLSearchParams({ subscribed_fields: "live_comments", access_token: token })}`, { method: "POST" });
      q("DELETE FROM instagram WHERE ig = ?").run(String(me.user_id)); // one Instagram account, one seller
      q("INSERT OR REPLACE INTO instagram VALUES (?, ?, ?, ?, ?)").run(req.email, String(me.user_id), me.username, lock(token), Date.now());
      res.redirect("/studio.html");
    } catch (e) {
      console.error("Instagram connect:", e.message);
      res.status(502).send("Instagram did not accept the connection. Check that the account is Business or Creator.");
    }
  });
  app.post("/api/instagram/disconnect", requireUser, (req, res) => {
    q("DELETE FROM instagram WHERE email = ?").run(req.email);
    res.json({});
  });

  // A long-lived token lasts 60 days; it is renewed after 30.
  async function tokenOf(a) {
    const token = unlock(a.token);
    if (Date.now() - a.made < 30 * 86_400_000) return token;
    try {
      const out = await call(`${API}/refresh_access_token?${new URLSearchParams({ grant_type: "ig_refresh_token", access_token: token })}`);
      q("UPDATE instagram SET token = ?, made = ? WHERE email = ?").run(lock(out.access_token), Date.now(), a.email);
      return out.access_token;
    } catch (e) { console.error("Instagram refresh:", e.message); return token; }
  }

  async function reply(ig, comment) {
    const commentId = String(comment?.id ?? comment?.comment_id ?? "");
    const a = q("SELECT i.* FROM instagram i JOIN users u ON u.email = i.email WHERE i.ig = ? AND u.banned = 0").get(ig);
    if (!a || !commentId || String(comment.from?.id) === ig || !wantsToBuy(comment.text)) return;
    const r = q("SELECT id, item, price FROM rooms WHERE email = ? AND item != ''").get(a.email);
    if (!r || q("SELECT COUNT(*) AS n FROM ig_replies WHERE email = ? AND made > ?").get(a.email, Date.now() - 3_600_000).n >= 500) return;
    q("DELETE FROM ig_replies WHERE made < ?").run(Date.now() - 7 * 86_400_000);
    // Instagram repeats notifications, and allows one private reply for each comment.
    if (!q("INSERT OR IGNORE INTO ig_replies (comment, email, made) VALUES (?, ?, ?)").run(commentId, a.email, Date.now()).changes) return;
    const handle = q("SELECT handle FROM handles WHERE email = ?").get(a.email)?.handle;
    const link = handle ? `${base}/b/${handle}` : `${base}/live/${r.id}`;
    await call(`${API}/me/messages`, { method: "POST", headers: { Authorization: `Bearer ${await tokenOf(a)}`, "Content-Type": "application/json" },
      body: JSON.stringify({ recipient: { comment_id: commentId }, message: { text: `${r.item}, ${r.price}. Order or pay here: ${link}` } }) });
    q("UPDATE ig_replies SET sent = 1 WHERE comment = ?").run(commentId);
  }

  app.get("/api/instagram/webhook", (req, res) => {
    if (on && req.query["hub.mode"] === "subscribe" && req.query["hub.verify_token"] === verify) return res.type("text").send(String(req.query["hub.challenge"] ?? ""));
    res.sendStatus(403);
  });
  app.post("/api/instagram/webhook", async (req, res) => {
    if (!on || !Buffer.isBuffer(req.body)) return res.sendStatus(404);
    const want = Buffer.from(`sha256=${createHmac("sha256", secret).update(req.body).digest("hex")}`);
    const got = Buffer.from(String(req.headers["x-hub-signature-256"] ?? ""));
    if (got.length !== want.length || !timingSafeEqual(got, want)) return res.sendStatus(401);
    let event;
    try { event = JSON.parse(req.body); } catch { return res.sendStatus(400); }
    res.sendStatus(200); // answer at once; replies follow
    for (const entry of event.entry ?? [])
      for (const change of entry.changes ?? [entry])
        if (change.field === "live_comments")
          await reply(String(entry.id), change.value).catch((e) => console.error("Instagram reply:", e.message));
  });
}
