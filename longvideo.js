// Long videos: uploaded in pieces, edited by ffmpeg on the server, downloaded when ready.
import { execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, openSync, readSync, closeSync, readFileSync, readdirSync, rmSync, statSync, statfsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { requireUser } from "./accounts.js";

const run = promisify(execFile);
const ROOT = "data/long", CHUNK = 9e6;
const maxBytes = () => (Number(process.env.LONG_MAX_GB) || 4) * 1e9;
let running = ""; // one export at a time
const jobs = new Map();

// The format is chosen from the file's first bytes, so an upload cannot pose as a playlist.
function format(path) {
  const b = Buffer.alloc(12), fd = openSync(path, "r");
  readSync(fd, b, 0, 12, 0);
  closeSync(fd);
  if (b.toString("latin1", 4, 8) === "ftyp") return "mov";
  if (b.readUInt32BE(0) === 0x1a45dfa3) return "matroska";
  if (b.toString("latin1", 0, 3) === "ID3" || (b[0] === 0xff && b[1] >= 0xe0)) return "mp3";
  if (b.toString("latin1", 8, 12) === "WAVE") return "wav";
  throw new Error("Use an MP4, MOV or WebM video, and MP3, M4A or WAV music.");
}
const input = (path) => ["-protocol_whitelist", "file,pipe", "-f", format(path), "-i", path];

export async function exportLong(dir, edit, progress = () => {}) {
  const video = join(dir, "video"), music = join(dir, "music");
  const info = JSON.parse((await run("ffprobe", ["-v", "error", "-show_entries", "format=duration:stream=codec_type", "-of", "json", ...input(video)])).stdout);
  const sound = info.streams.some((s) => s.codec_type === "audio"), length = Number(info.format.duration);
  // Parts to keep, in order and without overlap. None means the whole video.
  const keep = [];
  for (const [a, b] of (edit.keep ?? []).slice(0, 100).map((p) => p.map(Number)).sort((x, y) => x[0] - y[0])) {
    const from = Math.max(a, keep.at(-1)?.[1] ?? 0);
    if (b - from >= 0.1) keep.push([from, b]);
  }
  const total = keep.length ? keep.reduce((n, [a, b]) => n + Math.min(b, length || b) - a, 0) : length;
  const picked = keep.map(([a, b]) => `between(t,${a},${b})`).join("+");

  const args = [...input(video)];
  let chain = "[0:v]fps=30,scale=w='trunc(min(1920,iw)/2)*2':h=-2", inputs = 1;
  const overlays = [];
  for (const [i, o] of (edit.overlays ?? []).slice(0, 10).entries()) {
    const data = /^data:image\/png;base64,([A-Za-z0-9+/]+=*)$/.exec(o.png)?.[1];
    if (!data) throw new Error("A text or logo picture was not valid.");
    const path = join(dir, `overlay${i}.png`);
    writeFileSync(path, Buffer.from(data, "base64"));
    args.push("-protocol_whitelist", "file", "-f", "png_pipe", "-i", path);
    const x = Math.min(1, Math.max(0, Number(o.x) || 0)), y = Math.min(1, Math.max(0, Number(o.y) || 0));
    const from = Math.max(0, Number(o.from) || 0), to = Number(o.to) > from ? Number(o.to) : 1e7;
    overlays.push(`[v${i}];[v${i}][${inputs++}:v]overlay=x='(W-w)*${x}':y='(H-h)*${y}':enable='between(t,${from},${to})'`);
  }
  chain += overlays.join("") + (picked ? `,select='${picked}',setpts=N/30/TB` : "") + "[v]";

  const tune = picked ? `aselect='${picked}',asetpts=N/SR/TB` : "anull";
  const filters = [chain];
  let audio = sound;
  if (existsSync(music)) {
    args.push("-stream_loop", "-1", ...input(music));
    const volume = `[${inputs}:a]volume=0.3`;
    filters.push(sound ? `[0:a]${tune}[a0];${volume}[m];[a0][m]amix=inputs=2:duration=first:normalize=0[a]` : `${volume}[a]`);
    audio = true;
  } else if (sound) filters.push(`[0:a]${tune}[a]`);
  args.push("-filter_complex", filters.join(";"), "-map", "[v]", ...(audio ? ["-map", "[a]", "-c:a", "aac"] : []),
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
    ...(total > 0 ? ["-t", String(total)] : []), "-progress", "pipe:1", "-nostats", "-loglevel", "error", "-y", join(dir, "out.mp4"));

  await new Promise((done, fail) => {
    const child = spawn("ffmpeg", args, { stdio: ["ignore", "pipe", "pipe"] });
    let errors = "";
    child.stdout.on("data", (d) => {
      const at = /out_time_us=(\d+)/.exec(d);
      if (at && total > 0) progress(Math.min(99, Math.round(at[1] / 1e4 / total)));
    });
    child.stderr.on("data", (d) => (errors = (errors + d).slice(-2000)));
    child.on("error", fail);
    child.on("close", (code) => (code === 0 ? done() : fail(new Error(errors || "ffmpeg stopped"))));
  });
}

export function longRoutes(app) {
  mkdirSync(ROOT, { recursive: true });
  const folder = (id) => join(ROOT, id);
  const owner = (id) => { try { return readFileSync(join(folder(id), "owner"), "utf8"); } catch { return ""; } };
  const mine = (req, res) => {
    const id = String(req.params.id);
    if (/^[a-f0-9]{32}$/.test(id) && owner(id) === req.email) return id;
    res.status(404).json({ error: "That video is no longer on the server." });
  };

  app.post("/api/long", requireUser, (req, res) => {
    // Each person has one long video at a time, and none is kept for more than a day.
    for (const id of readdirSync(ROOT)) {
      if (id !== running && (owner(id) === req.email || Date.now() - statSync(folder(id)).mtimeMs > 86_400_000)) rmSync(folder(id), { recursive: true, force: true });
    }
    const id = randomBytes(16).toString("hex");
    mkdirSync(folder(id));
    writeFileSync(join(folder(id), "owner"), req.email);
    res.json({ id });
  });

  app.put("/api/long/:id/:part", requireUser, async (req, res) => {
    const id = mine(req, res);
    if (!id) return;
    if (!["video", "music"].includes(req.params.part)) return res.status(404).end();
    const path = join(folder(id), req.params.part), have = existsSync(path) ? statSync(path).size : 0;
    const chunks = [];
    let size = 0;
    for await (const c of req) {
      if ((size += c.length) > CHUNK) return res.status(413).json({ error: "That piece is too large." });
      chunks.push(c);
    }
    // A repeated or skipped piece is refused, and the sender carries on from what is here.
    if (Number(req.query.offset) !== have) return res.status(409).json({ size: have });
    if (have + size > maxBytes()) return res.status(413).json({ error: `The file is over ${maxBytes() / 1e9} GB.` });
    const disk = statfsSync(ROOT);
    if (disk.bavail * disk.bsize < have * 1.5 + 5e8) return res.status(507).json({ error: "The server is short of disk space." });
    appendFileSync(path, Buffer.concat(chunks));
    res.json({ size: have + size });
  });

  app.post("/api/long/:id/export", requireUser, (req, res) => {
    const id = mine(req, res);
    if (!id) return;
    if (running) return res.status(429).json({ error: "The server is busy with another video. Try again later." });
    running = id;
    const job = { status: "working", progress: 0 };
    jobs.set(id, job);
    res.json(job);
    exportLong(folder(id), req.body ?? {}, (p) => (job.progress = p))
      .then(() => (job.status = "done"))
      .catch((e) => { console.error(e.message); job.status = "failed"; })
      .finally(() => (running = ""));
  });

  app.get("/api/long/:id", requireUser, (req, res) => {
    const id = mine(req, res);
    if (id) res.json(jobs.get(id) ?? { status: "stopped", progress: 0 });
  });
  app.get("/api/long/:id/file", requireUser, (req, res) => {
    const id = mine(req, res);
    if (!id) return;
    if (jobs.get(id)?.status !== "done") return res.status(409).json({ error: "Not ready yet." });
    res.download(join(process.cwd(), folder(id), "out.mp4"), "video.mp4");
  });
}
