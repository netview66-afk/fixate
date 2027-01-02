import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.chdir(mkdtempSync(join(tmpdir(), "tpl-"))); // never the real database
const { templateRoutes } = await import("../templates.js");
const routes = {};
const add = (method) => (path, ...handlers) => (routes[`${method} ${path}`] = handlers.at(-1));
templateRoutes({ get: add("get"), post: add("post"), delete: add("delete") });
function call(route, { email, body, id } = {}) {
  const out = { status: 200 };
  const res = { status(s) { out.status = s; return this; }, set() { return this; }, json(d) { out.data = d; return this; } };
  routes[route]({ email, body, params: { id } }, res);
  return out;
}

test("only the owner can change or turn off a template", () => {
  const { id } = call("post /api/templates", { email: "boss@x.co", body: { kit: { name: "Shop", bg: "red" } } }).data;
  const other = call("post /api/templates", { email: "rep@x.co", body: { id, kit: { name: "Changed" } } }).data;
  assert.notEqual(other.id, id);
  const { kit } = call("get /api/templates/:id", { id }).data;
  assert.deepEqual([kit.name, kit.rep, kit.bg], ["Shop", "yes", "#fff4e0"]);
  assert.equal(call("delete /api/templates/:id", { email: "rep@x.co", id }).status, 404);
  assert.equal(call("delete /api/templates/:id", { email: "boss@x.co", id }).status, 200);
  assert.equal(call("get /api/templates/:id", { id }).status, 404);
});

test("pictures come back only after the owner approves", () => {
  const { id } = call("post /api/templates", { email: "boss@x.co", body: { kit: {} } }).data;
  const images = Array(3).fill("data:image/jpeg;base64,AAAA");
  assert.equal(call("post /api/templates/:id/submissions", { id, body: { from: "Ana", images: ["https://x.co/a.jpg"] } }).status, 400);
  const sent = call("post /api/templates/:id/submissions", { id, body: { from: "Ana", images } }).data.id;
  assert.equal(call("get /api/submissions/:id", { id: sent }).data.images, undefined);
  assert.equal(call("post /api/submissions/:id/decision", { email: "rep@x.co", id: sent, body: { approve: true } }).status, 404);
  call("post /api/submissions/:id/decision", { email: "boss@x.co", id: sent, body: { approve: true } });
  assert.equal(call("get /api/submissions/:id", { id: sent }).data.images.length, 3);
});
