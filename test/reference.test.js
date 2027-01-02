import test from "node:test";
import assert from "node:assert/strict";
import { material } from "../reference.js";

test("reference links: YouTube is passed on, private and odd addresses are refused", async () => {
  assert.ok((await material({ url: "https://youtu.be/abc" })).fileData);
  for (const url of ["http://example.com/a.mp4", "https://127.0.0.1/a.mp4", "https://localhost/a.mp4", "https://[::1]/a.mp4"]) await assert.rejects(material({ url }), url);
  await assert.rejects(material({ media: "AAAA", mime: "text/html" }));
  assert.equal((await material({ media: "AAAA", mime: "video/mp4" })).inlineData.mimeType, "video/mp4");
});
