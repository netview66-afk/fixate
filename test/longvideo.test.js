import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "long-"));
process.chdir(dir); // never the real database
const { exportLong } = await import("../longvideo.js");
const ff = (...a) => execFileSync("ffmpeg", ["-loglevel", "error", "-y", ...a]);
const length = () => Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", "out.mp4"]));

test("a 12 minute video is cut, and a playlist is refused", async () => {
  ff("-f", "lavfi", "-i", "testsrc=s=160x120:r=10:d=720", "-f", "lavfi", "-i", "sine=d=720", "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", "-f", "mp4", "video");
  ff("-f", "lavfi", "-i", "color=red:s=40x20", "-frames:v", "1", "logo.png");
  ff("-f", "lavfi", "-i", "sine=f=300:d=3", "-f", "wav", "music");
  const png = `data:image/png;base64,${(await import("node:fs")).readFileSync("logo.png").toString("base64")}`;
  await exportLong(dir, { keep: [[700, 710], [5, 15]], overlays: [{ png, x: 0, y: 0 }] });
  assert.ok(Math.abs(length() - 20) < 0.5, String(length()));
  writeFileSync("video", "#EXTM3U\n/etc/hostname\n");
  await assert.rejects(exportLong(dir, {}));
});
