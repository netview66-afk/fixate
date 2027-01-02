import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

process.chdir(mkdtempSync(join(tmpdir(), "mail-"))); // never the real database
Object.assign(process.env, { EMAIL_API_KEY: "k", EMAIL_FROM: "a@x.co" });
const { emailRoutes } = await import("../email.js");
const { isVerified } = await import("../accounts.js");
const routes = {}, inbox = [];
emailRoutes({ post: (path, ...h) => (routes[path] = h.at(-1)) }, { send: async (to, subject, text) => inbox.push(text) });
function call(path, body) {
  const out = { status: 200 };
  routes[path]({ body, ip: "1" }, { status(s) { out.status = s; return this; }, json(d) { out.data = d; } });
  return out;
}

test("a reset link works once, verifies the address and signs others out", () => {
  const db = new DatabaseSync("data/app.db");
  db.exec("INSERT INTO users (email, salt, hash) VALUES ('boss@x.co', 's', 'h'); INSERT INTO logins VALUES ('t', 'boss@x.co', 9e15)");
  assert.equal(call("/api/email/forgot", { email: "nobody@x.co" }).data.message, call("/api/email/forgot", { email: "boss@x.co" }).data.message);
  assert.equal(inbox.length, 1);
  const token = inbox[0].match(/#reset=([a-f0-9]+)/)[1];
  assert.equal(call("/api/email/verify", { token }).status, 400);
  assert.equal(call("/api/email/reset", { token, password: "new-password" }).status, 200);
  assert.equal(call("/api/email/reset", { token, password: "new-password" }).status, 400);
  assert.equal(isVerified("boss@x.co"), true);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM logins").get().n, 0);
});
