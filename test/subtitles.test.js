import { test } from "node:test";
import assert from "node:assert/strict";
await import("../public/subtitles.js");
const { lines, guardPrice } = globalThis.subtitles;
const fits = (t) => t.length <= 10;

test("guardPrice hides spoken prices so a mis-heard number is never shown as fact", () => {
  assert.equal(guardPrice("it costs $25 only today"), "it costs (price \u2014 see product card) only today");
  assert.equal(guardPrice("the shoe is 10k naira, size 9"), "the shoe is (price \u2014 see product card), size 9");
  assert.equal(guardPrice("we have 3 left in stock"), "we have 3 left in stock", "an ordinary number is left alone");
  assert.equal(guardPrice("call me on 0803 000 0000"), "call me on 0803 000 0000", "a phone number is left alone");
  assert.equal(guardPrice("it costs $25 today", false), "it costs $25 today", "off means untouched");
});

test("subtitles keep the newest two lines", () => {
  assert.deepEqual(lines("one two three four five six", fits), ["three four", "five six"]);
  assert.deepEqual(lines("hello", fits), ["hello"]);
  assert.deepEqual(lines("   ", fits), []);
});

test("a very long word is split, never run off the picture", () => {
  assert.ok(lines("a".repeat(25), fits).every((row) => row.length <= 10));
});
