// Exact edits: AI only turns the request into settings; ffmpeg does the editing, so nothing is redrawn.
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { LONGEST, SLOW, put, output } from "./store.js";

const FONT = process.env.FONT_FILE || "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf";
const num = (v, lo, hi, d) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : d);
const SPOTS = Object.fromEntries(["top", "center", "bottom"].flatMap((row, j) => ["left", "", "right"].map((col, i) =>
  [col ? `${row}-${col}` : row, [[0.18, 0.5, 0.82][i], [0.1, 0.5, 0.9][j]]])));
const one = (v, list) => (list.includes(v) ? v : list[0]);

export const INSTRUCTIONS = `Turn the editing request into JSON: {"ops":[...]}. Allowed ops only:
{"op":"trim","start":seconds,"end":seconds} {"op":"speed","factor":0.5-2} {"op":"mute"}
{"op":"crop","aspect":"1:1"|"9:16"|"16:9"|"4:5"} {"op":"resize","width":pixels} {"op":"rotate","degrees":90|180|270} {"op":"flip","direction":"horizontal"|"vertical"}
{"op":"color","brightness":-0.3 to 0.3,"contrast":0.5 to 1.5,"saturation":0 to 2}
{"op":"text","text":"...","position":"top-left"|"top"|"top-right"|"center-left"|"center"|"center-right"|"bottom-left"|"bottom"|"bottom-right","size":0.5 to 2}
A text op may use "x" and "y" (0 to 1, the middle of the text) instead of "position": use them for a tapped point or small moves such as "a bit higher" (change y by 0.08).
If previous steps are given, apply the request to them and return the complete updated list.
If any part of the request needs adding, removing or moving objects or anything else not listed, return {"ops":[]}.`;

// Never trust the plan: keep only known operations, with every value forced into range.
export function clean(ops, video) {
  return (Array.isArray(ops) ? ops : []).slice(0, 8).flatMap((o) => {
    switch (o?.op) {
      case "trim": { const start = num(o.start, 0, LONGEST - 0.5, 0), end = num(o.end, 0, LONGEST, LONGEST); return video && end > start ? [{ op: "trim", start, end }] : []; }
      case "speed": return video ? [{ op: "speed", factor: num(o.factor, 0.5, 2, 1) }] : [];
      case "cut": { const start = num(o.start, 0, LONGEST, 0), end = num(o.end, 0, LONGEST, 0); return video && end - start >= 0.1 ? [{ op: "cut", start, end }] : []; }
      case "mute": return video ? [{ op: "mute" }] : [];
      // A box the owner dragged: all four are parts of the whole, from 0 to 1.
      case "area": { const x = num(o.x, 0, 0.95, 0), y = num(o.y, 0, 0.95, 0), w = num(o.w, 0.05, 1 - x, 1 - x), h = num(o.h, 0.05, 1 - y, 1 - y); return [{ op: "area", x, y, w, h }]; }
      case "crop": return [{ op: "crop", aspect: one(o.aspect, ["1:1", "9:16", "16:9", "4:5"]) }];
      case "resize": return [{ op: "resize", width: Math.round(num(o.width, 64, 1920, 1080) / 2) * 2 }];
      case "rotate": return [{ op: "rotate", degrees: one(Number(o.degrees), [90, 180, 270]) }];
      case "flip": return [{ op: "flip", direction: one(o.direction, ["horizontal", "vertical"]) }];
      case "color": return [{ op: "color", brightness: num(o.brightness, -0.3, 0.3, 0), contrast: num(o.contrast, 0.5, 1.5, 1), saturation: num(o.saturation, 0, 2, 1) }];
      case "text": {
        const text = String(o.text ?? "").slice(0, 80).trim();
        const [x, y] = SPOTS[o.position] ?? SPOTS.bottom;
        return text ? [{ op: "text", text, x: num(o.x, 0, 1, x), y: num(o.y, 0, 1, y), size: num(o.size, 0.5, 2, 1) }] : [];
      }
      default: return [];
    }
  });
}

export async function run({ data, ops, video, preview, owner }) {
  const dir = await mkdtemp(join(tmpdir(), "exact-"));
  try {
    await put(join(dir, "in"), data, owner);
    const vf = [], af = [];
    let cut = [], mute = false, n = 0;
    for (const o of ops) {
      if (o.op === "trim") cut = ["-ss", String(o.start), "-t", String(o.end - o.start)];
      if (o.op === "cut") {
        const keep = `'not(between(t\\,${o.start}\\,${o.end}))'`;
        vf.push("fps=30", `select=${keep}`, "setpts=N/30/TB");
        af.push(`aselect=${keep}`, "asetpts=N/SR/TB");
      }
      if (o.op === "speed") { vf.push(`setpts=PTS/${o.factor}`); af.push(`atempo=${o.factor}`); }
      if (o.op === "mute") mute = true;
      if (o.op === "crop") { const [w, h] = o.aspect.split(":"); vf.push(`crop='min(iw,ih*${w}/${h})':'min(ih,iw*${h}/${w})'`); }
      if (o.op === "area") vf.push(`crop=iw*${o.w}:ih*${o.h}:iw*${o.x}:ih*${o.y}`);
      if (o.op === "resize") vf.push(`scale=${o.width}:-2`);
      if (o.op === "rotate") vf.push({ 90: "transpose=1", 180: "hflip,vflip", 270: "transpose=2" }[o.degrees]);
      if (o.op === "flip") vf.push(o.direction === "vertical" ? "vflip" : "hflip");
      if (o.op === "color") vf.push(`eq=brightness=${o.brightness}:contrast=${o.contrast}:saturation=${o.saturation}`);
      if (o.op === "text") {
        // The words go in a file, so they can never be read as filter settings.
        const name = `t${n++}.txt`;
        await writeFile(join(dir, name), o.text);
        const size = `min(h/14\\,w*1.6/${Math.max(o.text.length, 1)})*${o.size}`;
        vf.push(`drawtext=fontfile=${FONT}:textfile=${name}:expansion=none:fontsize=${size}:fontcolor=white:box=1:boxcolor=black@0.6:boxborderw=8:x='max(0,min(w-tw,w*${o.x}-tw/2))':y='max(0,min(h-th,h*${o.y}-th/2))'`);
      }
    }
    if (preview) vf.push("scale='min(480,iw)':-2"); // previews are free, so they stay small
    if (video) vf.push("scale=trunc(iw/2)*2:trunc(ih/2)*2");
    const out = video ? "out.mp4" : "out.png";
    const sound = mute ? ["-an"] : ["-map", "0:a?", ...(af.length ? ["-af", af.join(",")] : []), "-c:a", "aac"];
    await promisify(execFile)("ffmpeg", ["-v", "error", "-protocol_whitelist", "file", ...cut, "-i", "in", "-map", "0:v:0", ...(vf.length ? ["-vf", vf.join(",")] : []),
      ...(video ? [...sound, "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-maxrate", "10M", "-bufsize", "20M", "-pix_fmt", "yuv420p", "-t", String(LONGEST)] : ["-frames:v", "1"]), out],
      { cwd: dir, timeout: SLOW });
    const mime = video ? "video/mp4" : "image/png", made = await output(join(dir, out), owner, mime);
    return owner ? made : { mime, data: made };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
