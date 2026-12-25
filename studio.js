import { randomUUID } from "node:crypto";
// AI editor: typed photo and video edits done by Google's Gemini API, which applies its own safety filters.
import express from "express";
import { PLANNER, checkPlan } from "./assist.js";
import { mix } from "./sound.js";
import { slideshow } from "./slideshow.js";
import { LISTEN, cleanLines, sound, burn } from "./captions.js";
import { INSTRUCTIONS, clean, run } from "./exact.js";
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { requireUser, charge, spend, refund } from "./accounts.js";
import { LONGEST, SLOW, MAX_MB, put, output, has, gone, storeRoutes } from "./store.js";
import { LOCATE, parseBox } from "./locate.js";

const API = "https://generativelanguage.googleapis.com/v1beta";
const price = (name, fallback) => Math.max(0, Math.floor(Number(process.env[name] ?? fallback)) || 0);
const busy = new Set();
const plans = new Map();

async function google(url, body) {
  const r = await fetch(url, {
    method: body ? "POST" : "GET",
    headers: { "x-goog-api-key": process.env.GEMINI_API_KEY, "content-type": "application/json" },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(280_000),
  });
  if (!r.ok) throw new Error(`Google ${r.status}: ${(await r.text()).slice(0, 300)}`);
  return r;
}

async function editPhoto(mime, data, prompt) {
  const model = process.env.GEMINI_IMAGE_MODEL || "gemini-3.1-flash-lite-image";
  const out = await (await google(`${API}/models/${model}:generateContent`, {
    contents: [{ parts: [{ inline_data: { mime_type: mime, data } }, { text: prompt }] }],
  })).json();
  const part = out.candidates?.[0]?.content?.parts?.find((p) => p.inlineData)?.inlineData;
  return part && { mime: part.mimeType, data: part.data };
}

async function editVideo(mime, data, prompt) {
  const out = await (await google(`${API}/interactions`, {
    model: process.env.GEMINI_VIDEO_MODEL || "gemini-omni-1.2-flash",
    input: [{ type: "user_input", content: [{ type: "video", mime_type: mime, data }, { type: "text", text: prompt }] }],
    response_format: { type: "video" },
    generation_config: { video_config: { task: "edit" } },
  })).json();
  const video = out.steps?.flatMap((s) => s.content ?? []).find((c) => c.type === "video");
  if (video?.data) return { mime: "video/mp4", data: video.data };
  // Large results come back as a link on Google's servers, which needs the key to download.
  if (video?.uri?.startsWith(API)) return { mime: "video/mp4", data: Buffer.from(await (await google(video.uri)).arrayBuffer()).toString("base64") };
}

// Lays an edited still over the video from the chosen moment, keeping the sound. No Google call.
async function insertFrame({ video, image, at, hold, width, height, owner }) {
  const dir = await mkdtemp(join(tmpdir(), "frame-"));
  try {
    await put(join(dir, "in"), video, owner);
    await writeFile(join(dir, "still.png"), Buffer.from(image, "base64"));
    const from = Math.max(0, at - 0.0332), to = from + (hold || 0.0333);
    const size = `${width & ~1}:${height & ~1}`;
    await promisify(execFile)("ffmpeg", ["-v", "error", "-protocol_whitelist", "file", "-i", "in", "-protocol_whitelist", "file", "-i", "still.png",
      "-filter_complex", `[0:v]scale=${size}[v];[1:v]scale=${size}[i];[v][i]overlay=enable='between(t,${from.toFixed(4)},${to.toFixed(4)})'[out]`,
      "-map", "[out]", "-map", "0:a?", "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-maxrate", "10M", "-bufsize", "20M", "-pix_fmt", "yuv420p", "-c:a", "aac", "-t", "10.5", "out.mp4"],
      { cwd: dir, timeout: 120_000 });
    return await output(join(dir, "out.mp4"), owner);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// Takes only the masked area from the AI video; the rest, and the sound, come from the original.
async function blend({ video, edited, mask, width, height, owner }) {
  const dir = await mkdtemp(join(tmpdir(), "blend-"));
  try {
    for (const [name, data] of [["a", video], ["b", edited], ["m.png", mask]]) await put(join(dir, name), data, owner);
    const size = `${width & ~1}:${height & ~1}`;
    const input = (f) => ["-protocol_whitelist", "file", "-i", f];
    await promisify(execFile)("ffmpeg", ["-v", "error", ...input("a"), ...input("b"), ...input("m.png"),
      "-filter_complex", `[0:v]scale=${size}[v];[1:v]scale=${size},format=rgba[e];[2:v]scale=${size},format=gray[m];[e][m]alphamerge[p];[v][p]overlay=eof_action=pass[out]`,
      "-map", "[out]", "-map", "0:a?", "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-maxrate", "10M", "-bufsize", "20M", "-pix_fmt", "yuv420p", "-c:a", "aac", "-t", "10.5", "out.mp4"],
      { cwd: dir, timeout: 120_000 });
    return await output(join(dir, "out.mp4"), owner);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// Overlays the person's flattened layers, each for its own time span, gliding if asked. No Google call.
export async function composeLayers({ video, layers, width, height, owner }) {
  const dir = await mkdtemp(join(tmpdir(), "layers-"));
  try {
    await put(join(dir, "in"), video, owner);
    const inputs = [], graph = [`[0:v]scale=${width & ~1}:${height & ~1}[v0]`];
    for (const [i, l] of layers.entries()) {
      await writeFile(join(dir, `l${i}.png`), Buffer.from(l.image, "base64"));
      inputs.push("-protocol_whitelist", "file", "-i", `l${i}.png`);
      // Only checked numbers reach the filter text.
      const move = (a, b) => `'${a.toFixed(2)}+(${(b - a).toFixed(2)})*clip((t-${l.start.toFixed(3)})/${(l.end - l.start).toFixed(3)},0,1)'`;
      graph.push(`[v${i}][${i + 1}:v]overlay=x=${move(l.x, l.toX)}:y=${move(l.y, l.toY)}:format=rgb:enable='between(t,${l.start.toFixed(3)},${l.end.toFixed(3)})'[v${i + 1}]`);
    }
    await promisify(execFile)("ffmpeg", ["-v", "error", "-protocol_whitelist", "file", "-i", "in", ...inputs,
      "-filter_complex", graph.join(";"), "-map", `[v${layers.length}]`, "-map", "0:a?",
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-maxrate", "10M", "-bufsize", "20M", "-pix_fmt", "yuv420p", "-c:a", "aac", "-t", String(LONGEST), "out.mp4"],
      { cwd: dir, timeout: SLOW });
    return await output(join(dir, "out.mp4"), owner);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// Lays browser-drawn transparent frames over the video.
export async function composeFrames({ video, frames, width, height, owner }) {
  const dir = await mkdtemp(join(tmpdir(), "frames-"));
  try {
    await put(join(dir, "in"), video, owner);
    const images = frames.images.map((i) => Buffer.from(i, "base64"));
    for (const [n, image] of images.entries()) await writeFile(join(dir, `f${n}.png`), image);
    // Each picture is held for its run of frames. The list is written here, from checked numbers only.
    const hold = frames.runs.map(([i, n]) => `file 'f${i}.png'\noption framerate 24\nduration ${(n / 24).toFixed(6)}`);
    await writeFile(join(dir, "list.txt"), ["ffconcat version 1.0", ...hold, `file 'f${frames.runs.at(-1)[0]}.png'`, "option framerate 24"].join("\n"));
    await promisify(execFile)("ffmpeg", ["-v", "error", "-protocol_whitelist", "file", "-i", "in",
      "-f", "concat", "-safe", "0", "-protocol_whitelist", "file", "-i", "list.txt",
      "-filter_complex", `[0:v]scale=${width & ~1}:${height & ~1}[b];[b][1:v]overlay=format=rgb:eof_action=pass[v]`,
      "-map", "[v]", "-map", "0:a?", "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-maxrate", "10M", "-bufsize", "20M", "-pix_fmt", "yuv420p", "-c:a", "aac", "-t", String(LONGEST), "out.mp4"],
      { cwd: dir, timeout: SLOW });
    return await output(join(dir, "out.mp4"), owner);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
export const checkFrames = (f) => Array.isArray(f?.images) && Array.isArray(f.runs)
  && f.images.length > 0 && f.images.length <= 1464 && f.runs.length > 0 && f.runs.length <= LONGEST * 24 + 24
  && f.images.every((i) => typeof i === "string" && i.startsWith("iVBOR"))
  && f.runs.every((r) => Number.isInteger(r?.[0]) && r[0] >= 0 && r[0] < f.images.length && Number.isInteger(r[1]) && r[1] > 0)
  && f.runs.reduce((n, r) => n + r[1], 0) <= LONGEST * 24 + 24;

// Returns the layers with every number checked, or null if anything is off.
export function checkLayers(list) {
  if (!Array.isArray(list) || !list.length || list.length > 21) return null; // 20 layers and one text bar
  const out = list.map((l) => {
    const n = Object.fromEntries(["x", "y", "toX", "toY", "start", "end"].map((k) => [k, typeof l?.[k] === "number" ? l[k] : NaN]));
    const ok = typeof l?.image === "string" && l.image && ["x", "y", "toX", "toY"].every((k) => Math.abs(n[k]) <= 40_000)
      && n.start >= 0 && n.end > n.start && n.end <= LONGEST;
    return ok ? { image: l.image, ...n } : null;
  });
  return out.every(Boolean) ? out : null;
}

export function studioRoutes(app) {
  const side = (n) => Number.isInteger(n) && n >= 16 && n <= 3840;
  app.use("/api/studio", requireUser, express.json({ limit: "56mb" }));
  storeRoutes(app);
  // Says so plainly when an upload has expired, so the browser can send it again.
  app.use("/api/studio", (req, res, next) => (["video", "data", "music", "voice"].some((k) => gone(req.body?.[k], req.email))
    ? res.status(410).json({ error: "Your upload expired. Please try again." }) : next()));

  app.get("/api/studio/info", (req, res) => res.json({
    ready: Boolean(process.env.GEMINI_API_KEY),
    photo: charge(req.user, price("STUDIO_IMAGE_CREDITS", 15)),
    video: charge(req.user, price("STUDIO_VIDEO_CREDITS", 150)),
    exact: charge(req.user, price("STUDIO_EXACT_CREDITS", 2)),
    locate: charge(req.user, price("STUDIO_LOCATE_CREDITS", 1)),
    maxMB: MAX_MB,
  }));

  const jobs = new Map(); // id -> { owner, status, body }
  app.get("/api/studio/job/:id", (req, res) => {
    const job = jobs.get(req.params.id);
    if (!job || job.owner !== req.email) return res.status(404).json({ error: "That job was lost. Try again." });
    res.status(job.status ?? 202).json(job.body ?? {});
  });
  app.use("/api/studio", (req, res, next) => {
    if (req.method !== "POST" || req.path === "/upload") return next();
    if ([...jobs.values()].some((j) => j.owner === req.email && !j.status))
      return res.status(429).json({ error: "Wait for your current render to finish." });
    const send = res.json.bind(res);
    let id;
    const timer = setTimeout(() => {
      id = randomUUID();
      jobs.set(id, { owner: req.email });
      send({ job: id });
    }, 20_000);
    res.json = (body) => {
      clearTimeout(timer);
      if (!id) return send(body);
      Object.assign(jobs.get(id), { status: res.statusCode, body });
      setTimeout(() => jobs.delete(id), 2 * 3_600_000).unref();
      return res;
    };
    next();
  });
  app.post("/api/studio/insert", async (req, res) => {
    const { video = "", image = "" } = req.body ?? {};
    const [at, hold, width, height] = ["at", "hold", "width", "height"].map((k) => Number(req.body?.[k]));
    if (!has(video, req.email) || !image || !(at >= 0 && at <= 10.5) || !(hold >= 0 && hold <= 2) || !(width >= 16 && width <= 3840) || !(height >= 16 && height <= 3840))
      return res.status(400).json({ error: "Edit a frame first." });
    if (busy.has(req.email)) return res.status(429).json({ error: "Wait for your current edit to finish." });
    busy.add(req.email);
    try {
      res.json(await insertFrame({ video, image, at, hold, width, height, owner: req.email }));
    } catch (e) {
      console.error("Frame insert failed:", e.message);
      res.status(502).json({ error: "Could not put the frame into the video." });
    } finally {
      busy.delete(req.email);
    }
  });

  app.post("/api/studio/layers", async (req, res) => {
    const { video = "", width, height } = req.body ?? {};
    const frames = req.body?.frames, layers = frames ? null : checkLayers(req.body?.layers);
    if (!has(video, req.email) || !(frames ? checkFrames(frames) : layers) || !side(width) || !side(height)) return res.status(400).json({ error: "Add a visible layer first." });
    if (busy.has(req.email)) return res.status(429).json({ error: "Wait for your current edit to finish." });
    busy.add(req.email);
    try {
      const job = { video, width, height, owner: req.email };
      res.json(await (frames ? composeFrames({ ...job, frames }) : composeLayers({ ...job, layers })));
    } catch (e) {
      console.error("Layer export failed:", e.message);
      res.status(502).json({ error: "Could not put the layers into the video." });
    } finally {
      busy.delete(req.email);
    }
  });

  app.post("/api/studio/blend", async (req, res) => {
    const { video = "", edited = "", mask = "", width, height } = req.body ?? {};
    if (!has(video, req.email) || !edited || !mask || !side(width) || !side(height)) return res.status(400).json({ error: "Nothing to blend." });
    if (busy.has(req.email)) return res.status(429).json({ error: "Wait for your current edit to finish." });
    busy.add(req.email);
    try {
      res.json(await blend({ video, edited, mask, width, height, owner: req.email }));
    } catch (e) {
      console.error("Blend failed:", e.message);
      res.status(502).json({ error: "Could not blend the area." });
    } finally {
      busy.delete(req.email);
    }
  });

  app.post("/api/studio/plan", async (req, res) => {
    if (!process.env.GEMINI_API_KEY) return res.status(503).json({ error: "Exact edits are not available." });
    const prompt = String(req.body?.prompt ?? "").trim().slice(0, 300);
    const now = Date.now(), used = plans.get(req.email);
    const count = used && now - used.since < 3_600_000 ? used : { since: now, n: 0 };
    plans.set(req.email, count);
    if (!prompt) return res.status(400).json({ error: "Type what to change." });
    if (++count.n > 60) return res.status(429).json({ error: "Too many requests. Try again later." });
    try {
      const model = process.env.GEMINI_TEXT_MODEL || "gemini-3.1-flash-lite";
      const out = await (await google(`${API}/models/${model}:generateContent`, {
        systemInstruction: { parts: [{ text: INSTRUCTIONS }] },
        contents: [{ parts: [{ text: [
          Array.isArray(req.body?.previous) && `Previous steps: ${JSON.stringify(clean(req.body.previous, true))}`,
          req.body?.point && `The person tapped x=${Number(req.body.point.x).toFixed(2)} y=${Number(req.body.point.y).toFixed(2)}.`,
          `Request: ${prompt}`].filter(Boolean).join("\n") }] }],
        generationConfig: { responseMimeType: "application/json" },
      })).json();
      res.json({ ops: clean(JSON.parse(out.candidates[0].content.parts[0].text).ops, req.body?.kind === "video"), price: charge(req.user, price("STUDIO_EXACT_CREDITS", 2)) });
    } catch (e) {
      console.error("Plan failed:", e.message);
      res.status(502).json({ error: "Could not understand that. Try simpler words." });
    }
  });

  app.post("/api/studio/assist", async (req, res) => {
    if (!process.env.GEMINI_API_KEY) return res.status(503).json({ error: "The planner is not available." });
    const prompt = String(req.body?.prompt ?? "").trim().slice(0, 300);
    const now = Date.now(), used = plans.get(req.email);
    const count = used && now - used.since < 3_600_000 ? used : { since: now, n: 0 };
    plans.set(req.email, count);
    if (!prompt) return res.status(400).json({ error: "Type what to change." });
    if (++count.n > 60) return res.status(429).json({ error: "Too many requests. Try again later." });
    const video = req.body?.kind === "video";
    const names = (Array.isArray(req.body?.layers) ? req.body.layers : []).slice(0, 20).map((n) => String(n).slice(0, 40));
    try {
      const model = process.env.GEMINI_TEXT_MODEL || "gemini-3.1-flash-lite";
      const out = await (await google(`${API}/models/${model}:generateContent`, {
        systemInstruction: { parts: [{ text: PLANNER }] },
        contents: [{ parts: [{ text: JSON.stringify({ file: video ? "video" : "photo", layers: names, selected: String(req.body?.selected ?? "").slice(0, 40), request: prompt, earlier: (Array.isArray(req.body?.recent) ? req.body.recent : []).slice(-3).map((r) => String(r).slice(0, 300)) }) }] }],
        generationConfig: { responseMimeType: "application/json" },
      })).json();
      res.json(checkPlan(JSON.parse(out.candidates[0].content.parts[0].text), video));
    } catch (e) {
      console.error("Planner failed:", e.message);
      res.status(502).json({ error: "Could not plan that. Try again." });
    }
  });

  // Free, small, single-frame look at where things will land.
  app.post("/api/studio/preview", async (req, res) => {
    const data = String(req.body?.data ?? ""), ops = clean(req.body?.ops, false);
    if (!data || busy.has(req.email)) return res.status(400).json({ error: "No preview." });
    busy.add(req.email);
    try {
      res.json(await run({ data, ops, video: false, preview: true }));
    } catch (e) {
      console.error("Preview failed:", e.message);
      res.status(502).json({ error: "Could not preview." });
    } finally {
      busy.delete(req.email);
    }
  });

  app.post("/api/studio/locate", async (req, res) => {
    if (!process.env.GEMINI_API_KEY) return res.status(503).json({ error: "Finding objects is not available." });
    const data = String(req.body?.data ?? ""), target = String(req.body?.target ?? "").trim().slice(0, 60);
    if (!data || !target) return res.status(400).json({ error: "Say what to find." });
    if (busy.has(req.email)) return res.status(429).json({ error: "Wait for your current edit to finish." });
    const cost = charge(req.user, price("STUDIO_LOCATE_CREDITS", 1));
    if (!spend(req.user, cost)) return res.status(402).json({ error: "Not enough credits. Buy more." });
    busy.add(req.email);
    try {
      const model = process.env.GEMINI_TEXT_MODEL || "gemini-3.1-flash-lite";
      const out = await (await google(`${API}/models/${model}:generateContent`, {
        systemInstruction: { parts: [{ text: LOCATE }] },
        contents: [{ parts: [{ inline_data: { mime_type: "image/jpeg", data } }, { text: JSON.stringify({ find: target }) }] }],
        generationConfig: { responseMimeType: "application/json" },
      })).json();
      const box = parseBox(JSON.parse(out.candidates[0].content.parts[0].text));
      if (!box) throw new Error("not found");
      res.json({ box });
    } catch (e) {
      refund(req.user, cost);
      console.error("Locate failed:", e.message);
      res.status(502).json({ error: `Could not find the ${target} in this frame. Move to a moment where it shows clearly. You were not charged.` });
    } finally {
      busy.delete(req.email);
    }
  });

  app.post("/api/studio/captions", async (req, res) => {
    if (!process.env.GEMINI_API_KEY) return res.status(503).json({ error: "Captions are not available." });
    const data = req.body?.data;
    if (!has(data, req.email)) return res.status(400).json({ error: "Add a video first." });
    if (busy.has(req.email)) return res.status(429).json({ error: "Wait for your current edit to finish." });
    const cost = charge(req.user, price("STUDIO_CAPTION_CREDITS", 5));
    if (!spend(req.user, cost)) return res.status(402).json({ error: "Not enough credits. Buy more." });
    busy.add(req.email);
    try {
      const audio = await sound(data, req.email);
      const model = process.env.GEMINI_TEXT_MODEL || "gemini-3.1-flash-lite";
      const out = await (await google(`${API}/models/${model}:generateContent`, {
        contents: [{ parts: [{ inline_data: { mime_type: "audio/mp3", data: audio } }, { text: LISTEN }] }],
        generationConfig: { responseMimeType: "application/json" },
      })).json();
      const lines = cleanLines(JSON.parse(out.candidates[0].content.parts[0].text).lines);
      if (!lines.length) throw new Error("no speech found");
      res.json({ lines });
    } catch (e) {
      refund(req.user, cost);
      console.error("Captions failed:", e.message);
      res.status(502).json({ error: "Could not caption this video. Check that it has speech. You were not charged." });
    } finally {
      busy.delete(req.email);
    }
  });

  app.post("/api/studio/burn", async (req, res) => {
    const data = req.body?.data, lines = cleanLines(req.body?.lines);
    if (!has(data, req.email) || !lines.length) return res.status(400).json({ error: "Create captions first." });
    if (busy.has(req.email)) return res.status(429).json({ error: "Wait for your current edit to finish." });
    busy.add(req.email);
    try {
      res.json(await burn(data, lines, String(req.body?.style), String(req.body?.position), req.email));
    } catch (e) {
      console.error("Burning captions failed:", e.message);
      res.status(502).json({ error: "Could not add the captions." });
    } finally {
      busy.delete(req.email);
    }
  });

  app.post("/api/studio/sound", async (req, res) => {
    const sent = (k) => (has(req.body?.[k], req.email) ? req.body[k] : "");
    if (!sent("video")) return res.status(400).json({ error: "Add a video first." });
    if (busy.has(req.email)) return res.status(429).json({ error: "Wait for your current edit to finish." });
    busy.add(req.email);
    try {
      const { levels, voiceAt, duck } = req.body;
      res.json(await mix({ video: sent("video"), music: sent("music"), voice: sent("voice"), levels: levels ?? {}, voiceAt, duck: Boolean(duck), owner: req.email }));
    } catch (e) {
      console.error("Sound mix failed:", e.message);
      res.status(502).json({ error: "Could not mix the sound. Check your audio files." });
    } finally {
      busy.delete(req.email);
    }
  });

  app.post("/api/studio/slideshow", async (req, res) => {
    const photos = req.body?.photos;
    if (!Array.isArray(photos) || !photos.length || photos.length > 6 || photos.some((p) => typeof p !== "string"))
      return res.status(400).json({ error: "Choose 1 to 6 photos." });
    if (busy.has(req.email)) return res.status(429).json({ error: "Wait for your current edit to finish." });
    busy.add(req.email);
    try {
      res.json(await slideshow({ photos, format: req.body.format, seconds: req.body.seconds, owner: req.email }));
    } catch (e) {
      console.error("Slideshow failed:", e.message);
      res.status(502).json({ error: "Could not build the ad. Check your photos." });
    } finally {
      busy.delete(req.email);
    }
  });

  app.post("/api/studio/exact", async (req, res) => {
    const video = req.body?.kind === "video", data = req.body?.data, ops = clean(req.body?.ops, video);
    if (!has(data, req.email) || !ops.length) return res.status(400).json({ error: "Nothing to apply." });
    if (busy.has(req.email)) return res.status(429).json({ error: "Wait for your current edit to finish." });
    const cost = charge(req.user, price("STUDIO_EXACT_CREDITS", 2));
    if (!spend(req.user, cost)) return res.status(402).json({ error: "Not enough credits. Buy more." });
    busy.add(req.email);
    try {
      res.json(await run({ data, ops, video, owner: req.email }));
    } catch (e) {
      refund(req.user, cost);
      console.error("Exact edit failed:", e.message);
      res.status(502).json({ error: "The edit failed. You were not charged." });
    } finally {
      busy.delete(req.email);
    }
  });

  app.post("/api/studio/edit", async (req, res) => {
    if (!process.env.GEMINI_API_KEY) return res.status(503).json({ error: "The AI editor is not available." });
    const { kind, mime = "", data = "" } = req.body ?? {};
    const prompt = String(req.body?.prompt ?? "").trim().slice(0, 1000);
    const video = kind === "video";
    if (!prompt || !data || !String(mime).startsWith(video ? "video/" : "image/"))
      return res.status(400).json({ error: "Add a file and say what to change." });
    if (String(data).length > 25e6) return res.status(413).json({ error: "AI edits work on files under 18 MB. Layers, text, sound and captions take larger ones." });
    if (busy.has(req.email)) return res.status(429).json({ error: "Wait for your current edit to finish." });
    const cost = charge(req.user, video ? price("STUDIO_VIDEO_CREDITS", 150) : price("STUDIO_IMAGE_CREDITS", 15));
    if (!spend(req.user, cost)) return res.status(402).json({ error: "Not enough credits. Buy more." });
    busy.add(req.email);
    try {
      // A layer is the new item alone on a flat backdrop, which the browser then removes.
      const backdrop = !video && { magenta: "#FF00FF", green: "#00FF00" }[req.body?.layer];
      const rules = !video && req.body?.layer === "mask"
        ? "Make a selection mask of the supplied picture for the thing named above. Output an image of the same size and framing: pure white exactly where that thing is, pure black everywhere else. No other colors, outlines or text."
        : backdrop
        ? `Output only the single new item described, whole and uncropped, centred and filling most of the picture, on a perfectly flat, even ${backdrop} background with no shadow, floor, gradient or other objects. Use the supplied picture only to match lighting direction, viewing angle and style; do not include any of it. Ignore words about position or size.`
        : "Make only this change. Keep all other objects, faces, text, colors, lighting, framing and camera movement exactly as in the original.";
      const result = await (video ? editVideo : editPhoto)(mime, data, `${prompt}\n${rules}`);
      if (!result) throw new Error("no result (possibly blocked by Google's safety filter)");
      res.json(result);
    } catch (e) {
      refund(req.user, cost);
      console.error("AI edit failed:", e.message);
      res.status(502).json({ error: "Google could not make or declined this edit. You were not charged." });
    } finally {
      busy.delete(req.email);
    }
  });
}
