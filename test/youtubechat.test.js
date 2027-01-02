import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, rmSync } from "node:fs";
import express from "express";

test("reads a YouTube chat, waits between reads and passes on removals", async () => {
  const src = readFileSync("youtubechat.js", "utf8").replace('"./accounts.js"', '"data:text/javascript,export const requireUser=(q,s,n)=>{q.email=q.query.as;n()}"');
  writeFileSync("test/_yt.mjs", src);
  const { youtubeChatRoutes } = await import("./_yt.mjs");
  const seen = [];
  const send = async (url, opts) => {
    seen.push(url);
    assert.equal(opts.headers["X-goog-api-key"], "secret-key");
    return { ok: true, json: async () => (url.includes("/videos?")
      ? { items: [{ liveStreamingDetails: { activeLiveChatId: "chat1" } }] }
      : { nextPageToken: "p2", pollingIntervalMillis: 2000, items: [
        { id: "m1", snippet: { type: "textMessageEvent", displayMessage: "How much?" }, authorDetails: { displayName: "Ada", channelId: "c1" } },
        { id: "m2", snippet: { type: "messageDeletedEvent", messageDeletedDetails: { deletedMessageId: "m0" } } },
      ] }) };
  };
  const app = express(); youtubeChatRoutes(app, send);
  const server = app.listen(0), url = `http://localhost:${server.address().port}/api/live/youtube-chat?video=dQw4w9WgXcQ`;
  try {
    delete process.env.YOUTUBE_API_KEY;
    assert.equal((await fetch(`${url}&as=a`)).status, 404);
    process.env.YOUTUBE_API_KEY = "secret-key";
    const out = await (await fetch(`${url}&as=a`)).json();
    assert.deepEqual(out.messages, [{ id: "m1", name: "Ada", user: "c1", text: "How much?" }]);
    assert.deepEqual(out.removed, ["m0"]);
    assert.equal(out.page, "p2");
    assert.equal(out.wait, 10_000);
    assert.equal((await fetch(`${url}&as=a`)).status, 429);
    assert.ok(seen.every((u) => !u.includes("secret-key")));
  } finally { server.close(); delete process.env.YOUTUBE_API_KEY; rmSync("test/_yt.mjs"); }
});
