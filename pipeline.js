// Deterministic editing: recipe + input files -> same output on the same ffmpeg build and font. No AI here.
// Use: node pipeline.js recipe.json outdir input...
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, extname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { place } from "./person.js";
import { checkLayer, renderLayer } from "./motion.js";
import "./public/track.js"; // the editor's own tracker, so both follow things the same way

const sh = promisify(execFile);
const FONT = process.env.FONT_FILE || "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf";
const sha = async (path) => { const h = createHash("sha256"); for await (const c of createReadStream(path)) h.update(c); return h.digest("hex"); };

// [allowed kinds, {setting: [min, max, default] | list of choices | "text" | "file"}]
const V = ["video", "photo"], A = ["video", "audio"], ALL = ["video", "photo", "audio"];
export const OPS = {
  trim: [A, { start: [0, 86400], end: [0.1, 86400] }],
  speed: [A, { factor: [0.5, 2] }],
  volume: [A, { level: [0, 4] }],
  mute: [["video"], {}],
  normalize: [A, {}],
  music: [A, { file: "file", level: [0, 2, 0.3] }],
  voice: [A, { file: "file", at: [0, 3600, 0], level: [0, 2, 1] }],
  fade: [A, { in: [0, 30, 0], out: [0, 30, 0] }],
  crop: [V, { aspect: ["1:1", "9:16", "16:9", "4:5"] }],
  resize: [V, { width: [64, 3840] }],
  rotate: [V, { degrees: [90, 180, 270] }],
  flip: [V, { direction: ["horizontal", "vertical"] }],
  color: [V, { brightness: [-0.3, 0.3, 0], contrast: [0.5, 1.5, 1], saturation: [0, 2, 1] }],
  blur: [V, { strength: [1, 50] }],
  sharpen: [V, { amount: [0.1, 3] }],
  text: [V, { text: "text", x: [0, 1, 0.5], y: [0, 1, 0.9], size: [0.5, 2, 1], color: "color", box: "color", font: "file?", from: [0, 86400, null], to: [0, 86400, null] }],
  fit: [V, { aspect: ["1:1", "9:16", "16:9", "4:5"], mode: ["blur", "pad", "crop"], color: "color", x: [0, 1, 0.5], y: [0, 1, 0.5] }],
  overlay: [V, { file: "file", x: [0, 1, 0.9], y: [0, 1, 0.1], width: [0.02, 1, 0.2], toX: [0, 1, null], toY: [0, 1, null] }],
  replace: [V, { file: "file", mask: "mask" }],
  behind: [V, { text: "text", mask: "mask", y: [0, 1, 0.3], size: [0.05, 0.5, 0.2] }],
  focus: [V, { mask: "mask", strength: [1, 50, 12] }],
  greenscreen: [V, { file: "file", color: ["green", "blue"] }],
  erase: [V, { x: [0, 1], y: [0, 1], width: [0.01, 1], height: [0.01, 1] }],
  zoom: [["video"], { to: [1.05, 2] }],
  layer: [V, {}],
  person: [V, { file: "file", matte: "file?", key: ["green", "blue"], x: [0, 1, 0.5], y: [0, 1, 0.95], height: [0.1, 1, 0.75], shadow: [0, 1, 0.35], blend: [0, 1, 0.3] }],
  ai: [["photo"], { prompt: "text" }],
};

// Strict: a wrong name or value stops the run. Nothing is silently changed or dropped.
export function validate(recipe, kind) {
  if (!Array.isArray(recipe?.ops) || !recipe.ops.length || recipe.ops.length > 300) throw new Error("Recipe needs 1 to 300 ops.");
  const ops = recipe.ops.map((o, i) => {
    const fail = (why) => { throw new Error(`Step ${i + 1} (${o?.op}): ${why}`); };
    if (!Object.hasOwn(OPS, o?.op)) fail("unknown operation");
    const [kinds, spec] = OPS[o.op], out = { op: o.op };
    if (!kinds.includes(kind)) fail(`does not work on ${kind}`);
    if (o.op === "layer") return checkLayer(o, fail);
    for (const k of Object.keys(o)) if (k !== "op" && !Object.hasOwn(spec, k)) fail(`unknown setting "${k}"`);
    for (const [k, rule] of Object.entries(spec)) {
      let v = o[k];
      if (rule === "color" || rule === "file?") {
        if (v === undefined) continue;
        if (typeof v !== "string" || (rule === "color" ? !(/^#[0-9a-f]{6}$/i.test(v) || (k === "box" && v === "none")) : !v.trim())) fail(`bad "${k}" (colours look like #ff6600)`);
      }
      else if (rule === "mask" && typeof v === "object" && v) {
        const b = v.box;
        if (typeof v.find === "string" && v.find.trim() && Object.keys(v).every((x) => x === "find" || x === "follow")) { out[k] = v; continue; }
        if (!Array.isArray(b) || b.length !== 4 || !b.every((n) => n >= 0 && n <= 1) || !b[2] || !b[3] || b[0] + b[2] > 1 || b[1] + b[3] > 1) fail("mask box must be [x, y, width, height] from 0 to 1");
        if (Object.keys(v).some((x) => x !== "box" && x !== "follow")) fail("unknown mask setting");
      }
      else if (rule === "mask" || rule === "text" || rule === "file") { if (typeof v !== "string" || !v.trim() || v.length > 500) fail(`"${k}" is required`); }
      else if (typeof rule[0] === "string" || k === "degrees") { if (!rule.includes(v)) fail(`"${k}" must be one of ${rule.join(", ")}`); }
      else if (v === undefined && rule[2] === null) continue;
      else { v ??= rule[2]; if (typeof v !== "number" || !(v >= rule[0] && v <= rule[1])) fail(`"${k}" must be ${rule[0]} to ${rule[1]}`); }
      out[k] = v;
    }
    return out;
  });
  const trims = ops.filter((o) => o.op === "trim");
  if (trims.length > 1 || (trims[0] && (ops[0].op !== "trim" || trims[0].end <= trims[0].start))) throw new Error("Use one trim, first, with end after start.");
  if (ops.some((o, i) => o.op === "ai" && i)) throw new Error("An ai step must be first.");
  return ops;
}

// Generative AI is not repeatable, so each answer is saved and reused: paid once, then identical.
async function aiEdit(source, prompt, base) {
  const model = process.env.GEMINI_IMAGE_MODEL || "gemini-3.1-flash-lite-image";
  const saved = join(resolve(base), ".ai-cache", createHash("sha256").update(JSON.stringify([await sha(source), prompt, model])).digest("hex") + ".img");
  if (await readFile(saved).then(() => true, () => false)) return saved;
  if (!process.env.GEMINI_API_KEY) throw new Error("GEMINI_API_KEY is needed for a new ai step.");
  const data = (await readFile(source)).toString("base64"), mime = /png$/i.test(source) ? "image/png" : /webp$/i.test(source) ? "image/webp" : "image/jpeg";
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY },
    body: JSON.stringify({ contents: [{ parts: [{ inline_data: { mime_type: mime, data } }, { text: prompt }] }] }), signal: AbortSignal.timeout(180_000),
  });
  const part = res.ok && (await res.json()).candidates?.[0]?.content?.parts?.find((p) => p.inlineData);
  if (!part) throw new Error(`AI edit failed (${res.status}).`);
  await mkdir(dirname(saved), { recursive: true });
  await writeFile(saved, Buffer.from(part.inlineData.data, "base64"));
  return saved;
}

export async function probe(path) {
  const { stdout } = await sh("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", path]);
  const { streams, format } = JSON.parse(stdout);
  const v = streams.find((s) => s.codec_type === "video" && !s.disposition?.attached_pic);
  const audio = streams.some((s) => s.codec_type === "audio");
  const kind = !v ? (audio ? "audio" : null) : /image2|_pipe/.test(format.format_name) ? "photo" : "video";
  if (!kind) throw new Error("No picture or sound found.");
  const turned = Math.abs(v?.side_data_list?.find((d) => d.rotation)?.rotation ?? 0) % 180 === 90;
  return { kind, audio, duration: Number(format.duration) || 0, width: turned ? v.height : v?.width, height: turned ? v.width : v?.height };
}

// A box mask, still or following what is inside it. Returns a file in dir.
export async function boxMask({ box, follow }, { source, info, seek, w, h, dir, name }) {
  const W = 320, H = Math.max(64, Math.round((W * h) / w)), [bx, by, bw, bh] = [box[0] * W, box[1] * H, box[2] * W, box[3] * H].map(Math.round);
  const draw = (dx, dy) => { const g = Buffer.alloc(W * H); for (let y = Math.max(0, by + dy); y < Math.min(H, by + bh + dy); y++) g.fill(255, y * W + Math.max(0, bx + dx), y * W + Math.min(W, bx + bw + dx)); return g; };
  if (!follow) { const out = join(dir, `${name}.pgm`); await writeFile(out, Buffer.concat([Buffer.from(`P5\n${W} ${H}\n255\n`), draw(0, 0)])); return out; }
  const path = await trackPath(box, { source, info, seek, W, H, dir, name });
  const matte = join(dir, `${name}.raw`), out = join(dir, `${name}.mkv`);
  await writeFile(matte, Buffer.concat(path.map(([dx, dy]) => draw(Math.round(dx * W), Math.round(dy * H)))));
  await sh("ffmpeg", ["-v", "error", "-f", "rawvideo", "-pix_fmt", "gray", "-s", `${W}x${H}`, "-r", "30", "-i", matte, "-c:v", "ffv1", "-fflags", "+bitexact", out]);
  return out;
}

async function trackPath(box, { source, info, seek, W, H, dir, name }) {
  const [bx, by, bw, bh] = [box[0] * W, box[1] * H, box[2] * W, box[3] * H].map(Math.round);
  if (info.kind !== "video" || info.duration > 120) throw new Error("Follow works on videos up to 120 seconds.");
  const frames = join(dir, `${name}.in`);
  await sh("ffmpeg", ["-v", "error", ...seek, "-i", source, "-map", "0:v:0", "-vf", `fps=30,scale=${W}:${H},format=gray`, "-f", "rawvideo", frames]);
  const all = await readFile(frames), t = globalThis.tracker, moves = [];
  let at, start, template;
  for (let i = 0; i + W * H <= all.length; i += W * H) {
    const g = all.subarray(i, i + W * H);
    if (!template) {
      start = at = t.best(g, W, H, { x: bx, y: by, w: bw, h: bh });
      if (at.spread < 6) throw new Error("Too plain to follow. Draw the box around something with more detail.");
      template = t.patch(g, W, at.x, at.y);
    } else at = t.find(g, W, H, template, at.x, at.y);
    if (at.score > 30) throw new Error(`Lost the object at ${(i / (W * H) / 30).toFixed(1)}s.`);
    moves.push([(at.x - start.x) / W, (at.y - start.y) / H]);
  }
  return moves;
}

// The box around the white part of a mask.
async function boundsOf(file) {
  const W = 320, H = 320, { stdout } = await sh("ffmpeg", ["-v", "error", "-i", file, "-vf", `scale=${W}:${H},format=gray`, "-frames:v", "1", "-f", "rawvideo", "-"], { encoding: "buffer" });
  let l = W, t = H, r = -1, b = -1;
  stdout.forEach((v, i) => { if (v > 128) { const x = i % W, y = Math.floor(i / W); l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y); } });
  if (r < 0) throw new Error("The object was not found.");
  return [l / W, t / H, (r - l + 1) / W, (b - t + 1) / H];
}

// Turns checked ops into ffmpeg arguments, tracking the size and length the result must have.
export async function compile(ops, info, dir, base, source) {
  const { kind } = info, even = (n) => (kind === "video" ? Math.max(2, Math.floor(n / 2) * 2) : Math.max(1, Math.round(n)));
  let { width: w, height: h, duration: d, audio } = info, seek = [], n = 0;
  const inputs = [], graph = [], vf = [], af = [], fades = [];
  let pic = "0:v:0", music, voice;
  const flush = () => { if (vf.length) { graph.push(`[${pic}]${vf.splice(0).join(",")}[v${++n}]`); pic = `v${n}`; } };
  const addInput = (file, pre = []) => { inputs.push([...pre, "-i", resolve(base, file)]); return inputs.length; };
  if (kind === "photo") vf.push("format=rgba");
  if (kind === "video") vf.push(`crop=${(w = even(w))}:${(h = even(h))}:0:0`);
  const next = () => `v${++n}`;
  const over = (a, b, at = "0:0") => { const l = next(); graph.push(`[${a}][${b}]overlay=${at}:format=auto[${l}]`); return l; };
  const split = () => { flush(); const a = next(), b = next(); graph.push(`[${pic}]split[${a}][${b}]`); return [a, b]; };
  const fit = (i) => { const l = next(); graph.push(`[${i}:v]scale=${w}:${h},format=rgba[${l}]`); return l; };
  // A mask is white where the subject or area is. It must have the frame's shape.
  const cutout = async (from, wanted) => {
    let file = wanted;
    const made = typeof wanted !== "string";
    if (made) {
      const before = ops.slice(0, ops.findIndex((o) => o.mask === wanted));
      if (wanted.follow && (ops.some((o) => o.op === "speed") || before.some((o) => ["crop", "rotate", "flip", "zoom", "fit"].includes(o.op)))) throw new Error("A following mask needs no speed step, and no crop, rotate, flip or zoom before it.");
      let spec = wanted;
      if (wanted.find) {
        const frame = join(dir, `f${++n}.png`);
        await sh("ffmpeg", ["-v", "error", ...seek, "-i", source, "-frames:v", "1", "-fflags", "+bitexact", frame]);
        file = await aiEdit(frame, `Return only a black and white mask of this picture, same framing and shape: pure white on ${wanted.find}, pure black everywhere else.`, base);
        if (kind === "video" && !wanted.follow) throw new Error('A found object in a video needs "follow": true.');
        if (wanted.follow) spec = { box: await boundsOf(file), follow: true };
      }
      if (spec.box) file = await boxMask(spec, { source, info, seek, w, h, dir, name: `b${++n}` });
    }
    const m = await probe(resolve(base, file));
    if (!m.width || !made && Math.abs(m.width / m.height / (w / h) - 1) > 0.01) throw new Error("Mask shape does not match the picture at this step.");
    if (m.kind === "video" && ops.some((o) => o.op === "speed")) throw new Error("Speed cannot be combined with a video mask.");
    const i = addInput(file, m.kind === "video" && !made ? seek : []), g = next(), l = next();
    graph.push(`[${i}:v]scale=${w}:${h},format=gray,lut=y='clip((val-64)*2,0,255)'[${g}]`, `[${from}][${g}]alphamerge[${l}]`);
    return l;
  };
  const words = async (text) => { const name = `t${++n}.txt`; await writeFile(join(dir, name), text); return `drawtext=fontfile=${FONT}:textfile=${name}:expansion=none`; };
  for (const o of ops) {
    if (o.op === "replace") { flush(); const top = await cutout(fit(addInput(o.file)), o.mask); pic = over(pic, top); }
    if (o.op === "focus") { const [a, b] = split(), soft = next(); graph.push(`[${a}]gblur=sigma=${o.strength}[${soft}]`); pic = over(soft, await cutout(b, o.mask)); }
    if (o.op === "behind") { const [a, b] = split(), t = next(); graph.push(`[${a}]${await words(o.text)}:fontsize=${Math.round(h * o.size)}:fontcolor=white:x=(w-tw)/2:y=h*${o.y}-th/2[${t}]`); pic = over(t, await cutout(b, o.mask)); }
    if (o.op === "greenscreen") {
      const [a, b] = split(), back = over(a, fit(addInput(o.file))), k = next();
      graph.push(`[${b}]format=rgba,chromakey=${o.color === "green" ? "0x00FF00" : "0x0000FF"}:0.15:0.05[${k}]`);
      pic = over(back, k);
    }
    if (o.op === "erase") {
      const x = Math.max(1, Math.round(o.x * w)), y = Math.max(1, Math.round(o.y * h));
      const bw = Math.min(Math.round(o.width * w), w - x - 1), bh = Math.min(Math.round(o.height * h), h - y - 1);
      if (bw < 1 || bh < 1) throw new Error("Erase box is outside the picture.");
      vf.push(`delogo=x=${x}:y=${y}:w=${bw}:h=${bh}`);
    }
    if (o.op === "zoom") { const z = `(1+${(o.to - 1).toFixed(4)}*min(t/${d.toFixed(3)}\\,1))`; vf.push(`scale=w='trunc(${w}*${z}/2)*2':h='trunc(${h}*${z}/2)*2':eval=frame`, `crop=${w}:${h}`, "setsar=1"); }
    if (o.op === "layer") {
      flush();
      let path;
      if (o.follow) {
        const before = ops.slice(0, ops.indexOf(o));
        if (ops.some((x) => x.op === "speed") || before.some((x) => ["crop", "rotate", "flip", "zoom", "fit"].includes(x.op))) throw new Error("Following needs no speed step, and no crop, rotate, flip or zoom before it.");
        path = await trackPath(o.follow.box, { source, info, seek, W: 320, H: Math.max(64, Math.round((320 * h) / w)), dir, name: `p${++n}` });
      }
      const made = join(dir, `l${++n}.${kind === "video" ? "mkv" : "png"}`);
      await renderLayer(o, { w, h, duration: kind === "video" ? d : 0, still: kind !== "video", file: o.file && resolve(base, o.file), out: made, path });
      pic = over(pic, fit(addInput(made)));
    }
    if (o.op === "person") {
      flush();
      const file = resolve(base, o.file), matte = o.matte && resolve(base, o.matte), size = await probe(file), still = size.kind === "photo";
      const i = addInput(o.file), m = matte ? addInput(o.matte) : 0, out = next();
      graph.push(...(await place(o, { i, m, file, matte, size, scene: source, sceneSeek: seek, pic, W: w, H: h, still, out })));
      pic = out;
    }
    if (o.op === "trim") { if (o.start >= d) throw new Error("Trim starts after the end."); d = Math.min(o.end, d) - o.start; seek = ["-ss", `${o.start}`, "-t", `${d}`]; }
    if (o.op === "speed") { d /= o.factor; if (kind === "video") vf.push(`setpts=PTS/${o.factor}`); af.push(`atempo=${o.factor}`); }
    if (o.op === "volume") af.push(`volume=${o.level}`);
    if (o.op === "mute") audio = false;
    if (o.op === "normalize") af.push("loudnorm=I=-16:TP=-1.5:LRA=11", "aresample=48000");
    if (o.op === "music") { if (music) throw new Error("Only one music step."); music = { i: addInput(o.file, ["-stream_loop", "-1"]), level: o.level }; }
    if (o.op === "voice") { if (voice) throw new Error("Only one voice step."); voice = { i: addInput(o.file), at: o.at, level: o.level }; }
    if (o.op === "fade") fades.push(o);
    if (o.op === "crop") { const [a, b] = o.aspect.split(":").map(Number); const cw = even(Math.floor(Math.min(w, (h * a) / b))), ch = even(Math.floor(Math.min(h, (w * b) / a))); vf.push(`crop=${(w = cw)}:${(h = ch)}`); }
    if (o.op === "resize") { h = even((h * o.width) / w); w = even(o.width); vf.push(`scale=${w}:${h}`, "setsar=1"); }
    if (o.op === "rotate") { vf.push({ 90: "transpose=1", 180: "hflip,vflip", 270: "transpose=2" }[o.degrees]); if (o.degrees !== 180) [w, h] = [h, w]; }
    if (o.op === "flip") vf.push(o.direction === "vertical" ? "vflip" : "hflip");
    if (o.op === "color") vf.push(`eq=brightness=${o.brightness}:contrast=${o.contrast}:saturation=${o.saturation}`);
    if (o.op === "blur") vf.push(`gblur=sigma=${o.strength}`);
    if (o.op === "sharpen") vf.push(`unsharp=5:5:${o.amount}`);
    if (o.op === "text") {
      if ((o.from ?? o.to) !== undefined && kind !== "video") throw new Error("Text timing needs a video.");
      if ((o.to ?? Infinity) <= (o.from ?? 0)) throw new Error("Text must end after it starts.");
      const when = (o.from ?? o.to) === undefined ? "" : `:enable='between(t,${o.from ?? 0},${o.to ?? d})'`;
      let draw = await words(o.text);
      if (o.font) { const f = `f${++n}.ttf`; await copyFile(resolve(base, o.font), join(dir, f)); draw = draw.replace(`fontfile=${FONT}`, `fontfile=${f}`); }
      vf.push(`${draw}:fontsize=${Math.max(8, Math.floor(Math.min(h / 14, (w * 1.6) / Math.max(...o.text.split("\n").map((l) => l.length))) * o.size))}:fontcolor=${(o.color ?? "#ffffff").replace("#", "0x")}:${o.box === "none" ? "box=0" : `box=1:boxcolor=${o.box?.replace("#", "0x") ?? "black@0.6"}:boxborderw=12`}:x='max(0,min(w-tw,w*${o.x}-tw/2))':y='max(0,min(h-th,h*${o.y}-th/2))'${when}`);
    }
    if (o.op === "fit") {
      const [W, H] = SIZES[o.aspect], colour = (o.color ?? "#000000").replace("#", "0x");
      flush();
      if (o.mode === "blur") {
        const [a, b] = split(), bg = next(), fg = next();
        graph.push(`[${a}]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},gblur=sigma=25[${bg}]`, `[${b}]scale=${W}:${H}:force_original_aspect_ratio=decrease[${fg}]`);
        pic = over(bg, fg, "(W-w)/2:(H-h)/2");
      } else vf.push(o.mode === "pad" ? `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=${colour}`
        : `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H}:(iw-ow)*${o.x}:(ih-oh)*${o.y}`);
      vf.push("setsar=1");
      [w, h] = [W, H];
    }
    if (o.op === "overlay") {
      flush();
      const moving = o.toX !== undefined || o.toY !== undefined;
      if (moving && kind !== "video") throw new Error("Motion needs a video.");
      const path = (from, to = from, room = "W-w") => (to === from ? `(${room})*${from}` : `(${room})*(${from}+(${to - from})*min(t/${d.toFixed(3)}\\,1))`);
      const i = addInput(o.file);
      graph.push(`[${i}:v]scale=${Math.max(2, Math.round(w * o.width))}:-1[o${i}]`, `[${pic}][o${i}]overlay=x='${path(o.x, o.toX)}':y='${path(o.y, o.toY, "H-h")}':format=auto[v${++n}]`);
      pic = `v${n}`;
    }
  }
  // Fades go last, so they cover text, logos and music and use the final length.
  const sound = audio || Boolean(music || voice);
  for (const f of fades) {
    if (f.in + f.out > d) throw new Error("Fades are longer than the clip.");
    for (const [type, len, at] of [["in", f.in, 0], ["out", f.out, d - f.out]]) {
      if (!len) continue;
      if (kind === "video") vf.push(`fade=t=${type}:st=${at.toFixed(3)}:d=${len}`);
    }
  }
  flush();
  const afade = fades.flatMap((f) => [f.in && `afade=t=in:d=${f.in}`, f.out && `afade=t=out:st=${(d - f.out).toFixed(3)}:d=${f.out}`].filter(Boolean));
  let snd;
  if (sound) {
    if (audio) graph.push(`[0:a:0]${[...af, "aresample=48000"].join(",")}[a0]`);
    if (music) graph.push(`[${music.i}:a:0]volume=${music.level},aresample=48000,atrim=duration=${d.toFixed(3)}[m]`);
    let bed = music && "[m]";
    if (voice) {
      graph.push(`[${voice.i}:a:0]volume=${voice.level},aresample=48000,adelay=${Math.round(voice.at * 1000)}:all=1,apad,atrim=duration=${d.toFixed(3)}${music ? ",asplit[vo][key]" : "[vo]"}`);
      if (music) { graph.push("[m][key]sidechaincompress=threshold=0.02:ratio=8:attack=20:release=300[duck]"); bed = "[duck]"; } // music drops under speech
    }
    const parts = [audio && "[a0]", bed, voice && "[vo]"].filter(Boolean);
    const src = parts.length > 1 ? `${parts.join("")}amix=inputs=${parts.length}:duration=${audio ? "first" : "longest"}:normalize=0,` : parts[0];
    graph.push(`${src}${afade.join(",") || "anull"}[aout]`);
    snd = "aout";
  }
  const ext = { video: "mp4", photo: "png", audio: "m4a" }[kind];
  const map = [
    ...(kind === "audio" ? [] : ["-map", pic.includes(":") ? pic : `[${pic}]`]),
    ...(snd ? ["-map", `[${snd}]`, "-c:a", "aac", "-b:a", "192k"] : []),
    ...(kind === "video" ? ["-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p"] : kind === "photo" ? ["-frames:v", "1"] : []),
    ...(kind === "photo" ? [] : ["-t", d.toFixed(3)]),
  ];
  return { seek, inputs, graph, map, ext, expect: { width: w, height: h, duration: d, audio: sound } };
}

const SIZES = { "1:1": [1080, 1080], "9:16": [1080, 1920], "16:9": [1920, 1080], "4:5": [1080, 1350] };

// Product photos become one video: whole photo on a blurred backdrop, slow push-in, cross-fades.
export async function slides(files, { seconds = 3, aspect = "9:16" } = {}, out) {
  if (files.length < 1 || files.length > 20 || !(seconds >= 1 && seconds <= 10) || !SIZES[aspect]) throw new Error("Slides take 1 to 20 photos, 1 to 10 seconds each, and a known shape.");
  const [W, H] = SIZES[aspect], X = 0.5, graph = [];
  files.forEach((_, i) => {
    const z = `(1+0.08*t/${seconds})`;
    graph.push(`[${i}:v]split[a${i}][b${i}]`, `[a${i}]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},gblur=sigma=25[c${i}]`, `[b${i}]scale=${W}:${H}:force_original_aspect_ratio=decrease[d${i}]`,
      `[c${i}][d${i}]overlay=(W-w)/2:(H-h)/2,scale=w='trunc(${W}*${z}/2)*2':h='trunc(${H}*${z}/2)*2':eval=frame,crop=${W}:${H},format=yuv420p,setsar=1,settb=AVTB[s${i}]`);
  });
  let last = "s0";
  for (let i = 1; i < files.length; i++) { graph.push(`[${last}][s${i}]xfade=transition=fade:duration=${X}:offset=${i * (seconds - X)}[x${i}]`); last = `x${i}`; }
  await sh("ffmpeg", ["-v", "error", "-y", "-filter_complex_threads", "1", ...files.flatMap((f) => ["-loop", "1", "-framerate", "30", "-t", `${seconds}`, "-i", resolve(f)]),
    "-filter_complex", graph.join(";"), "-map", `[${last}]`, "-c:v", "libx264", "-crf", "16", "-threads", "1", "-fflags", "+bitexact", "-flags:v", "+bitexact", "-map_metadata", "-1", out], { timeout: 3_600_000 });
  return out;
}

// One recipe to every requested file and size. Failures are listed, not hidden.
export async function make(recipe, inputs, outdir, base = ".") {
  const done = [], failed = [], dir = await mkdtemp(join(tmpdir(), "make-"));
  try {
    for (const size of recipe.sizes ?? [null]) {
      const tag = size?.replace(":", "x"), where = tag ? join(outdir, tag) : outdir;
      let ops = recipe.ops ?? [], list = inputs;
      try {
        if (size && !SIZES[size]) throw new Error("Unknown size.");
        if (recipe.slides) {
          await mkdir(where, { recursive: true });
          const film = await slides(inputs, { ...recipe.slides, ...(size && { aspect: size }) }, resolve(ops.length ? dir : where, "slideshow.mp4"));
          if (!ops.length) { done.push(film); continue; }
          list = [film];
        } else if (size) { // reframe before words and logos, so they are placed on the final shape
          const i = ops.findIndex((o) => o.op === "person" || o.op === "text" || o.op === "overlay" || (o.op === "layer" && !o.follow));
          ops = ops.toSpliced(i < 0 ? ops.length : i, 0, { op: "fit", aspect: size, mode: recipe.reframe ?? "blur" });
        }
      } catch (e) { failed.push([size, e.message]); continue; }
      for (const input of list) {
        try { done.push((await run({ ops }, input, where, base)).out); }
        catch (e) { failed.push([`${input} ${size ?? ""}`, e.message]); }
      }
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
  return { done, failed };
}

export async function run(recipe, input, outdir, base = ".") {
  const original = resolve(input), ops = validate(recipe, (await probe(original)).kind);
  const source = ops[0].op === "ai" ? await aiEdit(original, ops[0].prompt, base) : original, info = await probe(source);
  const dir = await mkdtemp(join(tmpdir(), "pipe-"));
  try {
    const c = await compile(ops, info, dir, base, source);
    await mkdir(outdir, { recursive: true });
    const out = resolve(outdir, `${basename(original, extname(original))}.edited.${c.ext}`);
    if (out === original) throw new Error("Output would overwrite the input.");
    const exact = ["-fflags", "+bitexact", "-flags:v", "+bitexact", "-flags:a", "+bitexact", "-map_metadata", "-1", "-threads", "1"];
    await sh("ffmpeg", ["-v", "error", "-nostdin", "-y", "-filter_complex_threads", "1", "-filter_threads", "1", ...c.seek, "-i", source, ...c.inputs.flat(),
      ...(c.graph.length ? ["-filter_complex", c.graph.join(";")] : []), ...c.map, ...exact, out], { cwd: dir, timeout: 3_600_000 });
    const got = await probe(out), want = c.expect;
    const bad = (info.kind !== "audio" && (got.width !== want.width || got.height !== want.height)) || got.audio !== want.audio
      || (info.kind !== "photo" && Math.abs(got.duration - want.duration) > 0.25);
    if (bad) { await rm(out, { force: true }); throw new Error(`Check failed: wanted ${JSON.stringify(want)}, got ${JSON.stringify(got)}`); }
    const assets = await Promise.all(ops.flatMap((o) => [o.file, o.matte, o.mask, o.font].filter((f) => typeof f === "string")).map((f) => sha(resolve(base, f))));
    const manifest = { input: await sha(original), edited: await sha(source), assets, font: ops.some((o) => o.op === "text" || o.op === "behind") ? await sha(FONT) : null,
      ffmpeg: (await sh("ffmpeg", ["-version"])).stdout.split("\n")[0], ops, output: await sha(out), result: got };
    await writeFile(`${out}.json`, JSON.stringify(manifest, null, 2));
    return { out, manifest };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [file, outdir, ...inputs] = process.argv.slice(2);
  if (!inputs.length) { console.error("Use: node pipeline.js recipe.json outdir input..."); process.exit(2); }
  const recipe = JSON.parse(await readFile(file, "utf8"));
  const { done, failed } = await make(recipe, inputs, outdir, dirname(resolve(file)));
  for (const out of done) console.log("OK  ", out);
  for (const [what, why] of failed) { console.error("FAIL", what, why); process.exitCode = 1; }
}
