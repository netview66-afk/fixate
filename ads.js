// Ad extras built on pipeline.js. Use: node ads.js recipe.json outdir input... (add "rows": "products.csv" for versions)
import { execFile } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, extname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import qrcode from "qrcode-generator";
import { make, probe, run } from "./pipeline.js";

const sh = promisify(execFile);
const ff = (args) => sh("ffmpeg", ["-v", "error", "-y", ...args], { timeout: 3_600_000 });
const fixed = ["-fflags", "+bitexact", "-flags:v", "+bitexact", "-flags:a", "+bitexact", "-map_metadata", "-1", "-threads", "1"];

// Joins clips at the first clip's size. Silent clips get silence, so sound stays in step.
export async function join_(files, out, transition = "fade") {
  if (!["fade", "fadeblack", "slideleft"].includes(transition)) throw new Error("Unknown transition.");
  const info = await Promise.all(files.map(probe)), { width: W, height: H } = info[0], X = 0.4, graph = [];
  if (info.some((i) => i.kind !== "video" || i.duration < 1)) throw new Error("Join takes videos of at least 1 second.");
  info.forEach((c, i) => graph.push(`[${i}:v]scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2,fps=30,format=yuv420p,setsar=1,settb=AVTB[v${i}]`,
    `${c.audio ? `[${i}:a]aresample=48000,aformat=channel_layouts=stereo,apad` : "anullsrc=r=48000:cl=stereo"},atrim=duration=${c.duration}[a${i}]`));
  let v = "v0", a = "a0", at = 0;
  for (let i = 1; i < files.length; i++) {
    at += info[i - 1].duration - X;
    graph.push(`[${v}][v${i}]xfade=transition=${transition}:duration=${X}:offset=${at.toFixed(3)}[x${i}]`, `[${a}][a${i}]acrossfade=d=${X}[y${i}]`);
    [v, a] = [`x${i}`, `y${i}`];
  }
  await ff([...files.flatMap((f) => ["-i", resolve(f)]), "-filter_complex", graph.join(";"), "-map", `[${v}]`, "-map", `[${a}]`, "-c:v", "libx264", "-crf", "18", "-c:a", "aac", ...fixed, resolve(out)]);
  return out;
}

export function captions(srt) {
  const time = (t) => { const [h, m, s] = t.trim().replace(",", ".").split(":").map(Number); return h * 3600 + m * 60 + s; };
  return srt.replace(/\r/g, "").trim().split(/\n\n+/).map((block) => {
    const lines = block.split("\n"), i = lines.findIndex((l) => l.includes("-->"));
    if (i < 0) throw new Error("Bad caption file.");
    const [from, to] = lines[i].split("-->").map(time);
    const text = lines.slice(i + 1).join(" ").replace(/(.{1,28})(\s+|$)/g, "$1\n").trim();
    return { op: "text", text, from, to, y: 0.72, size: 0.8 };
  });
}

function csv(text) {
  const rows = [[""]];
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i], row = rows.at(-1);
    if (c === '"') { if (quoted && text[i + 1] === '"') { row[row.length - 1] += '"'; i++; } else quoted = !quoted; }
    else if (c === "," && !quoted) row.push("");
    else if (c === "\n" && !quoted) rows.push([""]);
    else if (c !== "\r") row[row.length - 1] += c;
  }
  const [head, ...body] = rows.filter((r) => r.some(Boolean));
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim().replace("\ufeff", ""), r[i] ?? ""])));
}
const fill = (value, row) => JSON.parse(JSON.stringify(value), (_, v) => (typeof v === "string" ? v.replace(/\{(\w+)\}/g, (_, k) => { if (!Object.hasOwn(row, k)) throw new Error(`The sheet has no "${k}" column.`); return row[k]; }) : v));

async function qrFile(text, path) {
  const qr = qrcode(0, "M");
  qr.addData(text); qr.make();
  const n = qr.getModuleCount() + 8, C = 12, S = n * C, px = Buffer.alloc(S * S, 255);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const r = Math.floor(y / C) - 4, c = Math.floor(x / C) - 4; if (r >= 0 && c >= 0 && r < n - 8 && c < n - 8 && qr.isDark(r, c)) px[y * S + x] = 0; }
  await writeFile(path, Buffer.concat([Buffer.from(`P5\n${S} ${S}\n255\n`), px]));
  return path;
}

// Turns ad steps into ordinary pipeline steps, adding the brand's look.
async function expand(ops, brand, base, dir) {
  const look = { ...(brand.color && { color: brand.color }), ...(brand.box && { box: brand.box }), ...(brand.font && { font: brand.font }) };
  const out = [];
  for (const [i, o] of ops.entries()) {
    if (o.op === "captions") out.push(...captions(await readFile(resolve(base, o.file), "utf8")).map((c) => ({ ...look, ...c })));
    else if (o.op === "price") {
      if (o.old) out.push({ ...look, op: "text", text: [...o.old].map((c) => `${c}\u0336`).join(""), y: (o.y ?? 0.7) - 0.09, x: o.x ?? 0.5, size: 0.7 });
      out.push({ ...look, op: "text", text: o.now, y: o.y ?? 0.7, x: o.x ?? 0.5, size: 1.5 });
    } else if (o.op === "qr") out.push({ op: "overlay", file: await qrFile(o.text, join(dir, `q${i}.pgm`)), x: o.x ?? 0.9, y: o.y ?? 0.75, width: o.width ?? 0.22 });
    else out.push(o.op === "text" ? { ...look, ...o } : o);
  }
  if (brand.logo) out.push({ op: "overlay", file: brand.logo, x: 0.05, y: 0.04, width: 0.18 });
  return out;
}

async function endCard(video, card, brand, base, dir) {
  const { width: W, height: H } = await probe(video), blank = join(dir, "card.png");
  await ff(["-f", "lavfi", "-i", `color=c=${(card.background ?? "#111111").replace("#", "0x")}:s=${W}x${H}`, "-frames:v", "1", blank]);
  const ops = await expand([{ op: "text", text: card.text, y: 0.35, size: 1.4, box: "none" }, ...(card.qr ? [{ op: "qr", text: card.qr, x: 0.5, y: 0.7, width: 0.4 }] : [])], brand, base, dir);
  const { out } = await run({ ops }, blank, join(dir, "c"), base), clip = join(dir, "card.mp4"), joined = join(dir, "joined.mp4");
  await ff(["-loop", "1", "-framerate", "30", "-i", out, "-t", `${card.seconds ?? 3}`, "-pix_fmt", "yuv420p", ...fixed, clip]);
  await join_([video, clip], joined);
  await copyFile(joined, video);
}

// JPG or GIF, and a size limit that is checked rather than assumed.
export async function exportAs(path, { format, maxMB } = {}) {
  const { kind, duration } = await probe(path), stem = path.slice(0, -extname(path).length);
  let out = path;
  if (format === "jpg" && kind === "photo") await ff(["-i", path, "-q:v", "3", (out = `${stem}.jpg`)]);
  else if (format === "gif" && kind === "video") await ff(["-i", path, "-vf", "fps=12,scale=480:-2,split[a][b];[a]palettegen[p];[b][p]paletteuse", (out = `${stem}.gif`)]);
  else if (format) throw new Error(`${format} does not suit a ${kind}.`);
  if (!maxMB || (await stat(out)).size <= maxMB * 1e6) return out;
  const small = `${stem}.small${extname(out)}`;
  if (extname(out) === ".mp4") {
    const rate = Math.floor((maxMB * 8e6 * 0.9) / duration - 128_000);
    if (rate < 100_000) throw new Error("Too long to fit that size.");
    await ff(["-i", out, "-c:v", "libx264", "-b:v", `${rate}`, "-maxrate", `${rate}`, "-bufsize", `${rate}`, "-c:a", "aac", "-b:a", "128k", ...fixed, small]);
  } else if (extname(out) === ".jpg") await ff(["-i", out, "-q:v", "12", small]);
  if ((await stat(small).catch(() => ({ size: Infinity }))).size > maxMB * 1e6) throw new Error(`Could not get ${basename(out)} under ${maxMB} MB.`);
  return small;
}

export async function ads(recipe, inputs, outdir, base = ".") {
  const dir = await mkdtemp(join(tmpdir(), "ads-")), done = [], failed = [], warnings = [];
  try {
    const rows = recipe.rows ? csv(await readFile(resolve(base, recipe.rows), "utf8")) : [null];
    for (const [n, row] of rows.entries()) {
      try {
        const r = row ? fill({ ...recipe, rows: undefined }, row) : recipe, brand = r.brand ?? {};
        const where = row ? join(outdir, `row${n + 1}`) : outdir;
        let list = row?.input ? [resolve(base, row.input)] : inputs;
        const ops = await expand(r.ops ?? [], brand, base, dir);
        if (r.sizes?.includes("9:16") && ops.some((o) => o.op === "text" && ((o.y ?? 0.9) > 0.8 || (o.x ?? 0.5) > 0.85))) warnings.push("9:16: some words sit where app buttons may cover them.");
        if (r.join) { await mkdir(where, { recursive: true }); list = [await join_(list, join(ops.length || r.sizes ? dir : where, "joined.mp4"), r.join.transition)]; }
        const result = r.join && !ops.length && !r.sizes ? { done: list, failed: [] } : await make({ ...r, ops }, list, where, base);
        failed.push(...result.failed);
        for (const file of result.done) {
          try {
            if (r.endcard && (await probe(file)).kind === "video") await endCard(file, r.endcard, brand, base, dir);
            done.push(await exportAs(file, r.export));
          } catch (e) { failed.push([file, e.message]); }
        }
      } catch (e) { failed.push([row ? `row ${n + 1}` : "recipe", e.message]); }
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
  return { done, failed, warnings: [...new Set(warnings)] };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [file, outdir, ...inputs] = process.argv.slice(2);
  if (!outdir) { console.error("Use: node ads.js recipe.json outdir input..."); process.exit(2); }
  const { done, failed, warnings } = await ads(JSON.parse(await readFile(file, "utf8")), inputs, outdir, dirname(resolve(file)));
  for (const f of done) console.log("OK  ", f);
  for (const w of warnings) console.log("WARN", w);
  for (const [what, why] of failed) { console.error("FAIL", what, why); process.exitCode = 1; }
}
