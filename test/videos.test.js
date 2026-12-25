import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough, Readable } from "node:stream";
import { DatabaseSync } from "node:sqlite";

process.chdir(mkdtempSync(join(tmpdir(), "vid-"))); // never the real database
mkdirSync("data");
const { videoRoutes } = await import("../videos.js");
const routes = {};
const reg = (method) => (path, ...h) => (routes[`${method} ${path}`] = h.at(-1));
videoRoutes({ get: reg("get"), post: reg("post") });
new DatabaseSync("data/app.db").exec("INSERT INTO templates VALUES ('t', 'boss@x.co', '{}')");

async function call(route, { id, email, body, data = "" } = {}) {
  const req = Object.assign(Readable.from([Buffer.from(data)]), { params: { id }, query: { from: "Ana" }, email, body, get: () => "video/webm" });
  const res = Object.assign(new PassThrough(), { code: 200, got: "" });
  res.on("data", (c) => (res.got += c));
  res.status = (s) => ((res.code = s), res);
  res.json = (d) => ((res.data = d), res);
  res.writeHead = () => {};
  await routes[route](req, res);
  return res;
}

test("a video can be downloaded only after its owner approves it", async () => {
  const { id } = (await call("post /api/templates/:id/videos", { id: "t", data: "clip" })).data;
  assert.equal((await call("get /api/videos/:id/file", { id })).code, 404);
  assert.equal((await call("get /api/videos/:id/review", { id, email: "rep@x.co" })).code, 404);
  assert.equal((await call("post /api/videos/:id/decision", { id, email: "rep@x.co", body: { approve: true } })).code, 404);
  await call("post /api/videos/:id/decision", { id, email: "boss@x.co", body: { approve: true } });
  assert.equal((await call("get /api/videos/:id/file", { id })).got, "clip");
});
