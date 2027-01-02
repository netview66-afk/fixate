// Turns a video made in the browser into an MP4 that phones and chat apps play.
import { execFile } from "node:child_process";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import { requireUser } from "./accounts.js";

const run = promisify(execFile);
const LIMIT = 100e6;
let busy = false; // one conversion at a time, so the server stays responsive

export async function toMp4(input, output) {
  // The input format is fixed, so an uploaded playlist cannot make ffmpeg open other files or sites.
  await run("ffmpeg", ["-loglevel", "error", "-y", "-protocol_whitelist", "file", "-f", "matroska", "-i", input, "-t", "95",
    "-vf", "fps=30,scale=trunc(iw/2)*2:trunc(ih/2)*2", "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-movflags", "+faststart", "-threads", "2", output], { timeout: 240_000 });
}

export function convertRoutes(app) {
  app.post("/api/video/mp4", requireUser, async (req, res) => {
    if (busy) return res.status(429).json({ error: "Another video is converting. Try again in a minute." });
    busy = true;
    let dir;
    try {
      dir = await mkdtemp(join(tmpdir(), "mp4-"));
      let size = 0;
      const cap = new Transform({ transform(chunk, _, done) { done((size += chunk.length) > LIMIT ? new Error("too large") : null, chunk); } });
      await pipeline(req, cap, createWriteStream(join(dir, "in.webm")));
      await toMp4(join(dir, "in.webm"), join(dir, "out.mp4"));
      res.writeHead(200, { "Content-Type": "video/mp4", "Cache-Control": "no-store" });
      await pipeline(createReadStream(join(dir, "out.mp4")), res);
    } catch (e) {
      console.error(e.message);
      if (!res.headersSent) res.status(400).json({ error: "Could not convert that video." });
    } finally {
      busy = false;
      if (dir) await rm(dir, { recursive: true, force: true });
    }
  });
}
