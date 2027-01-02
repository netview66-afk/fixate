import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { quickAd } from "../quick.js";

test("one photo or several make a 15 second ad with sound", async () => {
  const dir = mkdtempSync(join(tmpdir(), "quick-")), ff = (...a) => execFileSync("ffmpeg", ["-v", "error", ...a], { cwd: dir });
  ff("-f", "lavfi", "-i", "testsrc=s=800x600", "-frames:v", "1", "photo0.jpg");
  for (let i = 0; i < 5; i++) ff("-f", "lavfi", "-i", "color=black@0:s=720x1280,format=rgba", "-frames:v", "1", `words${i}.png`);
  writeFileSync(join(dir, "out.mp4"), (await quickAd(dir, 1)).video);
  const info = execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration:stream=codec_type", "-of", "csv=p=0", join(dir, "out.mp4")]).toString();
  assert.match(info, /video/); assert.match(info, /audio/);
  assert.ok(Math.abs(Number(info.trim().split("\n").pop()) - 15) < 0.3, info);
});
