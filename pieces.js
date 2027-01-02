// Long videos for the AI editor: cut into short pieces, edit them one at a time, then join them over the original sound.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { output, put } from "./store.js";

const PIECE = 10, MOST = 90; // seconds in a piece, and pieces that may be edited at once

// Every paid result is kept for a day under a fingerprint of exactly what was asked. Asking for the same thing
// again, after a dropped connection or a failure further on, returns it without calling or charging the AI.
const KEPT = join("data", "kept"), DAY = 86_400_000;
export const fingerprint = (...asked) => createHash("sha256").update(JSON.stringify(asked)).digest("hex");
export const kept = async (key) => readFile(join(KEPT, key), "utf8").then(JSON.parse, () => null);
export async function keep(key, result) {
  await mkdir(KEPT, { recursive: true });
  for (const name of await readdir(KEPT))
    if (Date.now() - (await stat(join(KEPT, name)).then((s) => s.mtimeMs, () => Date.now())) > DAY) await rm(join(KEPT, name), { force: true });
  await writeFile(join(KEPT, key), JSON.stringify(result));
}

async function inFolder(work) {
  const dir = await mkdtemp(join(tmpdir(), "pieces-"));
  const run = async (cmd, args) => (await promisify(execFile)(cmd, args, { cwd: dir, timeout: 600_000, maxBuffer: 20e6 }));
  try { return await work(dir, run); } finally { await rm(dir, { recursive: true, force: true }); }
}
const probe = async (run, name, args) => (await run("ffprobe", ["-v", "error", "-protocol_whitelist", "file", ...args, "-of", "csv=p=0", name])).stdout.trim();

// Where to cut between from and to: at the latest change of scene that leaves a piece of 4 to 10 seconds, else at 10.
export function plan(seconds, scenes, from = 0, to = seconds, ranges = [[from, to]]) {
  const parts = [];
  let done = 0;
  for (const [x, y] of ranges) {
    const a = Math.max(done, Math.min(x, seconds)), b = Math.max(a, Math.min(y, seconds));
    if (b - a <= 0.05) continue;
    if (a - done > 0.05) parts.push({ start: done, end: a, edit: false });
    for (let at = a; b - at > 0.05;) {
      let end = b;
      if (b - at > PIECE) end = scenes.filter((s) => s > at + 4 && s <= at + PIECE).at(-1) ?? Math.min(at + PIECE, b - 4);
      parts.push({ start: at, end, edit: true });
      at = end;
    }
    done = b;
  }
  if (seconds - done > 0.05) parts.push({ start: done, end: seconds, edit: false });
  return parts;
}

// The shot playing at a moment, from one change of scene to the next. A longer shot gives the 15 seconds around it.
export function shot(seconds, scenes, at, most = 15) {
  const t = Math.max(0, Math.min(at, seconds - 0.05));
  let start = scenes.filter((s) => s <= t).at(-1) ?? 0, end = scenes.find((s) => s > t) ?? seconds;
  if (end - start > most) {
    start = Math.max(start, Math.min(t - most / 2, end - most));
    end = start + most;
  }
  const parts = [{ start: 0, end: start, edit: false }, { start, end, edit: true }, { start: end, end: seconds, edit: false }];
  return parts.filter((p) => p.end - p.start > 0.05);
}

export async function split({ video, owner, from, to, ranges, at }) {
  return inFolder(async (dir, run) => {
    await put(join(dir, "a"), video, owner);
    const seconds = Number(await probe(run, "a", ["-show_entries", "format=duration"]));
    if (!(seconds > 0)) throw new Error("no length");
    const found = await run("ffmpeg", ["-protocol_whitelist", "file", "-i", "a", "-an", "-vf", "select='gt(scene,0.35)',showinfo", "-f", "null", "-"]);
    const scenes = [...found.stderr.matchAll(/pts_time:([\d.]+)/g)].map((m) => Number(m[1]));
    const wanted = Array.isArray(ranges) && ranges.length ? ranges.slice(0, 100).map((r) => [Number(r?.[0]) || 0, Number(r?.[1]) || 0]).sort((a, b) => a[0] - b[0]) : undefined;
    const parts = Number.isFinite(at) ? shot(seconds, scenes, at) : plan(seconds, scenes, Number.isFinite(from) ? from : 0, Number.isFinite(to) ? to : seconds, wanted);
    if (parts.filter((p) => p.edit).length > MOST) throw new Error("too long");
    for (const [i, p] of parts.entries()) {
      // Small enough for the AI editor. Untouched stretches keep their size.
      await run("ffmpeg", ["-v", "error", "-protocol_whitelist", "file", "-ss", String(p.start), "-i", "a", "-t", String(p.end - p.start), "-an",
        "-vf", p.edit ? "scale='if(gt(iw,ih),min(1280,iw),-2)':'if(gt(iw,ih),-2,min(1280,ih))',format=yuv420p" : "scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p",
        "-c:v", "libx264", "-threads", "1", "-preset", "veryfast", "-crf", p.edit ? "22" : "19", `p${i}.mp4`]);
      Object.assign(p, { file: await output(join(dir, `p${i}.mp4`), owner) });
    }
    return { seconds, parts };
  });
}

// The average colour of one frame, and a tiny copy of it for telling whether two frames show the same thing.
async function look(run, dir, file, at) {
  await run("ffmpeg", ["-v", "error", "-y", "-protocol_whitelist", "file", "-ss", String(Math.max(0, at)), "-i", file, "-frames:v", "1", "-vf", "scale=8:8:flags=area", "-f", "rawvideo", "-pix_fmt", "rgb24", "look.raw"]);
  const tiny = await readFile(join(dir, "look.raw"));
  return { tiny, mean: [0, 1, 2].map((c) => tiny.reduce((sum, v, i) => (i % 3 === c ? sum + v : sum), 0) / 64) };
}

// Two pieces edited separately can differ in tone. Where the original runs straight across the join, any jump in
// "edited minus original" came from the AI, so the second piece is shifted by it. The edit itself stays.
async function matchJoin(run, dir, before, piece, i) {
  const [a, b, c, d] = [await look(run, dir, "a", piece.start - 0.1), await look(run, dir, "a", piece.start + 0.02),
    await look(run, dir, `o${i - 1}.mp4`, before.end - before.start - 0.1), await look(run, dir, `o${i}.mp4`, 0.02)];
  if (a.tiny.reduce((sum, v, k) => sum + Math.abs(v - b.tiny[k]), 0) / a.tiny.length > 12) return; // a change of scene
  const shift = [0, 1, 2].map((k) => Math.round(Math.max(-24, Math.min(24, c.mean[k] - a.mean[k] - (d.mean[k] - b.mean[k])))));
  if (Math.max(...shift.map(Math.abs)) < 2) return;
  await run("ffmpeg", ["-v", "error", "-y", "-i", `o${i}.mp4`, "-vf", `format=rgb24,lutrgb=r='clip(val+(${shift[0]}),0,255)':g='clip(val+(${shift[1]}),0,255)':b='clip(val+(${shift[2]}),0,255)',format=yuv420p`,
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "matched.mp4"]);
  await rename(join(dir, "matched.mp4"), join(dir, `o${i}.mp4`));
}

export async function rejoin({ video, owner, parts }) {
  return inFolder(async (dir, run) => {
    await put(join(dir, "a"), video, owner);
    const [w, h] = (await probe(run, "a", ["-select_streams", "v:0", "-show_entries", "stream=width,height"])).split(",").map((n) => Number(n) & ~1);
    let list = "";
    for (const [i, p] of parts.entries()) {
      await put(join(dir, `in${i}`), p.file, owner);
      const long = Math.max(0.05, Math.min(14400, Number(p.end) - Number(p.start)));
      // An edited piece can come back a little longer or shorter: it is held or cut to the original's length, so sound stays in step.
      await run("ffmpeg", ["-v", "error", "-protocol_whitelist", "file", "-i", `in${i}`, "-an",
        "-vf", `scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},setsar=1,fps=30,tpad=stop_mode=clone:stop_duration=3,format=yuv420p`,
        "-t", String(long), "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", `o${i}.mp4`]);
      if (p.edit === true && parts[i - 1]?.edit === true) await matchJoin(run, dir, parts[i - 1], p, i);
      list += `file 'o${i}.mp4'\n`;
    }
    await writeFile(join(dir, "list.txt"), list);
    await run("ffmpeg", ["-v", "error", "-f", "concat", "-i", "list.txt", "-protocol_whitelist", "file", "-i", "a", "-map", "0:v:0", "-map", "1:a:0?",
      "-c:v", "copy", "-c:a", "aac", "-movflags", "+faststart", "out.mp4"]);
    return output(join(dir, "out.mp4"), owner);
  });
}
