import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough, Readable } from "node:stream";

process.chdir(mkdtempSync(join(tmpdir(), "thumb-"))); // never the real database
const { savedRoutes } = await import("../saved.js");
const routes = {}, reg = (m) => (p, ...h) => (routes[`${m} ${p}`] = h.at(-1));
savedRoutes({ get: reg("get"), put: reg("put"), post: reg("post"), delete: reg("delete") });
async function call(route, email, body) {
  const req = Object.assign(Readable.from([Buffer.from("x")]), { email, body, params: { id: "a".repeat(32) }, query: {} });
  const res = Object.assign(new PassThrough(), { code: 200 });
  res.status = (s) => ((res.code = s), res);
  res.json = (d) => ((res.data = d), res);
  await routes[route](req, res);
  return res;
}

test("only the owner sets a project's picture, and it must be a picture", async () => {
  await call("put /api/saved/:id", "a@x.co");
  const thumb = "data:image/jpeg;base64,AAAA";
  assert.equal((await call("post /api/saved/:id/thumb", "a@x.co", { thumb: "https://x.co/a.jpg" })).code, 400);
  await call("post /api/saved/:id/thumb", "b@x.co", { thumb });
  assert.equal((await call("get /api/saved", "a@x.co")).data.projects[0].thumb, null);
  await call("post /api/saved/:id/thumb", "a@x.co", { thumb });
  assert.equal((await call("get /api/saved", "a@x.co")).data.projects[0].thumb, thumb);
});
