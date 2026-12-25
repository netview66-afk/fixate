import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.chdir(mkdtempSync(join(tmpdir(), "chat-"))); // never the real database
const { answer, entries } = await import("../chat.js");
const knowledge = "Delivery | We deliver for $5.\nheading without an answer\nNotice | Two days | or more.";

test("only approved text is ever sent, and doubt goes to a person", async () => {
  assert.equal(entries(knowledge).length, 2);
  const says = (out) => answer(knowledge, "Do you deliver?", async () => out);
  assert.equal((await says('{"id":1}')).reply, "We deliver for $5.");
  for (const bad of ['{"id":0}', '{"id":9}', '{"id":"1"}', "Delivery is free!", "null"]) assert.equal((await says(bad)).handover, true, bad);
  assert.equal((await answer(knowledge, "hi", async () => { throw new Error("down"); })).handover, true);
});
