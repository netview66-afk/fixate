import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { keyStore } from "../streamkeys.js";

test("keys are encrypted, private to their owner, and replaceable", () => {
  const db = new DatabaseSync(":memory:");
  const store = keyStore(db, "s".repeat(32));
  store.save("a@x.com", [{ platform: "youtube", key: "abc-123" }, { platform: "custom", url: "rtmp://one.example/live", key: "k2" }]);
  const [yt, other] = store.list("a@x.com");
  assert.equal(yt.key, undefined);
  assert.ok(!JSON.stringify(db.prepare("SELECT * FROM stream_keys").all()).includes("abc-123"));
  assert.equal(store.resolve("a@x.com", { saved: yt.id }).key, "abc-123");
  assert.equal(store.resolve("a@x.com", { saved: other.id, url: "rtmp://evil.example" }).url, "rtmp://one.example/live");
  assert.throws(() => store.resolve("b@x.com", { saved: yt.id }));
  db.prepare("UPDATE stream_keys SET url = 'rtmp://evil.example' WHERE id = ?").run(other.id);
  assert.throws(() => store.resolve("a@x.com", { saved: other.id }));
  store.forget("a@x.com");
  assert.deepEqual(store.list("a@x.com"), []);
});

test("saving is off without a long secret", () => {
  const store = keyStore(new DatabaseSync(":memory:"), "short");
  store.save("a@x.com", [{ platform: "youtube", key: "k" }]);
  assert.equal(store.on, false);
  assert.deepEqual(store.list("a@x.com"), []);
});
