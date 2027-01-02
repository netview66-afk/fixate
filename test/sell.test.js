import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";

test("order link counts people, not previews; plan is off without a price", async () => {
  process.chdir(mkdtempSync(`${tmpdir()}/sell-`));
  const { routes } = await import("../accounts.js");
  const { sellRoutes } = await import("../sell.js");
  const app = express();
  app.use(express.json());
  routes(app); sellRoutes(app);
  const server = app.listen(0), at = `http://localhost:${server.address().port}`;
  const post = (path, body, cookie = "") => fetch(at + path, { method: "POST", headers: { "Content-Type": "application/json", cookie }, body: JSON.stringify(body) });
  const signed = await post("/api/auth", { email: "a@b.co", password: "password1", create: true, accept: true });
  const cookie = signed.headers.get("set-cookie").split(";")[0];
  assert.equal((await post("/api/links", { name: "Cake", phone: "08030000000" }, cookie)).status, 400);
  const link = await (await post("/api/links", { name: "Cake", phone: "234 803 000 0000" }, cookie)).json();
  for (const agent of ["Mozilla/5.0", "WhatsApp/2.23"]) {
    const r = await fetch(`${at}/o/${link.id}`, { redirect: "manual", headers: { "user-agent": agent } });
    assert.match(r.headers.get("location"), /^https:\/\/wa\.me\/2348030000000\?text=/);
  }
  const get = async (path) => (await fetch(at + path, { headers: { cookie } })).json();
  assert.equal((await get("/api/links"))[0].taps, 1);
  assert.equal((await get("/api/plan")).offered, false);
  const shop = await (await post("/api/shop", { name: "<b>Ada</b>", phone: "2348030000000", items: [{ name: "Cake", price: "5000", photo: "AAAA" }] }, cookie)).json();
  const page = await (await fetch(at + new URL(shop.url).pathname)).text();
  assert.ok(page.includes(`/o/${link.id}`) && !page.includes("<b>Ada"));
  await post("/api/shop", { items: [] }, cookie);
  assert.equal((await fetch(at + new URL(shop.url).pathname)).status, 404);
  const list = await (await post("/api/orders", { customer: "Bola", item: "Cake", amount: "₦5,000" }, cookie)).json();
  assert.equal(list[0].kobo, 500000);
  const other = (await post("/api/auth", { email: "c@d.co", password: "password1", create: true, accept: true })).headers.get("set-cookie").split(";")[0];
  await post(`/api/orders/${list[0].id}`, { remove: true }, other);
  assert.equal((await get("/api/orders")).length, 1);
  server.close();
});
