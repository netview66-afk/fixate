import { test } from "node:test";
import assert from "node:assert/strict";
await import("../public/finish-core.js");
const { place, cmyk, pdf } = globalThis.finishCore;

test("cropping follows the focal point without leaving gaps", () => {
  assert.deepEqual(place(200, 100, 100, 100, "fill", 0, 0.5), { x: 0, y: 0, w: 200, h: 100 });
  assert.equal(place(200, 100, 100, 100, "fill", 1, 0.5).x, -100);
  assert.equal(place(200, 100, 100, 100, "fit").y, 25);
});
test("print colours and file", () => {
  assert.deepEqual([...cmyk(new Uint8Array([255, 0, 0, 255, 0, 0, 0, 255]))], [0, 255, 255, 0, 0, 0, 0, 255]);
  assert.match(Buffer.from(pdf(new Uint8Array([1]), 1, 1, 100, 150)).toString("latin1"), /TrimBox[\s\S]*DeviceCMYK[\s\S]*%%EOF$/);
});
