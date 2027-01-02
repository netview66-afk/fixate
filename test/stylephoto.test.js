import { test } from "node:test";
import assert from "node:assert/strict";
import { describeStyle } from "../stylephoto.js";

test("only pictures are sent, and a short description comes back", async () => {
  await assert.rejects(describeStyle("data:text/html;base64,AAAA"));
  const send = async () => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: "soft  ink,\nwarm light " }] } }] }) });
  assert.equal(await describeStyle("data:image/png;base64,AAAA", send), "soft ink, warm light");
});
