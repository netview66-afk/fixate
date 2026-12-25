import { sellRoutes } from "./sell.js";
import { studioRoutes } from "./studio.js";
import { templateRoutes } from "./templates.js";
import { convertRoutes } from "./convert.js";
import { chatRoutes } from "./chat.js";
import { talkRoutes } from "./talk.js";
import { videoRoutes } from "./videos.js";
import { noticeRoutes } from "./notices.js";
import { projectRoutes } from "./projects.js";
import { emailRoutes } from "./email.js";
import { teamRoutes } from "./team.js";
import { kitRoutes } from "./kit.js";
import { whatsappRoutes } from "./whatsapp.js";
import express from "express";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { createDecartClient } from "@decartai/sdk";
import { routes, requireUser, charge, spend, refund, grant, refundGrant } from "./accounts.js";
import { cost, actionPrices, PACKS, USD_PER_CREDIT } from "./pricing.js";

const { DECART_API_KEY, MAX_SECONDS = "300", PORT = "3000" } = process.env;
// Without a key the app still runs; only Photo mode is switched off.
const decart = DECART_API_KEY ? createDecartClient({ apiKey: DECART_API_KEY }) : null;
const app = express();
if (process.env.HOST) app.set("trust proxy", 1); // behind the HTTPS proxy
app.use((req, res, next) => {
  res.set({ "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "same-origin" });
  next();
});
app.get("/healthz", (req, res) => res.send("ok"));
app.use(express.static("public"));
app.get("/api/pricing", (req, res) => res.json({ actions: actionPrices(), packs: PACKS, usdPerCredit: USD_PER_CREDIT }));
studioRoutes(app);
app.use("/api/ads/edit", express.json({ limit: "8mb" }));
app.use("/api/templates", express.json({ limit: "4mb" }));
app.use("/api/chat", express.json({ limit: "100kb" }));
// The signature check needs the exact bytes Meta sent.
app.use("/api/whatsapp/webhook", express.raw({ type: "application/json", limit: "1mb" }));
app.use("/api/inbox", express.json({ limit: "100kb" }));
app.use("/api/kit", express.json({ limit: "4mb" }));
app.use("/api/shop", express.json({ limit: "4mb" }));
app.use(express.json({ limit: "10kb" }));
routes(app);
templateRoutes(app);
sellRoutes(app);
convertRoutes(app);
chatRoutes(app);
talkRoutes(app);
videoRoutes(app);
noticeRoutes(app);
projectRoutes(app);
emailRoutes(app);
teamRoutes(app);
kitRoutes(app);
whatsappRoutes(app);

// Ad localizer: a flat credit price per exported file, plus optional translation.
const AD_CREDITS = Math.max(0, Math.floor(Number(process.env.AD_CREDITS ?? 5)) || 0);
const LOCALES = { "en-US": "US English", "en-GB": "British English", "en-NG": "Nigerian English", "fr-FR": "French", "de-DE": "German", "es-MX": "Mexican Spanish", "pt-BR": "Brazilian Portuguese" };
const translations = new Map();

app.get("/api/ads/info", requireUser, (req, res) =>
  res.json({ price: charge(req.user, AD_CREDITS), translate: Boolean(process.env.ANTHROPIC_API_KEY),
    edit: Boolean(process.env.JOY_IMAGE_URL), editPrice: charge(req.user, AD_EDIT_CREDITS) }));

app.post("/api/ads/export", requireUser, (req, res) => {
  const price = charge(req.user, AD_CREDITS);
  if (!spend(req.user, price)) return res.status(402).json({ error: "Not enough credits. Buy more." });
  res.json({ charged: price });
});

// Menu-based photo edits by JoyAI-Image-Edit on the GPU pod. The instructions live in the worker.
const AD_EDITS = ["studio", "kitchen", "outdoor", "plants", "gifts", "clutter", "text"];
const AD_EDIT_CREDITS = Math.max(0, Math.floor(Number(process.env.AD_EDIT_CREDITS ?? 20)) || 0);
app.post("/api/ads/edit", requireUser, async (req, res) => {
  const { JOY_IMAGE_URL, WORKER_SECRET = "" } = process.env;
  if (!JOY_IMAGE_URL || WORKER_SECRET.length < 24) return res.status(503).json({ error: "Photo editing is not available." });
  const edit = String(req.body?.edit ?? ""), image = String(req.body?.image ?? "");
  if (!AD_EDITS.includes(edit) || !image) return res.status(400).json({ error: "Choose a photo and an edit." });
  const price = charge(req.user, AD_EDIT_CREDITS);
  if (!spend(req.user, price)) return res.status(402).json({ error: "Not enough credits. Buy more." });
  try {
    const r = await fetch(`${JOY_IMAGE_URL.replace(/\/$/, "")}/edit`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-worker-secret": WORKER_SECRET },
      body: JSON.stringify({ image, edit }),
      signal: AbortSignal.timeout(95_000),
    });
    if (!r.ok) throw new Error(`worker answered ${r.status}`);
    res.json({ image: (await r.json()).image });
  } catch (e) {
    refund(req.user, price);
    console.error("Image edit failed:", e.message);
    res.status(502).json({ error: "The edit failed. You were not charged." });
  }
});

app.post("/api/ads/translate", requireUser, async (req, res) => {
  const text = String(req.body?.text ?? "").trim().slice(0, 80);
  const language = LOCALES[req.body?.locale];
  const keep = String(req.body?.keep ?? "").slice(0, 200).split(",").map((k) => k.trim()).filter(Boolean);
  if (!process.env.ANTHROPIC_API_KEY || !language || !text) return res.status(400).json({ error: "Translation is not available." });
  const used = translations.get(req.email);
  const now = Date.now();
  const count = used && now - used.since < 3_600_000 ? used : { since: now, n: 0 };
  translations.set(req.email, count);
  if (++count.n > 50) return res.status(429).json({ error: "Too many translations. Try again later." });
  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": process.env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: "claude-haiku-5-5", max_tokens: 400, system: `Translate the advertising headline into ${language}. Do not add claims. Keep these exactly as written: ${keep.join(", ") || "brand names"}. Reply with JSON only: {"translation": "...", "back": "literal English meaning of your translation"}`, messages: [{ role: "user", content: text }] }),
      signal: AbortSignal.timeout(20_000),
    });
    const data = await r.json();
    const out = data.content?.find((c) => c.type === "text")?.text.trim();
    if (!r.ok || !out) throw new Error(data.error?.message ?? r.status);
    const { translation, back } = JSON.parse(out.replace(/^```(json)?|```$/g, ""));
    // Checks that do not depend on trusting the model.
    const warnings = [
      ...keep.filter((k) => text.includes(k) && !translation.includes(k)).map((k) => `"${k}" was changed or lost`),
      ...(text.match(/\d+/g) ?? []).filter((n) => !translation.includes(n)).map((n) => `the number ${n} is missing`),
      ...(translation.length > 80 ? ["too long, shorten it"] : []),
    ];
    res.json({ text: translation.slice(0, 80), back: String(back ?? "").slice(0, 200), warnings });
  } catch (e) {
    console.error("Translate failed:", e.message);
    res.status(502).json({ error: "Could not translate. Type it yourself." });
  }
});

app.post("/api/token", requireUser, async (req, res) => {
  if (!decart) return res.status(503).json({ error: "Photo mode is not available." });
  // Each start uses one full session block, taken before the token is issued.
  const seconds = Number(MAX_SECONDS);
  const price = cost("decart", seconds);
  if (!price) return res.status(503).json({ error: "Pricing is not set up." });
  const charged = charge(req.user, price);
  if (!spend(req.user, charged)) return res.status(402).json({ error: "Not enough credits. Buy more." });
  try {
    const token = await decart.tokens.create({
      expiresIn: 30,
      allowedModels: ["lucy-latest"],
      constraints: { realtime: { maxSessionDuration: Number(MAX_SECONDS) } },
    });
    res.json({ apiKey: token.apiKey, maxSeconds: Number(MAX_SECONDS) });
  } catch (err) {
    console.error(err.message);
    refund(req.user, charged);
    res.status(502).json({ error: "Decart did not issue a token. Check your key and credits." });
  }
});

app.post("/api/style-token", requireUser, (req, res) => {
  const { WORKER_SECRET = "" } = process.env;
  const WORKER_URL = req.query.engine === "joy" ? process.env.JOY_WORKER_URL : process.env.WORKER_URL;
  if (WORKER_SECRET.length < 24 || !WORKER_URL) return res.status(503).json({ error: "This mode is not available." });
  const seconds = Number(MAX_SECONDS);
  const engine = req.query.engine === "joy" ? "joy" : "styles";
  const price = cost(engine, seconds);
  if (!price) return res.status(503).json({ error: "Pricing is not set up." });
  const charged = charge(req.user, price);
  if (!spend(req.user, charged)) return res.status(402).json({ error: "Not enough credits. Buy more." });
  const nonce = randomBytes(12).toString("hex");
  grant(nonce, req.email, charged);
  const body = `${Math.floor(Date.now() / 1000) + 30}.${seconds}.${nonce}`;
  const sig = createHmac("sha256", WORKER_SECRET).update(`${engine}.${body}`).digest("hex");
  const { JOY_WIDTH = "1248", JOY_HEIGHT = "720", JOY_FPS = "16" } = process.env;
  const video = engine === "joy"
    ? { width: Number(JOY_WIDTH), height: Number(JOY_HEIGHT), fps: Number(JOY_FPS) }
    : { width: 832, height: 480, fps: 16 };
  res.json({ url: WORKER_URL, token: `${body}.${sig}`, maxSeconds: seconds, video });
});

// A GPU worker reports a session that produced no video; the credits go back once.
app.post("/api/worker/failed", (req, res) => {
  const { nonce = "", sig = "" } = req.body ?? {};
  const { WORKER_SECRET = "" } = process.env;
  const good = createHmac("sha256", WORKER_SECRET).update(`failed.${nonce}`).digest("hex");
  if (WORKER_SECRET.length < 24 || String(sig).length !== good.length || !timingSafeEqual(Buffer.from(String(sig)), Buffer.from(good)))
    return res.sendStatus(403);
  res.json({ refunded: refundGrant(String(nonce)) });
});

// Local by default; docker-compose puts HTTPS in front.
const server = app.listen(Number(PORT), process.env.HOST ?? "127.0.0.1", () => console.log(`Open http://localhost:${PORT}`));
server.requestTimeout = 3_600_000; // large uploads on slow connections need time
