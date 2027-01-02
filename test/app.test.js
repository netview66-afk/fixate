import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// Runs a copy of the app, so the real database is never touched.
const dir = mkdtempSync(join(tmpdir(), "app-"));
for (const f of ["server.js", "stylephoto.js", "extzip.js", "extension", "director.js", "studio.js", "recover.js", "captions.js", "sound.js", "join.js", "quick.js", "research.js", "keepvideo.js", "pieces.js", "slideshow.js", "store.js", "locate.js", "assist.js", "exact.js", "accounts.js", "backup.js", "saved.js", "longvideo.js", "templates.js", "convert.js", "chat.js", "business.js", "talk.js", "videos.js", "notices.js", "projects.js", "email.js", "team.js", "kit.js", "whatsapp.js", "sell.js", "cryptopay.js", "paystack.js", "livesale.js", "livepay.js", "livecard.js", "youtubechat.js", "igbuy.js", "filter.js", "usage.js", "week.js", "ideas.js", "pricing.js", "makead.js", "ads.js", "pipeline.js", "adnew.js", "story.js", "reference.js", "person.js", "motion.js", "motionad.js", "compose.js", "playbooks.js", "live.js", "livetext.js", "livesummary.js", "streamkeys.js", "booking.js", "package.json", "public"]) cpSync(f, join(dir, f), { recursive: true });
symlinkSync(resolve("node_modules"), join(dir, "node_modules"), "junction");

const KEY = "test-admin-key-0123456789abcdef", url = "http://localhost:4599";
let server, cookie = "";
async function start() {
  server = spawn(process.execPath, ["server.js"], { cwd: dir, env: { PATH: process.env.PATH, PORT: "4599", ADMIN_KEY: KEY, AD_CREDITS: "5" } });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${url}/healthz`)).ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("Server did not start");
}
const stop = () => new Promise((r) => { server.once("exit", r); server.kill(); });
async function call(path, body, admin) {
  const r = await fetch(url + path, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", cookie, ...(admin && { "x-admin-key": KEY }) },
    body: body && JSON.stringify(body),
  });
  cookie = r.headers.get("set-cookie")?.split(";")[0] ?? cookie;
  return { status: r.status, data: await r.json().catch(() => null) };
}
after(async () => { await stop(); rmSync(dir, { recursive: true, force: true }); });

test("sign-up, charging, restart and password reset", async () => {
  await start();
  const account = { email: "a@b.co", password: "password1" };
  assert.equal((await call("/api/auth", { ...account, accept: true, create: true })).status, 200);
  assert.equal((await call("/api/ads/export", {})).status, 402);
  await call("/api/admin/credit", { email: account.email, credits: 5 }, true);
  assert.equal((await call("/api/ads/export", {})).status, 200);
  assert.equal((await call("/api/ads/export", {})).status, 402);
  await stop();
  await start();
  assert.equal((await call("/api/me")).status, 200, "still signed in after a restart");
  assert.equal((await call("/api/admin/password", { email: account.email, password: "password2" }, true)).data.changed, 1);
  assert.equal((await call("/api/me")).status, 401);
  assert.equal((await call("/api/auth", account)).status, 401);
  assert.equal((await call("/api/auth", { ...account, password: "password2" })).status, 200);
});
