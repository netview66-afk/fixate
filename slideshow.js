// Turns up to six photos into one moving video. The words go on afterwards as editable layers.
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { output } from "./store.js";

export const SIZES = { story: [720, 1280], square: [1080, 1080], landscape: [1280, 720] };

export async function slideshow({ photos, format, seconds, owner }) {
  const dir = await mkdtemp(join(tmpdir(), "ad-"));
  try {
    const [w, h] = SIZES[format] ?? SIZES.story, n = photos.length;
    const total = Math.min(30, Math.max(5, Number(seconds) || 10)), fade = 0.5, each = (total + (n - 1) * fade) / n, frames = Math.ceil(each * 30);
    const args = ["-v", "error"], filters = [];
    for (const [i, data] of photos.entries()) {
      await writeFile(join(dir, `p${i}`), Buffer.from(data, "base64"));
      args.push("-protocol_whitelist", "file", "-i", `p${i}`);
      // Fill the frame, then zoom in slowly. Working at double size keeps the zoom smooth.
      filters.push(`[${i}:v]scale=${w * 2}:${h * 2}:force_original_aspect_ratio=increase,crop=${w * 2}:${h * 2},zoompan=z='1+0.08*on/${frames}':x='(iw-iw/zoom)/2':y='(ih-ih/zoom)/2':d=${frames}:s=${w}x${h}:fps=30,setsar=1,format=yuv420p[v${i}]`);
    }
    let last = "v0";
    for (let i = 1; i < n; i++) {
      filters.push(`[${last}][v${i}]xfade=transition=fade:duration=${fade}:offset=${(i * (each - fade)).toFixed(3)}[x${i}]`);
      last = `x${i}`;
    }
    await promisify(execFile)("ffmpeg", [...args, "-filter_complex", filters.join(";"), "-map", `[${last}]`, "-t", String(total),
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-maxrate", "4M", "-bufsize", "8M", "-pix_fmt", "yuv420p", "out.mp4"], { cwd: dir, timeout: 180_000 });
    return await output(join(dir, "out.mp4"), owner);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
