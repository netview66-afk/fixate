import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

test("a BUY comment on a connected live gets one private reply with the link", async () => {
  process.chdir(mkdtempSync(join(tmpdir(), "ig-")));
  mkdirSync("data");
  Object.assign(process.env, { INSTAGRAM_APP_ID: "1", INSTAGRAM_APP_SECRET: "s", INSTAGRAM_VERIFY_TOKEN: "v", BASE_URL: "https://x.co" });
  await import("../accounts.js");
  const { instagramRoutes, wantsToBuy } = await import("../igbuy.js");
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync("data/app.db");
  db.exec(`CREATE TABLE rooms (email TEXT, id TEXT, item TEXT, price TEXT); CREATE TABLE handles (email TEXT, handle TEXT);
    INSERT INTO users (email) VALUES ('s@x.co'); INSERT INTO rooms VALUES ('s@x.co', 'r1', 'red bag', '₦5k'); INSERT INTO handles VALUES ('s@x.co', 'ada');`);
  const routes = {}, sent = [];
  const app = { get: (p, ...f) => (routes[`GET ${p}`] = f.at(-1)), post: (p, ...f) => (routes[`POST ${p}`] = f.at(-1)) };
  instagramRoutes(app, async (url, o) => {
    if (url.endsWith("/me/messages")) sent.push(JSON.parse(o.body));
    return Response.json(url.includes("/me?") ? { user_id: "99", username: "ada" } : { access_token: "t" });
  });
  const res = () => ({ code: 200, status(c) { this.code = c; return this; }, send() {}, sendStatus(c) { this.code = c; }, redirect(u) { this.url = u; }, json() {} });

  const start = res();
  routes["GET /api/instagram/connect"]({ email: "s@x.co" }, start);
  const state = new URL(start.url).searchParams.get("state");
  await routes["GET /api/instagram/callback"]({ email: "s@x.co", query: { state, code: "c" } }, res());
  assert.notEqual(db.prepare("SELECT token FROM instagram").get().token, "t", "the token is not stored as plain text");

  const post = async (text, id, secret = "s") => {
    const body = Buffer.from(JSON.stringify({ entry: [{ id: "99", changes: [{ field: "live_comments", value: { id, text, from: { id: "5" } } }] }] })), out = res();
    await routes["POST /api/instagram/webhook"]({ body, headers: { "x-hub-signature-256": `sha256=${createHmac("sha256", secret).update(body).digest("hex")}` } }, out);
    return out.code;
  };
  assert.equal(await post("BUY", "c1", "wrong"), 401);
  await post("Buy please", "c1");
  await post("Buy please", "c1");
  await post("I will not buy", "c2");
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].recipient, { comment_id: "c1" });
  assert.match(sent[0].message.text, /red bag.*https:\/\/x\.co\/b\/ada$/);
  assert.equal(wantsToBuy("  buy!"), true);
});
