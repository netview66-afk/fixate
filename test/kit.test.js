import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

process.chdir(mkdtempSync(join(tmpdir(), "kit-"))); // never the real database
const { kitRoutes } = await import("../kit.js");
const routes = {};
kitRoutes({ get: (p, ...h) => (routes[`get ${p}`] = h.at(-1)), post: (p, ...h) => (routes[`post ${p}`] = h.at(-1)) });
function call(route, email, body) {
  let out;
  routes[route]({ email, body }, { set() { return this; }, status() { return this; }, json: (d) => (out = d) });
  return out;
}

test("a team reads its owner's kit and no one else's", () => {
  new DatabaseSync("data/app.db").exec("INSERT INTO verified VALUES ('rep@x.co'); INSERT INTO members VALUES ('boss@x.co', 'rep@x.co', 'representative', 1)");
  call("post /api/kit", "boss@x.co", { kit: { name: "Shop", logo: "https://x.co/a.png" } });
  const { kit, role } = call("get /api/kit", "rep@x.co");
  assert.deepEqual([kit.name, kit.logo, role], ["Shop", "", "representative"]);
  assert.equal(call("get /api/kit", "other@x.co").kit, null);
});
