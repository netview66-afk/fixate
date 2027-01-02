import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mix } from "../sound.js";

test("music is added to a silent video and dips under a voiceover", async () => {
  const dir = mkdtempSync(join(tmpdir(), "st-"));
  const make = (name, ...args) => { execFileSync("ffmpeg", ["-v", "error", "-y", ...args, join(dir, name)]); return readFileSync(join(dir, name), "base64"); };
  const video = make("v.mp4", "-f", "lavfi", "-i", "color=blue:s=160x120:d=4");
  const music = make("m.wav", "-f", "lavfi", "-i", "sine=f=300:d=1");
  const voice = make("s.wav", "-f", "lavfi", "-i", "sine=f=3000:d=1");
  writeFileSync(join(dir, "o.mp4"), Buffer.from(await mix({ video, music, voice, voiceAt: 2, duck: true, levels: { music: 1 } }), "base64"));
  // Loudness of the music's pitch alone, before and during the voiceover.
  const loud = (from) => {
    const raw = execFileSync("ffmpeg", ["-v", "error", "-ss", String(from), "-t", "0.5", "-i", join(dir, "o.mp4"), "-af", "bandpass=f=300:w=100", "-ac", "1", "-f", "s16le", "-"]);
    let sum = 0;
    for (let i = 0; i < raw.length; i += 2) sum += Math.abs(raw.readInt16LE(i));
    return sum / (raw.length / 2);
  };
  assert.ok(loud(1) > 500, "music is heard, looped past its own length");
  assert.ok(loud(2.3) < loud(1) * 0.7, "music dips while the voice plays");
  rmSync(dir, { recursive: true, force: true });
});
