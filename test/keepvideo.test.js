import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { keepVideo } from "../keepvideo.js";

test("a video edit keeps only what changed, over the original frames", async () => {
  const dir = mkdtempSync(join(tmpdir(), "kv-"));
  const make = (name, source, vf) => {
    execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", source, "-vf", vf, "-pix_fmt", "yuv420p", join(dir, name)]);
    return readFileSync(join(dir, name), "base64");
  };
  const source = "color=0x3060a0:s=640x360:d=1:r=30";
  const before = make("a.mp4", source, "null");
  // The "AI" returns a smaller, slightly brighter copy with one real addition.
  const after = make("b.mp4", source, "scale=320:180,eq=brightness=0.03,drawbox=x=100:y=60:w=60:h=60:color=red:t=fill");
  const out = await keepVideo(before, after);
  assert.ok(out);
  writeFileSync(join(dir, "o.mp4"), Buffer.from(out, "base64"));
  const pixel = (file, x, y) => [...execFileSync("ffmpeg", ["-v", "error", "-ss", "0.5", "-i", join(dir, file), "-frames:v", "1", "-vf", `crop=2:2:${x}:${y},scale=1:1`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"])];
  const near = (p, q) => p.every((v, i) => Math.abs(v - q[i]) <= 4);
  assert.ok(pixel("o.mp4", 260, 180)[0] > 200, "the added red square is there, at full size");
  assert.ok(near(pixel("o.mp4", 600, 320), pixel("a.mp4", 600, 320)), "elsewhere the original colour is kept");
  assert.equal(await keepVideo(before, make("c.mp4", "testsrc2=s=640x360:d=1:r=30", "null")), null, "a wholly new picture is left alone");
  rmSync(dir, { recursive: true, force: true });
});

test("smudged print in a video goes back to the original", async () => {
  const dir = mkdtempSync(join(tmpdir(), "kv-"));
  const make = (name, vf) => {
    execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=0x3060a0:s=640x360:d=1:r=30", "-vf", vf, "-pix_fmt", "yuv420p", join(dir, name)]);
    return readFileSync(join(dir, name), "base64");
  };
  const out = await keepVideo(make("a.mp4", "null"), make("b.mp4", "drawbox=x=256:y=144:w=64:h=36:color=red:t=fill"), [[{ x: 0.35, y: 0.35, w: 0.3, h: 0.3 }]]);
  writeFileSync(join(dir, "o.mp4"), Buffer.from(out, "base64"));
  const [red] = execFileSync("ffmpeg", ["-v", "error", "-i", join(dir, "o.mp4"), "-frames:v", "1", "-vf", "crop=2:2:286:160,scale=1:1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]);
  assert.ok(red < 90, "the change inside the print box is undone");
  rmSync(dir, { recursive: true, force: true });
});
