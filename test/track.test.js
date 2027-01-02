import { test } from "node:test";
import assert from "node:assert/strict";
await import("../public/track.js");
const { patch, find, thin } = globalThis.tracker;

// A textured square on a flat background, at (x, y).
const frame = (x, y) => {
  const g = new Float32Array(200 * 150).fill(90);
  for (let j = -14; j <= 14; j++) for (let i = -14; i <= 14; i++) g[(y + j) * 200 + x + i] = ((i * 37 + j * 91 + i * j * 13) & 255);
  return g;
};

test("finds a moved object, and reports a poor match when it has gone", () => {
  const t = patch(frame(60, 60), 200, 60, 60);
  const m = find(frame(75, 68), 200, 150, t, 60, 60);
  assert.deepEqual([m.x, m.y], [75, 68]);
  assert.ok(m.score < 2);
  assert.ok(find(new Float32Array(200 * 150).fill(90), 200, 150, t, 60, 60).score > 20);
});

test("straight movement needs only two keyframes", () => {
  const line = [0, 1, 2, 3].map((t) => ({ t, x: t * 10, y: 0 }));
  assert.equal(thin(line, 1).length, 2);
  assert.equal(thin([...line, { t: 4, x: 0, y: 0 }], 1).length, 3);
});
