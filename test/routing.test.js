import { test } from "node:test";
import assert from "node:assert/strict";
globalThis.document = {};
await import("../public/adprompt.js");
const read = (t) => globalThis.adPrompt.read(t);

test("any style of ad goes to the director, and a still picture stays a still", () => {
  for (const t of ["make a 20 second unboxing ad", "a before and after ad for this cream", "make me an ad for my bakery", "create a funny skit selling this"])
    assert.equal(read(t)?.video, true, t);
  assert.equal(read("make a 60 second market scene ad").seconds, 60);
  assert.equal(read("make a poster ad for this").video, false);
  assert.equal(read('make a story ad "SALE"'), null);
  assert.equal(read("remove the chair"), null);
});
