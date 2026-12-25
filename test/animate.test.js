import { test } from "node:test";
import assert from "node:assert/strict";
await import("../public/animate.js");
const { sample, animate } = globalThis.animation;

test("fade in, then slide to a corner", () => {
  const l = { x: 500, y: 400, w: 200, rotation: 0, opacity: 100 };
  l.keys = animate("fade the logo in, then slide it to the top right over 2s", l, 0, 1000, 800);
  assert.equal(sample(l, 0).opacity, 0);
  assert.equal(sample(l, 1).opacity, 100);
  assert.equal(sample(l, 2).x, 675);
  assert.deepEqual([sample(l, 3).x, sample(l, 3).y], [850, 120]);
  assert.equal(animate("add a hat", l, 0, 1000, 800), null);
});

test("pop in and bounce end where they should, within drawable limits", () => {
  const l = { x: 10, y: 50, w: 100, rotation: 0, opacity: 100 };
  for (const words of ["pop it in", "slide it to the right with a bounce over 2s"]) {
    const keys = globalThis.animation.animate(words, l, 0, 200, 100);
    assert.ok(keys, words);
    for (let t = 0; t <= 2; t += 0.05) {
      const p = globalThis.animation.sample({ ...l, keys }, t);
      assert.ok(p.opacity >= 0 && p.opacity <= 100 && p.w >= 1);
    }
    assert.equal(globalThis.animation.sample({ ...l, keys }, 9).w, 100);
  }
});
