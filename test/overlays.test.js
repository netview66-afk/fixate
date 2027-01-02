import { test } from "node:test";
import assert from "node:assert/strict";
await import("../public/overlays.js");
const { parse } = globalThis.liveScenes;

test("typed live commands", () => {
  assert.deepEqual(parse("Show the Red bag for $25."), { item: "Red bag", price: "$25", showItem: true });
  assert.deepEqual(parse("be right back"), { scene: "break" });
  assert.deepEqual(parse("back to camera"), { scene: "live" });
  assert.equal(parse("make me a sandwich"), null);
});

test("typed commands for screen and video sharing", () => {
  assert.deepEqual(parse("share my screen"), { scene: "share" });
  assert.deepEqual(parse("video small"), { scene: "share", shareSmall: true });
});
