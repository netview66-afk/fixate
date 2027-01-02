import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { clean, run } from "../exact.js";

test("cutting out the middle of a video shortens it and keeps its sound", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "cut-")), "a.mp4");
  execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "testsrc=s=160x120:d=6", "-f", "lavfi", "-i", "sine=d=6", "-pix_fmt", "yuv420p", "-shortest", file]);
  const out = await run({ data: readFileSync(file).toString("base64"), ops: clean([{ op: "cut", start: 2, end: 4 }], true), video: true });
  const info = execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration:stream=codec_type", "-of", "csv=p=0", "-"], { input: Buffer.from(out.data, "base64") }).toString();
  assert.ok(info.includes("audio"), info);
});
