import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { layOver } from "../join.js";

test("a second video plays on top of the first, only for its own time", async () => {
  const dir = mkdtempSync(join(tmpdir(), "t-"));
  const ff = (...a) => execFileSync("ffmpeg", ["-v", "error", "-y", ...a], { cwd: dir });
  ff("-f", "lavfi", "-i", "color=blue:s=320x568:d=4", "-pix_fmt", "yuv420p", "a.mp4");
  ff("-f", "lavfi", "-i", "color=red:s=320x320:d=4", "-f", "lavfi", "-i", "sine=d=4", "-pix_fmt", "yuv420p", "-shortest", "b.mp4");
  const data = (f) => readFileSync(join(dir, f)).toString("base64");
  writeFileSync(join(dir, "out.mp4"), Buffer.from(await layOver({ video: data("a.mp4"), clip: data("b.mp4"), start: 1, length: 2 }), "base64"));
  const red = (t) => ff("-ss", String(t), "-i", "out.mp4", "-vf", "crop=2:2:242:124", "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-")[0] > 200;
  assert.deepEqual([red(0.5), red(2), red(3.5)], [false, true, false]);
  const length = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", join(dir, "out.mp4")]));
  assert.ok(Math.abs(length - 4) < 0.2);
});

test("a top video can move, turn, grow, fade, be trimmed and fill the screen", async () => {
  const dir = mkdtempSync(join(tmpdir(), "t-"));
  const ff = (...a) => execFileSync("ffmpeg", ["-v", "error", "-y", ...a], { cwd: dir });
  ff("-f", "lavfi", "-i", "color=blue:s=320x568:d=3", "-pix_fmt", "yuv420p", "a.mp4");
  ff("-f", "lavfi", "-i", "color=red:s=200x100:d=4", "-pix_fmt", "yuv420p", "b.mp4");
  const data = (f) => readFileSync(join(dir, f)).toString("base64");
  const pixel = async (options, t, x, y) => {
    writeFileSync(join(dir, "out.mp4"), Buffer.from(await layOver({ video: data("a.mp4"), clip: data("b.mp4"), ...options }), "base64"));
    return [...ff("-ss", String(t), "-i", "out.mp4", "-vf", `format=rgb24,crop=2:2:${x}:${y}:exact=1`, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-")].slice(0, 3);
  };
  const at = (t, more) => ({ t, x: 0.5, y: 0.5, w: 0.5, r: 0, o: 1, ...more });
  const red = (p) => p[0] > 200 && p[2] < 60, blue = (p) => p[2] > 200 && p[0] < 60;
  // Moves from the left to the right while growing.
  const move = { points: [at(0, { x: 0.2, w: 0.25 }), at(3, { x: 0.8, w: 0.5 })], length: 3, skip: 0.5 };
  assert.ok(red(await pixel(move, 0.1, 64, 284)) && blue(await pixel(move, 0.1, 256, 284)));
  assert.ok(red(await pixel(move, 2.8, 250, 284)) && blue(await pixel(move, 2.8, 40, 284)));
  // Turned a quarter, a wide picture stands tall.
  const turned = { points: [at(0, { r: 90 })] };
  assert.ok(red(await pixel(turned, 1, 160, 220)) && blue(await pixel(turned, 1, 90, 284)));
  // Half faded, then fading in.
  const half = await pixel({ points: [at(0, { o: 0.5 })] }, 1, 160, 284);
  assert.ok(half[0] > 90 && half[0] < 170 && half[2] > 90 && half[2] < 170);
  const fading = { points: [at(0, { o: 0 }), at(2)] };
  assert.ok(blue(await pixel(fading, 0, 160, 284)) && red(await pixel(fading, 2.5, 160, 284)));
  // Full screen leaves no edges.
  assert.ok(red(await pixel({ full: true }, 1, 2, 2)) && red(await pixel({ full: true }, 1, 316, 564)));
});

test("sound on its own bar starts on time, changes speed and fades", async () => {
  const dir = mkdtempSync(join(tmpdir(), "t-"));
  const ff = (...a) => execFileSync("ffmpeg", ["-v", "error", "-y", ...a], { cwd: dir });
  ff("-f", "lavfi", "-i", "color=blue:s=320x568:d=4", "-pix_fmt", "yuv420p", "a.mp4");
  ff("-f", "lavfi", "-i", "sine=d=4", "b.wav");
  const data = (f) => readFileSync(join(dir, f)).toString("base64");
  writeFileSync(join(dir, "out.mp4"), Buffer.from(await layOver({ video: data("a.mp4"), clip: data("b.wav"), audio: true, start: 1, length: 2, speed: 2, volume: 2, fadeOut: 0.5 }), "base64"));
  const loud = (t) => Math.max(...new Int16Array(new Uint8Array(ff("-ss", String(t), "-t", "0.1", "-i", "out.mp4", "-ac", "1", "-f", "s16le", "-")).buffer).map(Math.abs));
  assert.ok(loud(0.4) < 100 && loud(1.5) > 3000 && loud(2.9) < loud(1.5) / 2 && loud(3.5) < 100);
});

test("a video layer can be cropped, recoloured, held still and played backwards", async () => {
  const dir = mkdtempSync(join(tmpdir(), "t-"));
  const ff = (...a) => execFileSync("ffmpeg", ["-v", "error", "-y", ...a], { cwd: dir });
  ff("-f", "lavfi", "-i", "color=blue:s=320x568:d=3", "-pix_fmt", "yuv420p", "a.mp4");
  // Red for the first second, then green. The right half is white.
  ff("-f", "lavfi", "-i", "color=red:s=200x200:d=1", "-f", "lavfi", "-i", "color=0x00ff00:s=200x200:d=2", "-filter_complex",
    "[0][1]concat=n=2,drawbox=x=100:y=0:w=100:h=200:color=white:t=fill", "-pix_fmt", "yuv420p", "b.mp4");
  const data = (f) => readFileSync(join(dir, f)).toString("base64");
  const pixel = async (options, t) => {
    writeFileSync(join(dir, "out.mp4"), Buffer.from(await layOver({ video: data("a.mp4"), clip: data("b.mp4"), x: 0.5, y: 0.5, width: 0.5, length: 3, ...options }), "base64"));
    return [...ff("-ss", String(t), "-i", "out.mp4", "-vf", "format=rgb24,crop=2:2:130:284:exact=1", "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-")].slice(0, 3);
  };
  const red = ([r, g]) => r > 200 && g < 70, green = ([r, g]) => g > 200 && r < 70;
  assert.ok(red(await pixel({}, 0.5)) && green(await pixel({}, 2)));
  assert.ok(green(await pixel({ reverse: true }, 0.5)) && red(await pixel({ reverse: true }, 2.5)));
  assert.ok(red(await pixel({ freeze: true }, 2.5)));
  const grey = await pixel({ color: [1, 1, 0] }, 0.5);
  assert.ok(Math.abs(grey[0] - grey[1]) < 12 && grey[0] < 90);
  writeFileSync(join(dir, "c.mp4"), Buffer.from(await layOver({ video: data("a.mp4"), clip: data("b.mp4"), x: 0.5, y: 0.5, width: 0.5, length: 3, crop: [0, 0.45, 0, 0] }), "base64"));
  const right = [...ff("-ss", "0.5", "-i", "c.mp4", "-vf", "format=rgb24,crop=2:2:220:284:exact=1", "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-")];
  assert.ok(right[1] < 70); // the white half is mostly cut away, so this edge is red
});
