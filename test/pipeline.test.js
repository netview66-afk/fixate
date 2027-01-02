import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { boxMask, make as build, probe, run, validate } from "../pipeline.js";

const dir = mkdtempSync(join(tmpdir(), "pt-"));
const make = (name, ...args) => { const p = join(dir, name); execFileSync("ffmpeg", ["-v", "error", "-y", ...args, p]); return p; };
const video = make("v.mp4", "-f", "lavfi", "-i", "testsrc=s=640x360:d=3", "-f", "lavfi", "-i", "sine=d=3", "-shortest");
const photo = make("p.png", "-f", "lavfi", "-i", "testsrc=s=641x481", "-frames:v", "1");
const audio = make("a.wav", "-f", "lavfi", "-i", "sine=f=300:d=2");

test("video, photo and audio come out as planned, twice the same", async () => {
  const cases = [
    [video, [{ op: "trim", start: 0.5, end: 2.5 }, { op: "crop", aspect: "9:16" }, { op: "text", text: "Sale: 50% off" }, { op: "overlay", file: photo }, { op: "music", file: audio }, { op: "normalize" }, { op: "fade", in: 0.3, out: 0.3 }]],
    [photo, [{ op: "rotate", degrees: 90 }, { op: "resize", width: 300 }, { op: "color", contrast: 1.2 }, { op: "sharpen", amount: 1 }]],
    [audio, [{ op: "speed", factor: 2 }, { op: "volume", level: 0.5 }]],
  ];
  for (const [input, ops] of cases) {
    const a = await run({ ops }, input, join(dir, "1")), b = await run({ ops }, input, join(dir, "2"));
    assert.equal(a.manifest.output, b.manifest.output);
  }
});

test("bad recipes are refused", () => {
  assert.throws(() => validate({ ops: [{ op: "resize", width: 99999 }] }, "video"), /width/);
  assert.throws(() => validate({ ops: [{ op: "mute" }] }, "photo"), /photo/);
  assert.throws(() => validate({ ops: [{ op: "flip", direction: "horizontal", extra: 1 }] }, "photo"), /unknown setting/);
});

test("replace, depth text, focus, green screen, erase, zoom and motion", async () => {
  const mask = make("m.png", "-f", "lavfi", "-i", "color=black:s=640x360,drawbox=x=200:y=80:w=240:h=280:color=white:t=fill", "-frames:v", "1");
  const still = make("s.png", "-f", "lavfi", "-i", "testsrc=s=640x360", "-frames:v", "1");
  const ops = [{ op: "replace", file: photo, mask }, { op: "behind", text: "NEW", mask }, { op: "focus", mask }, { op: "greenscreen", file: photo, color: "green" },
    { op: "erase", x: 0, y: 0, width: 0.2, height: 0.1 }, { op: "overlay", file: photo, x: 0, toX: 1 }];
  for (const [input, list] of [[video, [...ops, { op: "zoom", to: 1.2 }]], [still, ops.map((o) => (o.op === "overlay" ? { op: o.op, file: o.file } : o))]]) {
    const a = await run({ ops: list }, input, join(dir, "3")), b = await run({ ops: list }, input, join(dir, "4"));
    assert.equal(a.manifest.output, b.manifest.output);
  }
});

test("a box follows a moving object", async () => {
  const moving = make("f.mp4", "-f", "lavfi", "-i", "color=gray:s=320x180:d=2:r=30", "-f", "lavfi", "-i", "testsrc=s=48x48:d=2:r=30", "-filter_complex", "overlay=x=40+60*t:y=60");
  const mask = { box: [40 / 320, 60 / 180, 48 / 320, 48 / 180], follow: true };
  const out = await boxMask(mask, { source: moving, info: { kind: "video", duration: 2 }, seek: [], w: 320, h: 180, dir, name: "t" });
  execFileSync("ffmpeg", ["-v", "error", "-y", "-i", out, "-f", "rawvideo", "-pix_fmt", "gray", join(dir, "m.raw")]);
  const last = readFileSync(join(dir, "m.raw")).subarray(-320 * 180), left = last.subarray(84 * 320, 85 * 320).indexOf(255);
  assert.ok(Math.abs(left - (40 + 60 * (59 / 30))) <= 3, `box ended at ${left}`);
  await run({ ops: [{ op: "focus", mask }] }, moving, join(dir, "5"));
});

test("a matte video works as a mask, with a trim", async () => {
  const matte = make("matte.webm", "-f", "lavfi", "-i", "color=black:s=640x360:d=3,drawbox=x=200:y=80:w=240:h=280:color=white:t=fill", "-c:v", "libvpx");
  await run({ ops: [{ op: "trim", start: 1, end: 2 }, { op: "behind", text: "HI", mask: matte }] }, video, join(dir, "6"));
});

test("keyframes, 3D, particles, tracked sticker and found object", async () => {
  const keys = [{ t: 0, x: 0.2 }, { t: 1, x: 0.8, yaw: 60, turn: 20, ease: "smooth" }, { t: 2, opacity: 0.3 }];
  const ops = [{ op: "layer", file: photo, keys }, { op: "layer", particles: "confetti", seed: 7 }, { op: "layer", file: photo, keys: [{ x: 0.5 }], follow: { box: [0.2, 0.2, 0.5, 0.5] } }];
  const a = await run({ ops }, video, join(dir, "7")), b = await run({ ops }, video, join(dir, "8"));
  assert.equal(a.manifest.output, b.manifest.output);
  // The AI is faked here: this checks the steps around it, not what Gemini returns.
  const white = readFileSync(make("w.png", "-f", "lavfi", "-i", "color=black:s=640x360,drawbox=x=100:y=80:w=200:h=200:color=white:t=fill", "-frames:v", "1"));
  process.env.GEMINI_API_KEY = "test";
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ inlineData: { data: white.toString("base64") } }] } }] }) });
  await run({ ops: [{ op: "focus", mask: { find: "the box", follow: true } }] }, video, join(dir, "9"), dir);
});

test("photos to video in two sizes, with styled and timed text", async () => {
  const ops = [{ op: "text", text: "Now ₦5,000", color: "#ffee00", box: "#cc0000", from: 1, to: 3 }, { op: "music", file: audio }];
  const { done, failed } = await build({ slides: { seconds: 2 }, sizes: ["1:1", "9:16"], ops }, [photo, photo], join(dir, "10"), dir);
  assert.deepEqual(failed, []);
  const got = await probe(done[1]);
  assert.deepEqual([got.width, got.height, got.audio, Math.round(got.duration * 10)], [1080, 1920, true, 35]);
  for (const mode of ["pad", "crop", "blur"]) await run({ ops: [{ op: "fit", aspect: "4:5", mode }] }, photo, join(dir, "11"));
});
