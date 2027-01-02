import { test } from "node:test";
import assert from "node:assert/strict";
import { downsampler } from "../public/output.js";

const tone = (hz, rate, n, from = 0) => Float32Array.from({ length: n }, (_, i) => Math.sin((2 * Math.PI * hz * (from + i)) / rate));
const peak = (a) => a.slice(100).reduce((m, v) => Math.max(m, Math.abs(v)), 0) / 0x7fff;

test("a high sound that would fold into the voice is much weaker than with plain sample-skipping", () => {
  const input = tone(15000, 48000, 9600); // 15 kHz folds down to 1 kHz at 16 kHz
  const skipped = Int16Array.from({ length: 3200 }, (_, i) => Math.round(input[i * 3] * 0x7fff));
  assert.ok(peak(skipped) > 0.9);
  assert.ok(peak(downsampler(48000)(input)) < 0.12);
});

test("ordinary voice frequencies pass almost unchanged", () => {
  assert.ok(peak(downsampler(48000)(tone(1000, 48000, 9600))) > 0.97);
});

test("sound in pieces comes out the same as sound all at once, even at 44.1 kHz", () => {
  const input = tone(700, 44100, 44100);
  const whole = downsampler(44100)(input);
  const piece = downsampler(44100);
  const parts = [];
  for (let i = 0, step = 1; i < input.length; i += step, step = (step * 37) % 4000 + 500) parts.push(piece(input.slice(i, i + step)));
  const joined = Int16Array.from(parts.flatMap((p) => [...p]));
  assert.ok(Math.abs(joined.length - whole.length) <= 1);
  assert.deepEqual(joined.slice(0, whole.length - 1), whole.slice(0, whole.length - 1));
});

test("the amount of sound out matches the rates, with nothing lost at the joins", () => {
  const d = downsampler(44100);
  let total = 0;
  for (let i = 0; i < 100; i++) total += d(tone(300, 44100, 1024, i * 1024)).length;
  assert.ok(Math.abs(total - (100 * 1024 * 16000) / 44100) <= 2);
});
