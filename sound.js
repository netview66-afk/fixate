// Sound mixing with ffmpeg: original sound, music and voiceover. Nothing leaves the server.
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { LONGEST, SLOW, put, output } from "./store.js";

const sh = promisify(execFile);
const input = (name, ...before) => [...before, "-protocol_whitelist", "file", "-i", name];
const level = (v, d) => (Number.isFinite(Number(v)) ? Math.min(1.5, Math.max(0, Number(v))) : d);

export async function mix({ video, music, voice, levels = {}, voiceAt, duck, owner }) {
  const dir = await mkdtemp(join(tmpdir(), "sound-"));
  const run = (cmd, args) => sh(cmd, args, { cwd: dir, timeout: SLOW });
  try {
    for (const [name, data] of [["in", video], ["music", music], ["voice", voice]])
      if (data) await put(join(dir, name), data, owner);
    // A clean copy of the picture first, so its length is known even for browser recordings.
    await run("ffmpeg", ["-v", "error", ...input("in"), "-map", "0:v:0", "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2", "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-maxrate", "10M", "-bufsize", "20M", "-pix_fmt", "yuv420p", "-t", String(LONGEST), "v.mp4"]);
    const length = Number((await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", "v.mp4"])).stdout);
    const heard = (await run("ffprobe", ["-v", "error", "-protocol_whitelist", "file", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", "in"])).stdout.trim();

    const args = ["-v", "error", ...input("v.mp4")], filters = [], speech = [];
    let next = 1;
    const track = (name, volume, extra, ...before) => {
      args.push(...input(name, ...before));
      filters.push(`[${next++}:a:0]aresample=48000,aformat=channel_layouts=stereo,volume=${volume}${extra}[${name}]`);
    };
    if (heard && level(levels.original, 1) > 0) { track("in", level(levels.original, 1), ",apad"); speech.push("[in]"); }
    if (voice) {
      const ms = Math.round(Math.min(length, Math.max(0, Number(voiceAt) || 0)) * 1000);
      track("voice", level(levels.voice, 1), `,adelay=${ms}:all=1,apad`);
      speech.push("[voice]");
    }
    if (music) track("music", level(levels.music, 0.3), `,afade=t=in:d=0.5,afade=t=out:st=${Math.max(0, length - 1).toFixed(2)}:d=1`, "-stream_loop", "-1");

    const all = [];
    if (speech.length) {
      filters.push(`${speech.join("")}amix=inputs=${speech.length}:normalize=0[talk]`);
      if (music && duck) {
        filters.push("[talk]asplit=2[keep][key]", "[music][key]sidechaincompress=threshold=0.03:ratio=8:attack=20:release=400[under]");
        all.push("[keep]", "[under]");
      } else all.push("[talk]", ...(music ? ["[music]"] : []));
    } else if (music) all.push("[music]");
    if (all.length) filters.push(`${all.join("")}amix=inputs=${all.length}:normalize=0,alimiter=limit=0.95[out]`);
    await run("ffmpeg", [...args, ...(all.length ? ["-filter_complex", filters.join(";"), "-map", "0:v", "-map", "[out]", "-c:a", "aac"] : ["-map", "0:v"]), "-c:v", "copy", "-t", String(length), "out.mp4"]);
    return await output(join(dir, "out.mp4"), owner);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
