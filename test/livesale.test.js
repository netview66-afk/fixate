import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import express from "express";

test("pin, ask, reply and order", async () => {
  const root = resolve("."), dir = mkdtempSync(join(tmpdir(), "ls-"));
  const src = readFileSync("livesale.js", "utf8").replace('"./accounts.js"', '"./fake.js"').replace('"./livesummary.js"', JSON.stringify(pathToFileURL(join(root, "livesummary.js")).href)).replace('"./chat.js"', JSON.stringify(pathToFileURL(join(root, "chat.js")).href));
  writeFileSync(join(root, "test", "_ls.mjs"), src.replace('"./fake.js"', '"data:text/javascript,export const requireUser=(q,s,n)=>{q.email=\'a@b.co\';n()}"'));
  const { liveSaleRoutes } = await import("./_ls.mjs");
  mkdirSync(join(dir, "data")); process.chdir(dir);
  const db = new DatabaseSync("data/app.db");
  db.exec("CREATE TABLE users (email TEXT, banned INTEGER); INSERT INTO users VALUES ('a@b.co', 0); CREATE TABLE links (id TEXT, email TEXT, name TEXT, phone TEXT, message TEXT); CREATE TABLE orders (id INTEGER PRIMARY KEY, email TEXT, customer TEXT, phone TEXT, item TEXT, kobo INTEGER, currency TEXT, paid INTEGER DEFAULT 0, made INTEGER)");
  delete process.env.ANTHROPIC_API_KEY;
  const app = express(); app.use(express.json()); liveSaleRoutes(app);
  const server = app.listen(0), url = `http://localhost:${server.address().port}`;
  const call = async (path, body) => (await fetch(url + path, body && { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
  try {
    const id = (await call("/api/live/pin", { item: "Red bag", price: "₦5,000", phone: "2348030000000" })).view.split("/").pop();
    assert.equal((await call(`/api/watch/${id}`)).price, "₦5,000");
    const { key } = await call(`/api/watch/${id}/ask`, { name: "Ada", text: "Any blue one?" });
    const [ask] = (await call("/api/live/inbox")).asks;
    await call("/api/live/reply", { id: ask.id, reply: "Yes" });
    assert.equal((await call(`/api/reply/${key}`)).reply, "Yes");
    // A one-tap answer fills an empty reply but never overwrites one that is already there.
    assert.equal((await call("/api/live/reply", { id: ask.id, reply: "Red bag ₦5,000", onlyIfEmpty: true })).saved, false);
    assert.equal((await call(`/api/reply/${key}`)).reply, "Yes");
    const second = (await call(`/api/watch/${id}/ask`, { name: "Bola", text: "How much?" })).key;
    const [fresh] = (await call("/api/live/inbox")).asks;
    assert.equal((await call("/api/live/reply", { id: fresh.id, reply: "Red bag ₦5,000", onlyIfEmpty: true })).saved, true);
    assert.equal((await call(`/api/reply/${second}`)).reply, "Red bag ₦5,000");
    await call(`/api/watch/${id}/order`, { name: "Ada", phone: "2348030000001" });
    assert.equal((await call("/api/live/inbox")).orders[0].kobo, 500000);
  } finally {
    server.close(); process.chdir(root); (await import("node:fs")).rmSync(join(root, "test", "_ls.mjs"));
  }
});

test("short prices are read correctly", async () => {
  const { money } = await import("../livesale.js");
  assert.deepEqual(["₦5k", "1.5m", "₦5,000", "$25.50"].map(money), [500000, 150000000, 500000, 2550]);
});
