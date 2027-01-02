import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { composeLayers, checkLayers } from "../studio.js";
await import("../public/layers-core.js");
const { command, history, keyOut, at, tidy } = globalThis.layerCore;

const layer = (id, name, more) => ({ id, name, x: 500, y: 400, w: 200, rotation: 0, opacity: 100, toX: null, toY: null, start: 0, end: 2, ...more });
const list = [layer("a", "green plant"), layer("b", "red cup")];
const run = (t, selected = "b") => command(t, list, selected, 1000, 800);

test("typed layer commands", () => {
  assert.equal(run("make the plant smaller").changes.w, 160);
  assert.equal(run("make the plant 50% bigger").changes.w, 300);
  assert.equal(run("make it a bit smaller").id, "b");
  assert.equal(run("move the plant 20.5px left").changes.x, 479.5);
  assert.equal(run("move the cup up").changes.y, 360);
  assert.equal(run("move the plant to the top left").changes.x, 180);
  assert.equal(run("put the cup at x 12.5 y 30").changes.x, 12.5);
  assert.equal(run("rotate the plant -15 degrees").changes.rotation, -15);
  assert.equal(run("delete the plant").action, "delete");
  assert.equal(run("bring the plant to the front").action, "front");
  // Anything that is not clearly about a layer goes on to the AI.
  for (const t of ["add a plant", "remove the chair", "make the sky bigger", "move the plant behind the chair"]) assert.equal(run(t), null, t);
  assert.ok(command("make the plant smaller", [layer("1", "green plant"), layer("2", "tall plant")], null, 1000, 800).error);
});

test("undo, redo, glide and number limits", () => {
  const h = history();
  h.commit([{ x: 1 }]);
  h.commit([{ x: 2 }]);
  assert.deepEqual(h.undo(), [{ x: 1 }]);
  assert.deepEqual(h.redo(), [{ x: 2 }]);
  assert.deepEqual(at(layer("a", "p", { toX: 700 }), 1), { x: 600, y: 400 });
  const t = tidy(layer("a", "p", { x: 10.26, opacity: 900, w: "abc" }), 1000, 800);
  assert.deepEqual([t.x, t.opacity, t.w, t.toX], [10.3, 100, 250, null]);
});

test("backdrop removal", () => {
  const W = 20, data = new Uint8ClampedArray(W * W * 4);
  for (let p = 0; p < W * W; p++) {
    const item = p % W >= 5 && p % W < 15 && p >= 4 * W && p < 16 * W;
    data.set(item ? [30, 160, 40, 255] : [250, 5, 248, 255], p * 4);
  }
  assert.deepEqual(keyOut(data, W, W), { x: 5, y: 4, w: 10, h: 12 });
  assert.equal(data[3], 0);
  const noisy = new Uint8ClampedArray(W * W * 4).map((_, i) => (i * 97) % 256);
  assert.equal(keyOut(noisy, W, W), null);
});

test("video export places a layer for its time span only", async () => {
  const ff = (args, input) => execFileSync("ffmpeg", ["-v", "error", ...args], { input, maxBuffer: 1e8 });
  const video = ff(["-f", "lavfi", "-i", "color=black:s=64x64:d=2:r=10", "-f", "mp4", "-movflags", "frag_keyframe+empty_moov", "pipe:1"]).toString("base64");
  const image = ff(["-f", "lavfi", "-i", "color=white:s=16x16", "-frames:v", "1", "-f", "image2pipe", "-c:v", "png", "pipe:1"]).toString("base64");
  const layers = checkLayers([{ image, x: 0, y: 0, toX: 48, toY: 0, start: 0.5, end: 1.5 }]);
  const out = Buffer.from(await composeLayers({ video, layers, width: 64, height: 64 }), "base64");
  const { writeFileSync, rmSync } = await import("node:fs");
  const file = `${(await import("node:os")).tmpdir()}/layers-test-${process.pid}.mp4`;
  writeFileSync(file, out);
  const pixel = (t, x) => ff(["-ss", String(t), "-i", file, "-frames:v", "1", "-vf", `crop=1:1:${x}:8,format=gray`, "-f", "rawvideo", "pipe:1"])[0];
  try {
    assert.ok(pixel(0.2, 8) < 40, "not there yet");
    assert.ok(pixel(1.0, 32) > 200, "half way along its path");
    assert.ok(pixel(1.8, 56) < 40, "gone");
  } finally { rmSync(file, { force: true }); }
  assert.equal(checkLayers([{ image, x: "0;drawtext", y: 0, toX: 0, toY: 0, start: 0, end: 1 }]), null);
});
