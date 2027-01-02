// The typed box for the pipeline: AI writes a recipe once, the person checks it, the server runs it.
import express from "express";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { requireUser } from "./accounts.js";
import { ads } from "./ads.js";
import { OPS, probe } from "./pipeline.js";

const MEDIA = /\.(mp4|mov|webm|jpe?g|png|webp|mp3|wav|m4a)$/;
const hex = (v) => v === undefined || /^#[0-9a-f]{6}$/i.test(v);
const TOP = ["ops", "sizes", "reframe", "slides", "join", "brand", "endcard", "export"];

// Never trust a recipe from the browser or the AI: free steps only, and only the uploaded files.
export function safe(recipe, names) {
  const no = (why) => { throw new Error(why); };
  if (!recipe || Object.keys(recipe).some((k) => !TOP.includes(k))) no("The recipe has a part that is not allowed here.");
  if (!Array.isArray(recipe.ops ?? []) || (recipe.ops ?? []).length > 30) no("Use at most 30 steps.");
  if (recipe.sizes && !(Array.isArray(recipe.sizes) && recipe.sizes.length <= 4 && new Set(recipe.sizes).size === recipe.sizes.length && recipe.sizes.every((s) => ["1:1", "9:16", "16:9", "4:5"].includes(s)))) no("Unknown size.");
  if (recipe.reframe && !["blur", "pad", "crop"].includes(recipe.reframe)) no("Unknown reframe.");
  const card = recipe.endcard;
  if (card && !(typeof card.text === "string" && hex(card.background) && (card.seconds === undefined || (typeof card.seconds === "number" && card.seconds >= 1 && card.seconds <= 10)))) no("Bad end card.");
  for (const o of recipe.ops ?? []) {
    const extra = ["captions", "price", "qr"].includes(o?.op);
    if (o?.op === "ai" || o?.mask?.find !== undefined) no("Paid AI steps are not available on this page.");
    if (!extra && !Object.hasOwn(OPS, o?.op)) no("Unknown step.");
  }
  (function walk(v, op) {
    if (!v || typeof v !== "object") return;
    for (const [k, x] of Object.entries(v)) {
      if (["file", "matte", "font", "logo", "mask"].includes(k) && typeof x !== "object") {
        const kind = k === "font" ? /\.ttf$/ : op === "captions" ? /\.srt$/ : MEDIA;
        if (!names.includes(x) || !kind.test(x)) no(`Upload the file "${String(x).slice(0, 60)}" first.`);
      } else walk(x, v.op ?? op);
    }
  })(recipe);
  return recipe;
}

// Content must match a media type, so a playlist in disguise can never make ffmpeg read server files.
const looksRight = (name, b) => !MEDIA.test(name) || [b.subarray(0, 3).toString("hex") === "ffd8ff", b.subarray(0, 4).toString("hex") === "89504e47",
  b.subarray(0, 4).toString() === "RIFF", b.subarray(4, 8).toString() === "ftyp", b.subarray(0, 4).toString("hex") === "1a45dfa3", b.subarray(0, 3).toString() === "ID3", b[0] === 0xff && (b[1] & 0xe0) === 0xe0].some(Boolean);

const PLANNER = `Write an ad editing recipe as JSON only: {"recipe":{...},"question":""}. Use only the listed file names. Never invent prices, discounts, phone numbers or claims. If something needed is missing, return no recipe and a short question.
recipe keys: ops (list), sizes (from "1:1","9:16","16:9","4:5"), reframe "blur"|"pad"|"crop", slides {"seconds":3} (only to turn several photos into a video), join {"transition":"fade"} (only to join several videos), endcard {"text","qr","seconds"} (videos), export {"format":"jpg"|"gif","maxMB"}, brand {"color","box","logo"}.
Extra ops: {"op":"price","now","old"}, {"op":"qr","text"}, {"op":"captions","file"}.
Other ops with [allowed kinds, settings as [min,max,default] or choices]: ${JSON.stringify(Object.fromEntries(Object.entries(OPS).filter(([k]) => k !== "ai")))}
A layer op takes file with keys [{t,x,y,scale,turn,tilt,yaw,opacity,ease}], or particles "snow"|"confetti"|"sparks". Colours look like #ff6600. Positions are 0 to 1. A trim must be first.`;

export function makeRoutes(app) {
  const used = new Map();
  let busy = false;
  app.use("/api/make", requireUser, express.json({ limit: "45mb" }), (req, res, next) => {
    const now = Date.now(), u = used.get(req.email), count = u && now - u.since < 3_600_000 ? u : { since: now, n: 0 };
    used.set(req.email, count);
    if (++count.n > 30) return res.status(429).json({ error: "Too many requests. Try again later." });
    next();
  });
  app.post("/api/make/plan", async (req, res) => {
    if (!process.env.GEMINI_API_KEY) return res.status(503).json({ error: "The planner is not available." });
    const prompt = String(req.body?.prompt ?? "").slice(0, 600), names = (Array.isArray(req.body?.names) ? req.body.names : []).slice(0, 12).map((n) => String(n).slice(0, 80));
    try {
      const model = process.env.GEMINI_TEXT_MODEL || "gemini-3.1-flash-lite";
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY }, signal: AbortSignal.timeout(60_000),
        body: JSON.stringify({ system_instruction: { parts: [{ text: PLANNER }] }, contents: [{ parts: [{ text: JSON.stringify({ request: prompt, files: names }) }] }], generationConfig: { responseMimeType: "application/json" } }),
      });
      const out = JSON.parse((await r.json()).candidates[0].content.parts[0].text);
      if (!out.recipe) return res.json({ question: String(out.question || "What should the ad say?").slice(0, 200) });
      res.json({ recipe: safe(out.recipe, names) });
    } catch (e) {
      console.error("Ad planner failed:", e.message);
      res.status(502).json({ error: "Could not plan that. Try other words." });
    }
  });
  app.post("/api/make/run", async (req, res) => {
    if (busy) return res.status(429).json({ error: "Another ad is being made. Try again shortly." });
    busy = true;
    let dir;
    try {
      const files = Array.isArray(req.body?.files) ? req.body.files.slice(0, 12) : [], names = files.map((f) => String(f.name));
      if (!files.length || new Set(names).size !== names.length || !names.every((n) => /^[a-z0-9_-][a-z0-9._-]{0,79}$/.test(n) && (MEDIA.test(n) || /\.(srt|ttf)$/.test(n)))) throw new Error("Add photos or videos with simple file names.");
      const recipe = safe(req.body.recipe, names);
      dir = await mkdtemp(join(tmpdir(), "make-ad-"));
      const inputs = [], used = JSON.stringify(recipe);
      for (const f of files) {
        const data = Buffer.from(String(f.data), "base64"), path = join(dir, f.name);
        if (!looksRight(f.name, data)) throw new Error(`${f.name} is not a supported file.`);
        await writeFile(path, data);
        if (!MEDIA.test(f.name)) continue;
        const info = await probe(path);
        if (info.duration > 60 || info.width > 4096 || info.height > 4096) throw new Error("Use files up to 60 seconds and 4096 pixels.");
        // Files named in a step (logo, music) are helpers; the rest are what gets edited.
        if (info.kind !== "audio" && !used.includes(JSON.stringify(f.name))) inputs.push(path);
      }
      if (!inputs.length) throw new Error("There is no photo or video left to edit.");
      const out = await ads(recipe, inputs, join(dir, "out"), dir);
      const results = await Promise.all(out.done.slice(0, 16).map(async (p, i) => ({ name: `${i + 1}-${basename(p)}`, data: (await readFile(p)).toString("base64") })));
      res.json({ results, failed: out.failed.map(([, why]) => why.split("\n")[0].replaceAll(dir, "").slice(0, 200)), warnings: out.warnings });
    } catch (e) {
      res.status(400).json({ error: e.message.split("\n")[0].replaceAll(dir ?? "\0", "").slice(0, 200) });
    } finally {
      busy = false;
      if (dir) await rm(dir, { recursive: true, force: true });
    }
  });
}
