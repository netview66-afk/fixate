import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough, Readable } from "node:stream";

process.chdir(mkdtempSync(join(tmpdir(), "saved-"))); // never the real database
const { savedRoutes } = await import("../saved.js");
const routes = {}, reg = (m) => (p, ...h) => (routes[m] ??= {})[p] = h.at(-1);
savedRoutes({ get: reg("get"), put: reg("put"), post: reg("post"), delete: reg("delete") });
async function call(method, email, { id, base, data = "x" } = {}) {
  const req = Object.assign(Readable.from([Buffer.from(data)]), { email, params: { id }, query: { base } });
  const res = Object.assign(new PassThrough(), { code: 200 });
  res.resume();
  res.status = (s) => ((res.code = s), res);
  res.json = (d) => ((res.data = d), res);
  res.writeHead = () => {};
  await routes[method][id ? "/api/saved/:id" : "/api/saved"](req, res);
  return res;
}

test("projects stay private, stale copies are refused and storage is limited", async () => {
  const id = "a".repeat(32);
  const { version } = (await call("put", "a@x.co", { id })).data;
  assert.equal((await call("put", "a@x.co", { id, base: "old" })).code, 409);
  assert.equal((await call("put", "a@x.co", { id, base: version })).code, 200);
  assert.equal((await call("get", "b@x.co", { id })).code, 404);
  assert.equal((await call("get", "b@x.co")).data.projects.length, 0);
  process.env.SAVED_MAX_MB = "0.000002";
  assert.equal((await call("put", "a@x.co", { id: "b".repeat(32), data: "12345" })).code, 507);
});
