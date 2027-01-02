import test from "node:test";
import assert from "node:assert/strict";
import { target } from "../live.js";

test("direct streaming builds platform addresses and refuses unsafe ones", async () => {
  assert.equal((await target({ platform: "youtube", key: "abcd-1234" })).address, "rtmps://a.rtmps.youtube.com/live2/abcd-1234");
  await assert.rejects(target({ platform: "twitch", key: "has space" }), /stream key/);
  await assert.rejects(target({ platform: "nope", key: "abc" }), /Unknown/);
  for (const url of ["http://example.com", "file:///etc", "rtmp://127.0.0.1/app", "rtmp://10.0.0.5/app", "rtmp://localhost/app", "rtmp://[::1]/app"])
    await assert.rejects(target({ platform: "custom", url, key: "abc" }), /Custom/, url);
});
