import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ads } from "../ads.js";
import { probe } from "../pipeline.js";

const dir = mkdtempSync(join(tmpdir(), "ad-"));
const make = (name, ...args) => { const p = join(dir, name); execFileSync("ffmpeg", ["-v", "error", "-y", ...args, p]); return p; };

test("join, captions, voice, price, QR, end card and sheet versions", async () => {
  const v = make("v.mp4", "-f", "lavfi", "-i", "testsrc=s=360x640:d=2", "-f", "lavfi", "-i", "sine=d=2", "-shortest");
  make("s.wav", "-f", "lavfi", "-i", "sine=f=500:d=1");
  make("p.png", "-f", "lavfi", "-i", "testsrc=s=800x600", "-frames:v", "1");
  writeFileSync(join(dir, "c.srt"), "1\n00:00:00,200 --> 00:00:01,500\nFresh stock has just arrived today\n");
  writeFileSync(join(dir, "r.csv"), 'name,price,input\n"Shoe, red",₦5000,p.png\nBag,₦7000,p.png\n');
  const a = await ads({ join: {}, ops: [{ op: "captions", file: "c.srt" }, { op: "music", file: "s.wav" }, { op: "voice", file: "s.wav", at: 0.5 }], endcard: { text: "Order on WhatsApp", qr: "https://wa.me/2340000000000", seconds: 1 }, export: { maxMB: 5 } }, [v, v], join(dir, "a"), dir);
  assert.deepEqual(a.failed, []);
  assert.ok(Math.abs((await probe(a.done[0])).duration - 4.2) < 0.3);
  const b = await ads({ rows: "r.csv", brand: { color: "#ffffff", box: "#0044aa" }, ops: [{ op: "text", text: "{name}", y: 0.1 }, { op: "price", now: "{price}", old: "₦9000" }], export: { format: "jpg" } }, [], join(dir, "b"), dir);
  assert.deepEqual(b.failed, []);
  assert.equal(b.done.length, 2);
  writeFileSync("/tmp/last.txt", b.done[0]);
});
