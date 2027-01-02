import { test } from "node:test";
import assert from "node:assert/strict";
await import("../public/color.js");
const { curve, apply, parse } = globalThis.color;

test("no settings changes nothing, and each control moves the right way", () => {
  assert.deepEqual([...curve({})], [...Array(256).keys()]);
  assert.ok(curve({ shadows: 100 })[50] > 50 && curve({ highlights: -100 })[200] < 200);
  const grey = new Uint8ClampedArray([200, 50, 50, 77]);
  apply(grey, { saturation: -100 });
  assert.ok(grey[0] === grey[1] && grey[1] === grey[2] && grey[3] === 77);
  assert.deepEqual(parse("Lower the saturation on the logo"), { key: "saturation", by: -25, name: "logo" });
});
