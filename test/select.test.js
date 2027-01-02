import { test } from "node:test";
import assert from "node:assert/strict";
await import("../public/select.js");
const { parse, adjust, applyMask } = globalThis.selection;

test("selection sentences", () => {
  assert.deepEqual(parse("Brighten only the face."), { effect: "brighter", target: "face", invert: false });
  assert.deepEqual(parse("blur the background"), { effect: "blurry", target: "background", invert: true });
  assert.equal(parse("make the sky warmer").target, "sky");
  assert.equal(parse("make the plant smaller"), null);
});

test("only the selected pixels show", () => {
  const d = new Uint8ClampedArray([100, 100, 100, 255, 100, 100, 100, 255]);
  adjust(d, "darker");
  assert.equal(applyMask(d, [255, 255, 255, 255, 0, 0, 0, 255], false), 0.5);
  assert.deepEqual([d[0], d[3], d[7]], [70, 255, 0]);
});
