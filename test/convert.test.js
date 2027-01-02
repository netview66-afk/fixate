import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "conv-"));
process.chdir(dir); // never the real database
const { toMp4 } = await import("../convert.js");

test("a WebM becomes an MP4, and a playlist is refused", async () => {
  execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "testsrc=s=321x241:d=1", "-c:v", "libvpx", "in.webm"]);
  await toMp4("in.webm", "out.mp4");
  assert.ok(statSync("out.mp4").size > 1000);
  writeFileSync("list.webm", "#EXTM3U\n#EXTINF:1,\n/etc/hostname\n");
  await assert.rejects(toMp4("list.webm", "bad.mp4"));
});
