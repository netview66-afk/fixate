// Captions: speech is turned into timed lines, the person corrects them, ffmpeg draws them on.
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { LONGEST, SLOW, put, output } from "./store.js";
const HEARD = 60.5; // seconds sent for automatic captions

const FONT = process.env.FONT_FILE || "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf";
const ffmpeg = (dir, args) => promisify(execFile)("ffmpeg", ["-v", "error", "-protocol_whitelist", "file", ...args], { cwd: dir, timeout: SLOW });

export const LISTEN = 'Transcribe the speech in this audio as video captions, in the language spoken. Reply with JSON only: {"lines":[{"start":seconds,"end":seconds,"text":"..."}]}. At most 7 words per line. If there is no speech, return {"lines":[]}.';

export const cleanLines = (lines) => (Array.isArray(lines) ? lines : []).slice(0, 150).flatMap((l) => {
  const start = Math.max(0, Number(l?.start)), end = Math.min(LONGEST, Number(l?.end));
  const text = String(l?.text ?? "").replace(/\s+/g, " ").trim().slice(0, 90);
  return text && end > start ? [{ start, end, text }] : [];
});

async function inTemp(data, owner, work) {
  const dir = await mkdtemp(join(tmpdir(), "cap-"));
  try {
    await put(join(dir, "in"), data, owner);
    return await work(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export const sound = (data, owner) => inTemp(data, owner, async (dir) => {
  await ffmpeg(dir, ["-i", "in", "-vn", "-ac", "1", "-ar", "16000", "-t", String(HEARD), "out.mp3"]);
  return (await readFile(join(dir, "out.mp3"))).toString("base64");
});

const LOOKS = {
  box: "fontcolor=white:box=1:boxcolor=black@0.65:boxborderw=8",
  outline: "fontcolor=white:borderw=4:bordercolor=black",
  yellow: "fontcolor=yellow:borderw=4:bordercolor=black",
};

export const burn = (data, lines, style, position, owner) => inTemp(data, owner, async (dir) => {
  const filters = [];
  let n = 0;
  for (const line of lines) {
    // Short rows, each centred on its own.
    const rows = line.text.match(/.{1,28}(\s|$)|\S+/g).map((r) => r.trim()).slice(0, 3);
    for (const [i, row] of rows.entries()) {
      const name = `c${n++}.txt`;
      await writeFile(join(dir, name), row);
      const step = `${(i - (position === "top" ? 0 : rows.length - 1)) * 1.5}*min(h/18\\,w/18)`;
      const y = { top: `h*0.08+${step}`, center: `h/2+${step}`, bottom: `h*0.84+${step}` }[position] ?? `h*0.84+${step}`;
      filters.push(`drawtext=fontfile=${FONT}:textfile=${name}:expansion=none:fontsize=min(h/18\\,w/18):${LOOKS[style] ?? LOOKS.box}:x=(w-tw)/2:y='${y}':enable='between(t,${line.start},${line.end})'`);
    }
  }
  await ffmpeg(dir, ["-i", "in", "-map", "0:v:0", "-map", "0:a?", "-vf", [...filters, "scale=trunc(iw/2)*2:trunc(ih/2)*2"].join(","),
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-maxrate", "10M", "-bufsize", "20M", "-pix_fmt", "yuv420p", "-c:a", "aac", "-t", String(LONGEST), "out.mp4"]);
  return await output(join(dir, "out.mp4"), owner);
});
