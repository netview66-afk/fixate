// Animates a still ad on the server: the photo, the fixed shading and the words arrive as separate PNGs.
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { requireUser } from "./accounts.js";

const run = promisify(execFile);
const SIZES = new Set(["1080x1080", "1080x1920", "1920x1080"]);
export const PRESETS = ["zoom", "rise", "reveal"];

export async function renderAd(dir, size, preset) {
  const [w, h] = size.split("x").map(Number);
  // Ease-out from 1 to 0 over `d` seconds, after `at` seconds.
  const ease = (at, d) => `pow(1-clip((t-${at})/${d},0,1),3)`;
  const move = {
    zoom: "x=0:y=0",
    rise: `x=0:y='${Math.round(h * 0.08)}*${ease(0.5, 0.9)}'`,
    reveal: `x='-${Math.round(w * 0.12)}*${ease(0.7, 0.9)}':y=0`,
  }[preset];
  const zoom = preset === "rise" ? "1+0.04*on/180" : preset === "reveal" ? "1.12-0.12*on/180" : "1+0.12*on/180";
  const filter = `[0]scale=${w * 2}:${h * 2},zoompan=z='${zoom}':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d=180:s=${w}x${h}:fps=30${preset === "reveal" ? ",fade=in:st=0:d=0.8" : ""}[bg];` +
    `[bg][1]overlay[framed];[2]format=rgba,fade=in:st=${preset === "reveal" ? 0.7 : 0.5}:d=0.6:alpha=1[words];[framed][words]overlay=${move}:eval=frame,format=yuv420p`;
  const png = (name) => ["-protocol_whitelist", "file", "-f", "png_pipe", "-i", join(dir, name)];
  const still = (name) => ["-loop", "1", "-framerate", "30", ...png(name)];
  await run("ffmpeg", ["-loglevel", "error", "-y", ...png("photo.png"), ...still("shade.png"), ...still("words.png"),
    "-filter_complex", filter, "-frames:v", "180", "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-movflags", "+faststart", "-threads", "2", join(dir, "out.mp4")], { timeout: 180_000 });
  return join(dir, "out.mp4");
}

let line = Promise.resolve(), waiting = 0;
const DAILY = Number(process.env.MOTION_DAILY_LIMIT || 20), used = new Map(); // email|date -> videos today
export function motionAdRoutes(app) {
  app.post("/api/motion-ad", requireUser, async (req, res) => {
    const { size, preset } = req.body ?? {};
    const files = ["photo", "shade", "words"].map((k) => [k, Buffer.from(String(req.body?.[k] ?? "").split(",")[1] ?? "", "base64")]);
    // Only real PNGs no bigger than the video, so a tiny upload cannot unpack into a huge picture.
    const [w, h] = String(size).split("x").map(Number);
    const ok = SIZES.has(size) && PRESETS.includes(preset) && files.every(([, b]) =>
      b.length > 24 && b.readUInt32BE(0) === 0x89504e47 && b.readUInt32BE(16) === w && b.readUInt32BE(20) === h);
    if (!ok) return res.status(400).json({ error: "Could not read that ad." });
    const key = `${req.email}|${new Date().toISOString().slice(0, 10)}`;
    if ((used.get(key) ?? 0) >= DAILY) return res.status(429).json({ error: "You have reached today's video limit." });
    if (waiting >= 4) return res.status(429).json({ error: "Many videos are waiting. Try again in a few minutes." });
    used.set(key, (used.get(key) ?? 0) + 1);
    waiting++;
    let done, dir;
    const before = line;
    line = new Promise((r) => (done = r));
    await before; // one render at a time, in the order asked
    try {
      dir = await mkdtemp(join(tmpdir(), "motion-"));
      for (const [k, b] of files) await writeFile(join(dir, `${k}.png`), b);
      res.type("video/mp4").set("Cache-Control", "no-store").send(await readFile(await renderAd(dir, size, preset)));
    } catch (e) {
      console.error(e.message);
      used.set(key, used.get(key) - 1);
      res.status(500).json({ error: "The video could not be made." });
    } finally {
      waiting--;
      done();
      if (dir) await rm(dir, { recursive: true, force: true });
    }
  });
}
