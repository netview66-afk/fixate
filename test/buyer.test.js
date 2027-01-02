import { test } from "node:test";
import assert from "node:assert/strict";
await import("../public/buyer.js");

test("buyer messages are spotted", () => {
  for (const t of ["How much?", "how much is the red bag", "I want two", "I wan buy am", "Una dey deliver to Aba?", "Is it still available", "send account number", "wetin be the price"])
    assert.ok(globalThis.isBuyer(t), t);
});

test("ordinary chat is not", () => {
  for (const t of ["hello", "nice video", "I want to say well done", "i love your hair", "good evening everyone"])
    assert.ok(!globalThis.isBuyer(t), t);
});
