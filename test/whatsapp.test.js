import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.chdir(mkdtempSync(join(tmpdir(), "wa-"))); // never the real database
process.env.ANTHROPIC_API_KEY = "";
Object.assign(process.env, { WHATSAPP_APP_SECRET: "secret", WHATSAPP_PHONE_ID: "111", WHATSAPP_OWNER: "boss@x.co" });
const { whatsappRoutes } = await import("../whatsapp.js");
const routes = {}, sent = [], mails = [];
const reg = (method) => (path, ...handlers) => (routes[`${method} ${path}`] = handlers.at(-1));
whatsappRoutes({ get: reg("get"), post: reg("post") }, { send: async (to, text) => sent.push(text), mail: async (o) => mails.push(o), ask: async (_, c) => (c.includes("deliver?") ? '{"id":1}' : '{"id":0}') });
async function call(route, { body, headers = {} } = {}) {
  const out = { status: 200 };
  const res = { status(s) { out.status = s; return this; }, json(d) { out.data = d; }, end() {}, send() {} };
  await routes[route]({ body, email: "boss@x.co", get: (h) => headers[h] }, res);
  await new Promise((r) => setTimeout(r, 20));
  return out;
}
const hook = (id, text, signature) => {
  const body = Buffer.from(JSON.stringify({ entry: [{ changes: [{ value: { metadata: { phone_number_id: "111" }, messages: [{ id, from: "4470000", type: "text", text: { body: text } }] } }] }] }));
  return call("post /api/whatsapp/webhook", { body, headers: { "x-hub-signature-256": signature ?? `sha256=${createHmac("sha256", "secret").update(body).digest("hex")}` } });
};

test("signed messages get one approved reply, and handover stops the assistant", async () => {
  await call("post /api/inbox/knowledge", { body: { knowledge: "Delivery | We deliver." } });
  assert.equal((await hook("a", "Do you deliver?", "sha256=00")).status, 401);
  await hook("a", "Do you deliver?");
  await hook("a", "Do you deliver?"); // Meta retry
  assert.equal(sent.length, 1);
  assert.match(sent[0], /automated[\s\S]*We deliver\./);
  await hook("b", "My order is wrong");
  await hook("c", "Do you deliver?");
  assert.equal(sent.length, 2);
  const [chat] = (await call("get /api/inbox")).data.chats;
  assert.equal(chat.waiting, 1);
  await call("post /api/inbox/reply", { body: { phone: "4470000", text: "Sorry, checking now." } });
  await call("post /api/inbox/done", { body: { phone: "4470000" } });
  await hook("d", "Do you deliver?");
  assert.deepEqual(sent.slice(2), ["Sorry, checking now.", "We deliver."]);
});

test("each business sees only its own chats, owners are emailed, long lists are refused", async () => {
  assert.deepEqual(mails, ["boss@x.co"]); // one email for the earlier handover
  assert.equal((await call("post /api/inbox/knowledge", { body: { knowledge: "x".repeat(20_001) } })).status, 413);
  process.env.ADMIN_KEY = "k".repeat(24);
  const body = { email: "two@x.co", phoneId: "222", token: "t", number: "1" };
  assert.equal((await call("post /api/admin/business", { body })).status, 404);
  assert.equal((await call("post /api/admin/business", { body, headers: { "x-admin-key": "k".repeat(24) } })).status, 200);
  let data;
  await routes["get /api/inbox"]({ email: "two@x.co" }, { json: (d) => (data = d) });
  assert.deepEqual([data.chats.length, data.knowledge], [0, ""]);
});
