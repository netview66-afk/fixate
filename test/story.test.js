import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkStory, joinStory } from "../story.js";

test("a storyboard cannot invent numbers, and saved pieces join into a video paced scene by scene", async () => {
  const scene = { line: "Now only 500", scene: "a table" };
  assert.equal(checkStory({ scenes: [scene, scene, scene] }, 3, "cake for 5000").scenes[0].line, "");
  assert.ok(checkStory({ scenes: [scene, scene, scene] }, 3, "cake for 500"));

  const dir = mkdtempSync(join(tmpdir(), "story-")), ff = (...a) => execFileSync("ffmpeg", ["-v", "error", ...a], { cwd: dir });
  ff("-f", "lavfi", "-i", "color=white:s=72x128", "-frames:v", "1", "w.png");
  for (let i = 0; i < 3; i++) {
    ff("-f", "lavfi", "-i", "testsrc=s=360x640:d=3", "-pix_fmt", "yuv420p", `clip${i}.mp4`);
    ff("-f", "lavfi", "-i", `sine=d=${2 + i * 2}`, `voice${i}.wav`); // one line runs long
  }
  const png = readFileSync(join(dir, "w.png")).toString("base64");
  writeFileSync(join(dir, "out.mp4"), await joinStory(dir, ["voice", "voice", "voice"], false, [png, png, png]));
  const length = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", join(dir, "out.mp4")]));
  assert.ok(Math.abs(length - 12) < 0.3, `length ${length}`); // quick hook, longer close, no line cut off

  // Silent scenes get music unless it is turned off.
  for (const [music, audible] of [["upbeat", true], ["calm", true], ["premium", true], ["none", false]]) {
    writeFileSync(join(dir, "out.mp4"), await joinStory(dir, ["none", "none", "none"], false, [png, png, png], music));
    const log = spawnSync("ffmpeg", ["-i", join(dir, "out.mp4"), "-af", "volumedetect", "-f", "null", "-"]).stderr.toString();
    assert.equal(Number(/mean_volume: (-?[\d.]+)/.exec(log)[1]) > -40, audible);
  }

  // A presenter's own sound is kept when there is one.
  for (let i = 0; i < 3; i++) ff("-y", "-f", "lavfi", "-i", "testsrc=s=360x640:d=5", "-f", "lavfi", "-i", "sine=d=5", "-pix_fmt", "yuv420p", "-shortest", `clip${i}.mp4`);
  assert.ok((await joinStory(dir, ["clip", "none", "clip"], false, [png, png, png])).length > 1000);
});
