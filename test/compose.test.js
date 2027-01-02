import test from "node:test";
import assert from "node:assert/strict";
import { checkRequest, compose } from "../compose.js";

const pic = { mime: "image/png", data: "AAAA" };
test("people are placed only after consent and a passing check", async () => {
  assert.ok(checkRequest({ ...pic, people: [pic] }).error);
  assert.ok(checkRequest({ ...pic, people: [], agreed: true }).error);
  const input = checkRequest({ ...pic, people: [pic, pic], agreed: true });
  const reply = (parts) => ({ candidates: [{ content: { parts } }] });
  let calls = 0;
  assert.deepEqual(await compose(input, async () => (calls++, reply([{ text: '{"ok":false}' }]))), { refused: true });
  assert.equal(calls, 1);
  assert.deepEqual(await compose(input, async () => reply([{ text: "not json" }])), { refused: true });
  const out = await compose(input, async (model) => reply(/image/.test(model) ? [{ inlineData: { mimeType: "image/png", data: "BBBB" } }] : [{ text: '{"ok":true}' }]));
  assert.equal(out.data, "BBBB");
});
