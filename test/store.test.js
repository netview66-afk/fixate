import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { put, output, has, gone } from "../store.js";
import { parseBox } from "../locate.js";
import { checkPlan } from "../assist.js";
await import("../public/track.js");

test("results can only be used again by the person who made them", async () => {
  const dir = mkdtempSync(join(tmpdir(), "store-"));
  const { mkdirSync } = await import("node:fs");
  mkdirSync("data/uploads", { recursive: true });
  writeFileSync(join(dir, "a"), "hello");
  const made = await output(join(dir, "a"), "a@b.co");
  const ref = { file: made.url.split("/").pop() };
  assert.ok(has(ref, "a@b.co"));
  assert.ok(!has(ref, "other@b.co") && gone(ref, "other@b.co"));
  await assert.rejects(put(join(dir, "b"), ref, "other@b.co"));
  await put(join(dir, "b"), ref, "a@b.co");
  assert.equal(readFileSync(join(dir, "b"), "utf8"), "hello");
  await assert.rejects(put(join(dir, "c"), Buffer.from("#EXTM3U\n/etc/passwd").toString("base64")), "playlists are refused");
  rmSync(join("data/uploads", ref.file), { force: true });
  rmSync(dir, { recursive: true, force: true });
});

test("a found object must be a sensible box", () => {
  assert.deepEqual(parseBox({ found: true, box: [100, 200, 300, 600] }), { x: 0.2, y: 0.1, w: 0.39999999999999997, h: 0.19999999999999998 });
  for (const bad of [{ found: false }, { box: [1, 2, 3] }, { box: [0, 0, 2000, 10] }, { box: [500, 500, 400, 400] }, { box: ["1", 2, 30, 40] }, null]) assert.equal(parseBox(bad), null);
});

test("placement steps are checked", () => {
  const out = checkPlan({ steps: [{ type: "place", name: "logo", target: "cup", where: "sideways", follow: true }] }, true);
  assert.deepEqual(out.steps, [{ type: "place", name: "logo", target: "cup", where: "on", follow: true }]);
  assert.equal(checkPlan({ steps: [{ type: "place", name: "logo", target: "cup", follow: true }] }, false).steps[0].follow, false);
  assert.equal(checkPlan({ steps: [{ type: "place", name: "logo" }] }, true).steps.length, 0);
});

test("following keeps a layer’s own pop-in, and picks a detailed spot on a plain object", () => {
  const { best, merge } = globalThis.tracker;
  const g = new Float32Array(200 * 150).fill(90); // a plain object with a label near its left edge
  for (let y = 60; y < 90; y++) for (let x = 55; x < 70; x++) g[y * 200 + x] = (x * 37 + y * 91) & 255;
  const spot = best(g, 200, 150, { x: 50, y: 40, w: 80, h: 70 });
  assert.ok(spot.spread > 6 && spot.x < 90);
  const layer = { keys: [{ t: 0, w: 1 }, { t: 0.5, w: 2 }] };
  const keys = merge(layer, { w: 9 }, [{ t: 0, x: 0, y: 0 }, { t: 1, x: 10, y: 0 }],
    (l, t) => ({ w: t < 0.5 ? 1 : 2 }), (list, t, pose) => [...list, { t, ...pose }].sort((a, b) => a.t - b.t));
  assert.deepEqual(keys.map((k) => [k.t, k.x, k.w]), [[0, 0, 1], [0.5, 5, 2], [1, 10, 2]]);
});
