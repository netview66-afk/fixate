import { test } from "node:test";
import assert from "node:assert/strict";
await import("../public/words.js");

test("words and letters keep their places", () => {
  assert.deepEqual(globalThis.textSplit.split("Big  sale", "word"), [{ piece: "Big", before: "" }, { piece: "sale", before: "Big  " }]);
  assert.equal(globalThis.textSplit.split("Big sale", "letter").length, 7);
});
