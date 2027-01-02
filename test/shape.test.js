import { test } from "node:test";
import assert from "node:assert/strict";
await import("../public/shape.js");
const { parse } = globalThis.shapeMask;

test("typed mask sentences", () => {
  assert.deepEqual(parse("Make the logo a circle"), { name: "logo", shape: "oval" });
  assert.deepEqual(parse("round the corners of my photo"), { name: "photo", shape: "rounded" });
  assert.deepEqual(parse("restore it"), { name: "it", shape: "restore" });
  assert.equal(parse("make the logo bigger"), null);
});
