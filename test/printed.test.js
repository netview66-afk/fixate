import { test } from "node:test";
import assert from "node:assert/strict";
import { checkPlan } from "../assist.js";
await import("../public/printed.js");
const { read, recolour, pick } = globalThis.printed;

const picture = (paint) => {
  const d = new Uint8ClampedArray(40 * 20 * 4);
  for (let y = 0; y < 20; y++) for (let x = 0; x < 40; x++) d.set([...paint(x, y), 255], (y * 40 + x) * 4);
  return d;
};
const letters = (x, y) => x > 8 && x < 30 && y > 5 && y < 14 && x % 4 < 2;

test("printed words on a plain background are recoloured, and only the letters", () => {
  const data = picture((x, y) => (letters(x, y) ? [255, 255, 255] : [20, 60, 120]));
  const found = read(data, 40, 20), out = recolour(data, found, [224, 22, 43]);
  assert.deepEqual([...out.slice((6 * 40 + 9) * 4, (6 * 40 + 9) * 4 + 4)], [224, 22, 43, 255]);
  assert.equal(out[3], 0); // background untouched
});

test("a busy background is not guessed at", () => {
  assert.equal(read(picture((x, y) => [(x * 37) % 255, (y * 53) % 255, 90]), 40, 20), null);
});

test("two matches need a tapped spot", () => {
  const a = { box: { x: 0, y: 0, w: 0.1, h: 0.1 } }, b = { box: { x: 0.8, y: 0.8, w: 0.1, h: 0.1 } };
  assert.equal(pick([a, b]), "many");
  assert.equal(pick([a, b], { x: 0.9, y: 0.9 }), b);
});

test("the planner can aim at words inside a photo or video", () => {
  const plan = { steps: [{ type: "printed", find: "pay", color: "#e0162b" }] };
  assert.equal(checkPlan(plan, false).steps[0].find, "pay");
  assert.equal(checkPlan(plan, true).steps[0].find, "pay");
});

test("moving words are found again in the next frame", () => {
  const frame = (dx, dy) => picture((x, y) => (letters(x - dx, y - dy) ? [255, 255, 255] : [20, 60, 120]));
  const first = frame(0, 0), found = read(first, 40, 20), big = new Uint8ClampedArray(60 * 40 * 4);
  for (let i = 0; i < big.length; i += 4) big.set([20, 60, 120, 255], i);
  const later = frame(0, 0);
  for (let y = 0; y < 20; y++) big.set(later.slice(y * 160, (y + 1) * 160), ((y + 13) * 60 + 7) * 4);
  const best = globalThis.printed.match(first, 40, 20, big, 60, 40, { x: 4, y: 10 });
  assert.deepEqual([best.x, best.y], [7, 13]);
  assert.equal(globalThis.printed.same(first, later, found), true);
});

test("words are followed both ways until they are gone", async () => {
  const points = await globalThis.printed.follow(2, 5, { x: 200, y: 0 }, async (t) => (t > 0.99 && t < 3 ? { x: t * 100, y: 0 } : null));
  assert.ok(Math.abs(points[0].t - 1) < 0.05 && Math.abs(points.at(-1).t - 3) < 0.05);
});
