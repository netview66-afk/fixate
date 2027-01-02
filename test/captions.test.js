import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanLines } from "../captions.js";

test("bad caption lines are dropped and times kept in range", () => {
  const out = cleanLines([{ start: -1, end: 2, text: " Hello\nthere " }, { start: 5, end: 4, text: "x" }, { start: 1, end: 99, text: "Bye" }, null]);
  assert.deepEqual(out, [{ start: 0, end: 2, text: "Hello there" }, { start: 1, end: 99, text: "Bye" }]);
});
