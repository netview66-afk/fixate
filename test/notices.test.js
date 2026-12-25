import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.chdir(mkdtempSync(join(tmpdir(), "note-"))); // never the real database
mkdirSync("data");
const routes = {};
const app = { get: (p, ...h) => (routes[p] = h.at(-1)), post() {}, delete() {} };
for (const m of ["templates", "videos", "whatsapp", "notices"]) Object.values(await import(`../${m}.js`)).filter((f) => /Routes$/.test(f.name)).forEach((f) => f(app));

test("only the business owner is told about customer chats", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  new DatabaseSync("data/app.db").exec("INSERT INTO chats (owner, phone, waiting) VALUES ('boss@x.co', '1', 1)");
  process.env.WHATSAPP_OWNER = "boss@x.co";
  const ask = (email) => { let out; routes["/api/notices"]({ email }, { json: (d) => (out = d) }); return out; };
  assert.deepEqual(ask("boss@x.co"), { ads: 0, videos: 0, chats: 1 });
  assert.equal(ask("other@x.co").chats, 0);
});
