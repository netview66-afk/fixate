import { test } from "node:test";
import assert from "node:assert/strict";
await import("../public/keeporiginal.js");
const { changed } = globalThis.keepOriginal;

const W = 100, H = 80;
const picture = (paint) => {
  const d = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) d.set([...paint(x, y), 255], (y * W + x) * 4);
  return d;
};
const plain = (x, y) => [80 + (x % 3), 90 + (y % 2), 100];

test("only the real edit is marked: AI grain and tint are ignored", () => {
  const before = picture(plain);
  const after = picture((x, y) => (x >= 40 && x < 60 && y >= 30 && y < 50 ? [230, 30, 30] : plain(x, y).map((v) => v + 6 + ((x * 7 + y) % 5))));
  const { mask, share } = changed(before, after, W, H);
  assert.equal(mask[40 * W + 50], 1, "the added square is kept");
  assert.equal(mask[5 * W + 5], 0, "far from it, the original stays");
  assert.ok(share > 0.05 && share < 0.12, String(share));
});

test("a change across the whole picture is reported as such", () => {
  const { share } = changed(picture(plain), picture((x, y) => (x + y) % 40 < 20 ? [200, 200, 40] : [20, 160, 200]), W, H);
  assert.ok(share > 0.55, String(share)); // over this the editor keeps the whole AI picture
});

test("smudged print is restored, but something placed over it stays", () => {
  const { protect } = globalThis.keepOriginal;
  const box = { x: 0.4, y: 0.4, w: 0.2, h: 0.2 };
  const paint = (x0, y0, x1, y1) => { const m = new Uint8Array(W * H); for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) m[y * W + x] = 1; return m; };
  assert.equal(protect(paint(42, 34, 58, 46), W, H, [box])[40 * W + 50], 0, "a change only inside the box is undone");
  assert.equal(protect(paint(20, 20, 80, 70), W, H, [box])[40 * W + 50], 1, "a change that spills over is kept");
});
