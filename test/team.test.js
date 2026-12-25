import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

process.chdir(mkdtempSync(join(tmpdir(), "team-"))); // never the real database
const { teamRoutes } = await import("../team.js");
const { teamOf } = await import("../accounts.js");
const routes = {};
teamRoutes({ get: (p, ...h) => (routes[p] = h.at(-1)), post: (p, ...h) => (routes[p] = h.at(-1)) });
function call(path, email, body) {
  const out = { status: 200 };
  routes[path]({ email, body }, { status(s) { out.status = s; return this; }, json(d) { out.data = d; } });
  return out;
}

test("people join only by accepting with a verified email, and cannot promote themselves", () => {
  new DatabaseSync("data/app.db").exec("INSERT INTO verified VALUES ('boss@x.co'), ('mia@x.co')");
  call("/api/team/invite", "boss@x.co", { email: "mia@x.co", role: "marketing" });
  call("/api/team/invite", "boss@x.co", { email: "new@x.co", role: "representative" });
  assert.equal(teamOf("mia@x.co").owner, "mia@x.co");
  assert.equal(call("/api/team/accept", "new@x.co", { owner: "boss@x.co" }).status, 403);
  call("/api/team/accept", "mia@x.co", { owner: "boss@x.co" });
  assert.deepEqual(teamOf("mia@x.co"), { owner: "boss@x.co", role: "marketing" });
  assert.equal(call("/api/team/invite", "mia@x.co", { email: "z@x.co", role: "marketing" }).status, 403);
  assert.equal(call("/api/team/remove", "mia@x.co", { owner: "boss@x.co", email: "new@x.co" }).status, 403);
  call("/api/team/remove", "boss@x.co", { email: "mia@x.co" });
  assert.equal(teamOf("mia@x.co").owner, "mia@x.co");
});
