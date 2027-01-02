import { test } from "node:test";
import assert from "node:assert/strict";
import "../public/seen.js";

test("words are found wherever they move, and stretches are joined", () => {
  const { score, ranges } = globalThis.seen, tpl = Uint8Array.from({ length: 40 }, (_, i) => (i % 3) * 90);
  const frame = (put) => {
    const f = Uint8Array.from({ length: 900 }, (_, i) => 100 + ((i * 7) % 5));
    if (put !== undefined) for (let y = 0; y < 4; y++) for (let x = 0; x < 10; x++) f[(y + put) * 30 + x + put] = tpl[y * 10 + x];
    return f;
  };
  assert.ok(score(tpl, 10, 4, frame(3), 30, 30, 0.99) > 0.98 && score(tpl, 10, 4, frame(17), 30, 30, 0.99) > 0.98);
  assert.ok(score(tpl, 10, 4, frame(), 30, 30) < 0.6);
  assert.deepEqual(ranges([2, 2.5, 3, 20], 0.5, 21), [[0.5, 4.5], [18.5, 21]]);
});
