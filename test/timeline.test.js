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
