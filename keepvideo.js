// Fixed steps after an AI video edit: find what really changed in each frame and keep the original everywhere else.
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import "./public/keeporiginal.js"; // the same change detector the photo editor uses

const SPREAD = 2; // frames on each side that share a mask, so its edge does not flicker

// JPEG stills from a base64 video, at the given fractions of its length.
export async function stills(video, at) {
  const dir = await mkdtemp(join(tmpdir(), "still-"));
  const run = (cmd, args) => promisify(execFile)(cmd, args, { cwd: dir, timeout: 60_000 });
  try {
    await writeFile(join(dir, "a"), Buffer.from(video, "base64"));
    const seconds = Number((await run("ffprobe", ["-v", "error", "-protocol_whitelist", "file", "-show_entries", "format=duration", "-of", "csv=p=0", "a"])).stdout) || 0;
    const out = [];
    for (const [i, part] of at.entries()) {
      await run("ffmpeg", ["-v", "error", "-ss", String(seconds * part), "-protocol_whitelist", "file", "-i", "a", "-frames:v", "1", `${i}.jpg`]);
      out.push(await readFile(join(dir, `${i}.jpg`), "base64"));
    }
    return out;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// Both arguments are base64 videos. Returns the merged video, or null when the two cannot be safely combined.
// `marks` lists boxes of printed words and logos, one list for each equal stretch of the clip.
export async function keepVideo(original, edited, marks = []) {
  const dir = await mkdtemp(join(tmpdir(), "keep-"));
  const run = (cmd, args) => promisify(execFile)(cmd, args, { cwd: dir, timeout: 300_000, maxBuffer: 20e6 });
  const input = (name) => ["-protocol_whitelist", "file", "-i", name];
  try {
    await writeFile(join(dir, "a"), Buffer.from(original, "base64"));
    await writeFile(join(dir, "b"), Buffer.from(edited, "base64"));
    const info = async (name) => {
      const out = JSON.parse((await run("ffprobe", ["-v", "error", "-protocol_whitelist", "file", "-select_streams", "v:0", "-count_packets",
        "-show_entries", "stream=width,height,avg_frame_rate,nb_read_packets:format=duration", "-of", "json", name])).stdout);
      const s = out.streams[0], [n, d] = s.avg_frame_rate.split("/").map(Number);
      const fps = n && d && n / d <= 60 ? n / d : 30;
      return { w: s.width, h: s.height, fps, seconds: Number(out.format.duration) || Number(s.nb_read_packets) / fps };
    };
    const a = await info("a"), b = await info("b");
    // A reframed or retimed clip cannot be lined up with the original.
    if (a.seconds > 16 || Math.abs(a.seconds - b.seconds) > 0.4 || Math.abs(b.w / b.h - a.w / a.h) > 0.03 * (a.w / a.h)) return null;
    const fps = Math.min(30, a.fps), w = 256, h = Math.max(2, Math.round((w * a.h) / a.w) & ~1);
    const W = a.w & ~1, H = a.h & ~1;
    for (const name of ["a", "b"]) await run("ffmpeg", ["-v", "error", ...input(name), "-an", "-vf", `fps=${fps},scale=${w}:${h}`, "-pix_fmt", "rgba", "-f", "rawvideo", `${name}.raw`]);
    const ra = await readFile(join(dir, "a.raw")), rb = await readFile(join(dir, "b.raw"));
    const size = w * h * 4, count = Math.floor(Math.min(ra.length, rb.length) / size);
    if (!count) return null;
    const found = [];
    for (let i = 0; i < count; i++) found.push(globalThis.keepOriginal.changed(ra.subarray(i * size, (i + 1) * size), rb.subarray(i * size, (i + 1) * size), w, h));
    // Smudged print goes back to the original; something really placed over it spills outside its box and stays.
    if (marks.length) found.forEach((f, i) => globalThis.keepOriginal.protect(f.mask, w, h, marks[Math.floor((i * marks.length) / count)]));
    const share = found.reduce((sum, f) => sum + f.share, 0) / count;
    if (share > 0.55) return null; // a new background or new light: nothing sensible to separate
    const masks = Buffer.alloc(count * w * h);
    for (let i = 0; i < count; i++) for (let j = Math.max(0, i - SPREAD); j <= Math.min(count - 1, i + SPREAD); j++)
      for (let p = 0; p < w * h; p++) if (found[j].mask[p]) masks[i * w * h + p] = 255;
    await writeFile(join(dir, "m.raw"), masks);
    const tint = [0, 1, 2].map((k) => found.map((f) => f.shift[k]).sort((x, y) => x - y)[count >> 1]);
    const fix = ["r", "g", "b"].map((c, k) => `${c}='clip(val-(${tint[k]}),0,255)'`).join(":");
    await run("ffmpeg", ["-v", "error", ...input("a"), ...input("b"), "-f", "rawvideo", "-pix_fmt", "gray", "-s", `${w}x${h}`, "-r", String(fps), ...input("m.raw"),
      "-filter_complex", `[0:v]fps=${fps},scale=${W}:${H},setsar=1,format=gbrp[o];[1:v]fps=${fps},scale=${W}:${H},setsar=1,format=gbrp,lutrgb=${fix}[e];`
        + `[2:v]scale=${W}:${H},gblur=sigma=${Math.max(1, W / w)},setsar=1,format=gbrp[m];[o][e][m]maskedmerge,format=yuv420p[v]`,
      "-map", "[v]", "-map", "0:a?", "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-c:a", "aac", "-t", String(a.seconds), "out.mp4"]);
    return (await readFile(join(dir, "out.mp4"))).toString("base64");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
