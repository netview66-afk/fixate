import test from "node:test";
import assert from "node:assert/strict";
import { joyPhoto, pickModel, Refused } from "../filter.js";

test("nothing reaches Joy unless both checks pass", async () => {
  Object.assign(process.env, { JOY_IMAGE_URL: "http://joy", WORKER_SECRET: "x".repeat(24), OPENAI_API_KEY: "a", ANTHROPIC_API_KEY: "b" });
  let flagged = false, answer = "BLOCK", broken = false, sent = 0;
  global.fetch = async (url) => {
    if (url.startsWith("http://joy")) sent++;
    return { ok: !broken, status: broken ? 500 : 200, json: async () => ({ results: [{ flagged }], content: [{ type: "text", text: answer }], image: "AAAA" }) };
  };
  const edit = () => joyPhoto("image/png", "AAAA", "make the background white");
  await assert.rejects(edit, Refused);
  flagged = true; answer = "ALLOW";
  await assert.rejects(edit, Refused);
  flagged = false; broken = true;
  await assert.rejects(edit);
  assert.equal(sent, 0);
  broken = false;
  assert.equal((await edit()).data, "AAAA");
  assert.equal(sent, 1);
  const fails = (e) => async () => { throw e; };
  process.env.AI_FALLBACK = "1";
  assert.equal(await pickModel({ gemini: fails(new Error("Google 429: quota")), joy: async () => "joy" }), "joy");
  await assert.rejects(pickModel({ gemini: fails(new Error("Google 400: blocked")), joy: async () => "joy" }));
  process.env.AI_MODEL = "joy";
  assert.equal(await pickModel({ joy: fails(new Error("down")), gemini: async () => "gemini" }), "gemini");
  await assert.rejects(pickModel({ joy: fails(new Refused("policy")), gemini: async () => "gemini" }), Refused);
  assert.equal(await pickModel({ gemini: async () => "g", own: async () => "own" }, "own"), "own");
  assert.equal(await pickModel({ gemini: fails(new Error("Google 503")), own: async () => "own" }, "gemini"), "own");
});
