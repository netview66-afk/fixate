import { test } from "node:test";
import assert from "node:assert/strict";
import { whyFailed } from "../studio.js";

test("a Google failure is explained, anything else keeps the general message", () => {
  const why = (message) => whyFailed(new Error(message), "other");
  assert.match(why("Google 429: {\"error\":{}}"), /billing/);
  assert.match(why("Google 400: API key not valid"), /key/);
  assert.match(why("Google 404: models/x is not found"), /model name/);
  assert.match(why("Google 503: overloaded"), /busy/);
  assert.equal(why("no result (possibly blocked by Google's safety filter)"), "other");
});

test("clip length: a file that is not a video counts as unknown", async () => {
  const { clipSeconds } = await import("../studio.js");
  assert.equal(await clipSeconds(Buffer.from("not a video").toString("base64")), 0);
});
