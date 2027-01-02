import { test } from "node:test";
import assert from "node:assert/strict";
await import("../public/timeline.js");
const { retime } = globalThis.timelineMath;

test("bars and keyframes stay inside the video and in order", () => {
  const l = { start: 1, end: 5, keys: [{ t: 1 }, { t: 2 }] };
  assert.deepEqual(retime(l, "bar", -9, 10), { start: 0, end: 4, keys: [{ t: 0 }, { t: 1 }] });
  assert.equal(retime(l, "bar", 99, 10).end, 10);
  assert.equal(retime(l, "start", 99, 10).start, 4.9);
  assert.equal(retime(l, "end", -99, 10).end, 1.1);
  assert.equal(retime(l, 0, 5, 10).keys[0].t, 1.95);
  assert.equal(l.keys[0].t, 1); // the original is left alone for undo
});

test("trimming a video layer stays inside its own footage", () => {
  const clip = { video: true, start: 2, end: 5, skip: 1, clip: 6 };
  assert.deepEqual(globalThis.timelineMath.retime(clip, "start", 1, 20), { start: 3, skip: 2 });
  assert.deepEqual(globalThis.timelineMath.retime(clip, "start", -5, 20), { start: 1, skip: 0 });
  assert.deepEqual(globalThis.timelineMath.retime(clip, "end", 9, 20), { end: 7 });
});

test("speed changes how much footage a trim uses, and edges snap", () => {
  const { retime, snap } = globalThis.timelineMath;
  const clip = { audio: true, start: 2, end: 5, skip: 0, clip: 12, speed: 2 };
  assert.deepEqual(retime(clip, "start", 1, 20), { start: 3, skip: 2 });
  assert.deepEqual(retime(clip, "end", 9, 20), { end: 8 });
  assert.equal(snap([2, 5], 0.9, [6], 0.2), 1);
  assert.equal(snap([2, 5], 0.5, [6], 0.2), 0.5);
});
