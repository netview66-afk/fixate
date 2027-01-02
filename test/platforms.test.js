import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { buildSummary, placeName, addSourceColumn } from "../livesummary.js";
import { videoId } from "../youtubechat.js";

test("only known platform codes are recorded", () => {
  assert.equal(placeName("tt"), "TikTok");
  for (const bad of ["", "xx", "__proto__", "constructor", undefined]) assert.equal(placeName(bad), "");
});

test("an old order table gains the source column once", () => {
  const db = new DatabaseSync(":memory:");
  addSourceColumn(db); // no table yet: nothing to do
  db.exec("CREATE TABLE orders (id INTEGER PRIMARY KEY, item TEXT); INSERT INTO orders (item) VALUES ('bag')");
  addSourceColumn(db);
  addSourceColumn(db);
  assert.equal(db.prepare("SELECT source FROM orders").get().source, "");
});

test("the summary says which platform orders came from", () => {
  const order = (customer, paid, source) => ({ customer, phone: "", item: "Bag", kobo: 100, currency: "NGN", paid, source });
  const s = buildSummary({ hours: 24, orders: [order("A", 1, "TikTok"), order("B", 0, "TikTok"), order("C", 0, "")] });
  assert.deepEqual(s.places, [{ place: "TikTok", orders: 2, paid: 1 }, { place: "No platform link", orders: 1, paid: 0 }]);
  assert.match(s.text, /Orders came from: TikTok/);
  assert.deepEqual(buildSummary({ hours: 24, orders: [order("A", 1, "")] }).places, []);
});

test("YouTube links in their usual shapes", () => {
  for (const link of ["dQw4w9WgXcQ", "https://www.youtube.com/watch?v=dQw4w9WgXcQ", "youtu.be/dQw4w9WgXcQ?si=x", "https://youtube.com/live/dQw4w9WgXcQ", "https://studio.youtube.com/video/dQw4w9WgXcQ/livestreaming"])
    assert.equal(videoId(link), "dQw4w9WgXcQ", link);
  for (const bad of ["", "https://example.com/watch?v=dQw4w9WgXcQ", "hello"]) assert.equal(videoId(bad), "");
});
