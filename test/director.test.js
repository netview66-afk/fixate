import { test } from "node:test";
import assert from "node:assert/strict";
import { context, checkCopy, checkStory, problems } from "../story.js";

test("the director drops promises the owner never made and says what to fix", () => {
  const scene = (line, shot) => ({ line, scene: shot, people: [] });
  const raw = { headline: "Best tea in town", action: "Order today", scenes: [scene("Free delivery for everyone", "a cup"), scene("Fresh every morning", "a cup")] };
  const story = checkStory(raw, 2, "tea ad");
  assert.deepEqual([story.headline, story.scenes[0].line, story.action], ["", "", "Order today"]);
  assert.equal(problems(raw, story).length, 3); // headline, line 1, repeated shot
  assert.equal(checkStory(raw, 2, "free delivery, the best tea").headline, "Best tea in town");
  assert.equal(checkStory(raw, 2).headline, "Best tea in town"); // the owner's own edits are theirs
  assert.ok(problems(null, null).length);
});

test("ad headlines keep only what the owner can stand behind", () => {
  const out = checkCopy({ headlines: ["Best tea", "New tea", "Tea for 2", "Calm mornings", "Calm mornings"], buttons: ["Shop now", "Get it free"] }, "Desert Tea.");
  assert.deepEqual(out, { headlines: ["Calm mornings"], buttons: ["Shop now"] });
});

test("the director is shown the photo and the sales without treating them as the owner's words", () => {
  const parts = context({ photo: "iVBORabc", winners: ["Calm mornings"], platform: "TikTok" }, "Close-up: steam rising");
  assert.equal(parts[0].inlineData.mimeType, "image/png");
  assert.match(parts.at(-1).text, /TikTok[\s\S]*Calm mornings[\s\S]*Close-up/);
  assert.deepEqual(context({ photo: "<svg>" }), []);
});
