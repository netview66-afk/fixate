import test from "node:test";
import assert from "node:assert";
import "../public/cast.js";

const { bounds, layout, keyGreen } = globalThis.cast;

test("cast: the box holds every solid pixel and grows across frames", () => {
  const mask = (x, y) => { const d = new Uint8ClampedArray(4 * 4 * 4); d[(y * 4 + x) * 4 + 3] = 255; return d; };
  assert.equal(bounds(new Uint8ClampedArray(64), 4, 4), null);
  assert.deepEqual(bounds(mask(1, 1), 4, 4), [1, 1, 2, 2]);
  assert.deepEqual(bounds(mask(3, 2), 4, 4, [1, 1, 2, 2]), [1, 1, 4, 3]);
});
test("cast: feet land where asked and the shape is kept", () => {
  assert.deepEqual(layout([0, 0, 50, 100], { x: 0.5, y: 0.9, height: 0.5 }, 1000, 1000), { x: 375, y: 400, w: 250, h: 500 });
});
test("cast: green goes, skin stays", () => {
  const d = new Uint8ClampedArray([20, 220, 30, 255, 190, 140, 110, 255]);
  keyGreen(d);
  assert.equal(d[3], 0);
  assert.deepEqual([...d.slice(4)], [190, 140, 110, 255]);
});
