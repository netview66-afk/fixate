import { test } from "node:test";
import assert from "node:assert/strict";
await import("../public/banner.js");
const { size, aspect } = globalThis.banners;

test("banner: named and typed sizes", () => {
  assert.deepEqual(size("a banner for my bakery"), { width: 1500, height: 500 });
  assert.deepEqual(size("facebook cover for my shop"), { width: 1640, height: 624 });
  assert.deepEqual(size("a website banner"), { width: 1456, height: 180 });
  assert.deepEqual(size("banner 1200 x 300"), { width: 1200, height: 300 });
  assert.deepEqual(size("make me an ad"), { width: 1080, height: 1080 });
  assert.equal(aspect(size("an ad for my story")), "9:16");
});
