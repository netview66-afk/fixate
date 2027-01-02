import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fingerprint, keep, kept, plan, rejoin, shot, split } from "../pieces.js";

test("a long video is cut into short pieces, at scene changes where possible", () => {
  assert.deepEqual(plan(24, [8]).map((p) => [p.start, p.end]), [[0, 8], [8, 18], [18, 24]]);
  assert.deepEqual(plan(21, []).map((p) => p.end), [10, 17, 21]);
  assert.deepEqual(plan(60, [], 20, 35).map((p) => [p.start, p.end, p.edit]), [[0, 20, false], [20, 30, true], [30, 35, true], [35, 60, false]]);
});

test("a paid piece is kept and handed back for exactly the same request only", async () => {
  process.chdir(mkdtempSync(join(tmpdir(), "kept-")));
  const key = fingerprint("a@b.c", "video/mp4", "orange sky", "AAAA");
  assert.equal(await kept(key), null);
  await keep(key, { mime: "video/mp4", data: "BBBB" });
  assert.deepEqual(await kept(key), { mime: "video/mp4", data: "BBBB" });
  assert.equal(await kept(fingerprint("x@y.z", "video/mp4", "orange sky", "AAAA")), null);
});

test("cutting the same video twice gives the same pieces, so saved results are found again", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cut-"));
  execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "testsrc2=s=360x640:d=14", "-pix_fmt", "yuv420p", join(dir, "a.mp4")]);
  const video = readFileSync(join(dir, "a.mp4")).toString("base64");
  const once = await split({ video }), twice = await split({ video });
  assert.deepEqual(once.parts.map((p) => p.file), twice.parts.map((p) => p.file));
});

test("only chosen stretches are edited, and a shot runs from one scene change to the next", () => {
  assert.deepEqual(plan(60, [], 0, 60, [[5, 9], [30, 34]]).map((p) => [p.start, p.end, p.edit]), [[0, 5, false], [5, 9, true], [9, 30, false], [30, 34, true], [34, 60, false]]);
  assert.deepEqual(shot(40, [8, 14], 10).map((p) => [p.start, p.end, p.edit]), [[0, 8, false], [8, 14, true], [14, 40, false]]);
  assert.deepEqual(shot(40, [], 30).find((p) => p.edit), { start: 22.5, end: 37.5, edit: true });
});

test("a change of tone between two edited pieces is evened out, and the edit stays", async () => {
  const dir = mkdtempSync(join(tmpdir(), "join-"));
  const ff = (...a) => execFileSync("ffmpeg", ["-v", "error", "-y", ...a], { cwd: dir });
  const flat = (name, colour, d) => ff("-f", "lavfi", "-i", `color=${colour}:s=64x64:d=${d}:r=30`, "-pix_fmt", "yuv420p", name);
  flat("a.mp4", "0x404040", 4); flat("p.mp4", "0x804040", 2); flat("q.mp4", "0x904040", 2); // the "AI" tinted both red, one more than the other
  const data = (f) => readFileSync(join(dir, f)).toString("base64");
  const out = await rejoin({ video: data("a.mp4"), parts: [{ file: data("p.mp4"), start: 0, end: 2, edit: true }, { file: data("q.mp4"), start: 2, end: 4, edit: true }] });
  writeFileSync(join(dir, "out.mp4"), Buffer.from(out, "base64"));
  const red = (t) => ff("-ss", String(t), "-i", "out.mp4", "-frames:v", "1", "-vf", "scale=1:1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-")[0];
  assert.ok(Math.abs(red(1) - red(3)) <= 3, `${red(1)} ${red(3)}`);
  assert.ok(red(3) > 115);
});
