import { test } from "node:test";
import assert from "node:assert/strict";
import { estimate, glide, due, tuner, adaptQuality, QUALITY } from "../public/lipsync.js";

// Irregular bursts of movement, like someone talking and nodding.
let seed = 7;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
let level = 0;
const moves = Array.from({ length: 340 }, () => (level = rand() < 0.06 ? rand() * 20 : level * 0.8));

test("finds a known delay through noise, and will not guess when still", () => {
  const camera = moves.slice(40), edited = camera.map((_, i) => moves[40 + i - 27] * 0.7 + rand());
  assert.ok(Math.abs(estimate(camera, edited) - 891) <= 66);
  assert.equal(estimate(camera.map(() => 0.1), edited), null);
  assert.equal(estimate(camera, camera.map(() => rand() * 20)), null);
});

test("delay changes in small steps", () => {
  assert.equal(glide(800, 1200), 808);
  assert.equal(glide(800, 796), 796);
});

test("steady sync releases frames only when due", () => {
  const q = [{ at: 0 }, { at: 40 }, { at: 80 }];
  assert.equal(due(q, 900, 1000), null);
  assert.equal(due(q, 1045, 1000).at, 40);
  assert.equal(q.length, 1);
  assert.equal(due(q, 1400, 1000).late, true);
});

test("the delay is raised at once and lowered slowly", () => {
  const tune = tuner(1500);
  let now = 0, d;
  const run = (age, ms) => { for (const end = now + ms; now < end; now += 60) d = tune(age, now); return d; };
  assert.equal(run(900, 5000), 1500);
  assert.ok(run(1800, 1000) >= 1950);
  assert.ok(run(700, 20000) >= 1950); // not lowered yet
  assert.equal(run(700, 40000), 850);
});

test("frame quality drops when data is waiting and recovers slowly", () => {
  let q = QUALITY.best, clear = null;
  for (let i = 0; i < 20; i++) ({ quality: q, clearSince: clear } = adaptQuality(q, 90000, clear, i * 40));
  assert.equal(q, QUALITY.worst);
  ({ quality: q, clearSince: clear } = adaptQuality(q, 0, clear, 1000));
  assert.equal(q, QUALITY.worst, "not at once");
  ({ quality: q, clearSince: clear } = adaptQuality(q, 0, clear, 3100));
  assert.equal(q, 0.45);
  ({ quality: q, clearSince: clear } = adaptQuality(q, 10000, clear, 3200)); // a little waiting: hold
  assert.equal(q, 0.45);
  for (let t = 3200; t < 40000; t += 40) ({ quality: q, clearSince: clear } = adaptQuality(q, 0, clear, t));
  assert.equal(q, QUALITY.best);
});
