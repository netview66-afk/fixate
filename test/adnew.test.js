import test from "node:test";
import assert from "node:assert";
import { checkAd, videoRequest } from "../adnew.js";
import "../public/adprompt.js";

test("ad: invented numbers never reach the ad", () => {
  const got = checkAd({ headline: "Real leather bags", price: "₦9,999", action: "50% off now", scene: "a desk" }, "Leather bags, ₦25,000");
  assert.equal(got.price, "");
  assert.equal(got.action, "");
  assert.equal(checkAd({ headline: "Bags", price: "₦25,000", scene: "a desk" }, "Leather bags, ₦25,000").price, "₦25,000");
  assert.equal(checkAd({ headline: "Bags" }, "bags"), null);
});
test("ad: only real ad requests are taken from the prompt box", () => {
  const { read } = globalThis.adPrompt;
  assert.equal(read("use the photo i added as the product picture and make it premium").video, false);
  assert.equal(read("make a video ad for this product").shape.aspect, "9:16");
  for (const other of ["remove the background of the product photo", "add the words \"new product\"", "ad for my food shop"]) assert.equal(read(other), null);
});
test("ad: asking to add attached people is recognised", () => {
  const { people } = globalThis.adPrompt;
  for (const yes of ["put these people beside the table", "add this person on the left", "place them at the door"]) assert.equal(people(yes), true);
  for (const no of ["put the logo on the man", "add captions", "add the words \"new\""]) assert.equal(people(no), false);
});
test("ad: the video request starts from the picture", () => {
  const body = videoRequest("image/png", "AAA", "slow push in", "9:16");
  assert.equal(body.input[0].content[0].type, "image");
  assert.equal(body.generation_config.video_config.task, "image_to_video");
});
test("ad: longer clips ask Google for that length", () => {
  assert.equal(videoRequest("image/png", "AAA", "pan", "9:16").response_format.duration, "5s");
  assert.equal(videoRequest("image/png", "AAA", "pan", "9:16", 15).response_format.duration, "15s");
});
