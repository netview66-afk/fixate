import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.chdir(mkdtempSync(join(tmpdir(), "talk-"))); // never the real database
mkdirSync("data");
const { talkRoutes } = await import("../talk.js");
let route;
talkRoutes({ post: (_, handler) => (route = handler) });
async function call() {
  const out = { status: 200 };
  await route({ ip: "1", body: { question: "hi" }, get: () => undefined }, { status(s) { out.status = s; return this; }, json(d) { out.data = d; } });
  return out;
}

test("the talk page is off by default, limited, and offers a person", async () => {
  assert.equal((await call()).status, 404);
  Object.assign(process.env, { TALK_PAGE: "on", WHATSAPP_NUMBER: "+44 7000 000000" });
  assert.equal((await call()).data.person, "https://wa.me/447000000000");
  for (let i = 0; i < 29; i++) await call();
  assert.equal((await call()).status, 429);
});
