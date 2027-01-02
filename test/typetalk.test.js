import assert from "node:assert/strict";
import { test } from "node:test";
import { BIG, complete, remember } from "../public/typetalk-core.js";

test("the phrases this person already says come first, then common ones", () => {
  const pool = { suggested: ["Can you come on Friday?"], recent: ["Can we meet at noon?"], saved: ["Can you repeat that?"] };
  assert.deepEqual(complete("Can y", pool, 3), ["Can you come on Friday?", "Can you repeat that?", "Can you say that again?"]);
  assert.deepEqual(complete("can we", pool, 2), ["Can we meet at noon?", "Can we do this tomorrow?"], "capitals do not matter");
  assert.deepEqual(complete("", pool), []);
  assert.deepEqual(complete("   ", pool), []);
});

test("a finished phrase is not offered again, and the same phrase is offered once", () => {
  assert.deepEqual(complete("I love you", { saved: ["I love you"] }).filter((s) => s === "I love you"), []);
  assert.equal(complete("I lo", { recent: ["I love you"], saved: ["i love you"] }).filter((s) => /^i love you$/i.test(s)).length, 1);
});

test("with no phrase to match, the word being typed is finished from words they use", () => {
  const got = complete("Please tell Gbenga to bring the inv", { recent: ["Send the invoice", "Where is the invoice?", "an inventory list"] }, 2);
  assert.deepEqual(got, ["Please tell Gbenga to bring the invoice", "Please tell Gbenga to bring the inventory"]);
  assert.deepEqual(complete("Go Tunde and Zeb", { recent: ["zebrafish"] }, 1), ["Go Tunde and Zebrafish"], "a capital stays a capital");
  assert.deepEqual(complete("Hello ", {}), [], "after a space there is no word to finish");
  assert.deepEqual(complete("x", {}), [], "one letter is too little to finish a word");
});

test("recent phrases move to the front and the list stays short", () => {
  assert.deepEqual(remember(["a", "B", "c"], "  b "), ["b", "a", "c"]);
  assert.equal(remember(Array.from({ length: 50 }, (_, i) => `p${i}`), "new").length, 50);
  assert.deepEqual(remember(["a"], "   "), ["a"]);
  assert.ok(BIG.includes("I love you") && BIG.includes("Give me a moment") && BIG.includes("Can you repeat that?"));
});
