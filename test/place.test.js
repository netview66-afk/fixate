import { test } from "node:test";
import assert from "node:assert/strict";
await import("../public/place.js");
const { position, adjust } = globalThis.placeWords;

test("named positions", () => {
  assert.deepEqual(position("add a plant at the top left"), { x: 0.18, y: 0.18 });
  assert.deepEqual(position("add a plant in the bottom right corner"), { x: 0.82, y: 0.82 });
  assert.deepEqual(position("put a cup in the middle"), { x: 0.5, y: 0.5 });
  assert.deepEqual(position("add a lamp on the right side of the photo"), { x: 0.82, y: 0.5 });
  for (const t of ["put a plant to the left of the bottle", "add a book on the right shelf", "add a cup at the top of the table", "remove the chair"])
    assert.equal(position(t), null, t);
});

test("follow-ups", () => {
  assert.deepEqual(adjust("a bit higher"), { dx: 0, dy: -0.05, scale: 1 });
  assert.equal(adjust("move it left").dx, -0.1);
  assert.ok(adjust("make it smaller").scale < 1);
  assert.ok(adjust("a bit lower and bigger").scale > 1);
  assert.equal(adjust("move it to the top right").x, 0.82);
  for (const t of ["add a plant", "make the sky bigger and blue", "turn the lights down", ""]) assert.equal(adjust(t), null, t);
});
