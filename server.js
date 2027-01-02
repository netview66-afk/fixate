import { describeStyle } from "./stylephoto.js";
import { extensionZip } from "./extzip.js";
import { sellRoutes } from "./sell.js";
import { usageRoutes } from "./usage.js";
import { weekRoutes } from "./week.js";
import { ideaRoutes } from "./ideas.js";
import { studioRoutes } from "./studio.js";
import { makeRoutes } from "./makead.js";
import { quickRoutes } from "./quick.js";
import { templateRoutes } from "./templates.js";
import { convertRoutes } from "./convert.js";
import { motionAdRoutes } from "./motionad.js";
import { chatRoutes } from "./chat.js";
import { talkRoutes } from "./talk.js";
import { cryptoRoutes } from "./cryptopay.js";
import { paystackRoutes } from "./paystack.js";
import { livePayRoutes } from "./livepay.js";
import { liveCardRoutes } from "./livecard.js";
import { instagramRoutes } from "./igbuy.js";
import { videoRoutes } from "./videos.js";
import { noticeRoutes } from "./notices.js";
import { projectRoutes } from "./projects.js";
import { emailRoutes } from "./email.js";
import { teamRoutes } from "./team.js";
import { kitRoutes } from "./kit.js";
import { whatsappRoutes } from "./whatsapp.js";
import { longRoutes } from "./longvideo.js";
import { savedRoutes } from "./saved.js";
import { startBackups } from "./backup.js";
import { youtubeChatRoutes } from "./youtubechat.js";
import { attachLive } from "./live.js";
import { liveSaleRoutes } from "./livesale.js";
import { bookingRoutes } from "./booking.js";
import { liveTextRoutes } from "./livetext.js";
import express from "express";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { createDecartClient } from "@decartai/sdk";
import { routes, requireUser, charge, spend, refund, grant, refundGrant, db } from "./accounts.js";
import { keyStore } from "./streamkeys.js";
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
// Built for each request with this site's address, so the person never has to connect it.
app.get("/live-studio-extension.zip", (req, res) => {
  const set = process.env.BASE_URL;
  res.attachment("live-studio-extension.zip").send(extensionZip(set?.startsWith("https") ? set : `${req.protocol}://${req.get("host")}`));
});
app.use(express.static("public"));
app.get("/api/pricing", (req, res) => res.json({ actions: actionPrices(), packs: PACKS, usdPerCredit: USD_PER_CREDIT,
  // Only sent when the monthly plan is really on sale (the same test sell.js uses).
  plan: Number(process.env.PLAN_PRICE_USD) > 0 && Number(process.env.PLAN_CREDITS) > 0 && process.env.STRIPE_SECRET_KEY
    ? { price: Number(process.env.PLAN_PRICE_USD), credits: Number(process.env.PLAN_CREDITS) } : null }));
studioRoutes(app);
makeRoutes(app);
quickRoutes(app);
app.use("/api/ads/edit", express.json({ limit: "8mb" }));
app.use("/api/templates", express.json({ limit: "4mb" }));
app.use("/api/chat", express.json({ limit: "100kb" }));
// The signature check needs the exact bytes Meta sent.
app.use("/api/whatsapp/webhook", express.raw({ type: "application/json", limit: "1mb" }));
app.use("/api/stripe/webhook", express.raw({ type: "application/json", limit: "200kb" }));
app.use("/api/adcodes", express.json({ limit: "20kb" }));
app.use("/api/inbox", express.json({ limit: "100kb" }));
app.use("/api/kit", express.json({ limit: "4mb" }));
app.use("/api/shop", express.json({ limit: "4mb" }));
app.use("/api/week", express.json({ limit: "3mb" }));
app.use("/api/long", express.json({ limit: "8mb" }));
app.use(/^\/api\/saved\/[a-f0-9]+\/thumb$/, express.json({ limit: "200kb" }));
app.use("/api/motion-ad", express.json({ limit: "20mb" }));
app.use("/api/voice-sample", express.json({ limit: "350kb" })); // a short recorded clone sample, not a whole file
app.use("/api/paystack/webhook", express.raw({ type: "application/json", limit: "200kb" }));
app.use("/api/crypto/ipn", express.raw({ type: "application/json", limit: "50kb" }));
app.use("/api/character", express.json({ limit: "4mb" }));
app.use("/api/instagram/webhook", express.raw({ type: "application/json", limit: "500kb" }));
app.use("/api/subtitles", express.json({ limit: "420kb" })); // a few seconds of sound
app.use(express.json({ limit: "10kb" }));
routes(app);
bookingRoutes(app);
usageRoutes(app);
weekRoutes(app);
ideaRoutes(app);
templateRoutes(app);
sellRoutes(app);
liveSaleRoutes(app);
youtubeChatRoutes(app);
convertRoutes(app);
motionAdRoutes(app);
chatRoutes(app);
talkRoutes(app);
liveTextRoutes(app);
cryptoRoutes(app);
paystackRoutes(app);
livePayRoutes(app);
liveCardRoutes(app);
instagramRoutes(app);
videoRoutes(app);
noticeRoutes(app);
projectRoutes(app);
emailRoutes(app);
teamRoutes(app);
kitRoutes(app);
whatsappRoutes(app);
longRoutes(app);
savedRoutes(app);
startBackups();

// Ad localizer: a flat credit price per exported file, plus optional translation.
const AD_CREDITS = Math.max(0, Math.floor(Number(process.env.AD_CREDITS ?? 5)) || 0);
const LOCALES = { "en-US": "US English", "en-GB": "British English", "en-NG": "Nigerian English", "fr-FR": "French", "de-DE": "German", "es-MX": "Mexican Spanish", "pt-BR": "Brazilian Portuguese" };
const translations = new Map();

const AD_TRANSLATE_CREDITS = Math.max(0, Math.floor(Number(process.env.AD_TRANSLATE_CREDITS ?? 1)) || 0);
app.get("/api/ads/info", requireUser, (req, res) =>
  res.json({ price: charge(req.user, AD_CREDITS), translate: Boolean(process.env.ANTHROPIC_API_KEY), translatePrice: charge(req.user, AD_TRANSLATE_CREDITS),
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

app.post("/api/ads/words", requireUser, async (req, res) => {
  const text = String(req.body?.text ?? "").trim().slice(0, 300);
  if (!process.env.ANTHROPIC_API_KEY || !text) return res.status(400).json({ error: "Writing is not available. Fill in the fields yourself." });
  const now = Date.now(), used = translations.get(req.email);
  const count = used && now - used.since < 3_600_000 ? used : { since: now, n: 0 };
  translations.set(req.email, count);
  if (++count.n > 50) return res.status(429).json({ error: "Too many tries. Try again later." });
  const cost = charge(req.user, AD_TRANSLATE_CREDITS);
  if (!spend(req.user, cost)) return res.status(402).json({ error: "Not enough credits. Buy more." });
  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": process.env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: "claude-haiku-5-5", max_tokens: 300, system: 'Turn the seller\'s sentence into ad words. Use only facts, prices and discounts they stated; if no price was stated, price is "". Write in their language. Reply with JSON only: {"head": "max 30 characters", "price": "", "button": "max 16 characters"}', messages: [{ role: "user", content: text }] }),
      signal: AbortSignal.timeout(20_000),
    });
    const data = await r.json();
    const out = data.content?.find((c) => c.type === "text")?.text.trim();
    if (!r.ok || !out) throw new Error(data.error?.message ?? r.status);
    const words = JSON.parse(out.replace(/^```(json)?|```$/g, ""));
    // A price is only kept if its digits are in what the seller typed.
    const price = String(words.price ?? "").slice(0, 14);
    const typed = text.replace(/,/g, "");
    res.json({ head: String(words.head ?? "").slice(0, 40), button: String(words.button ?? "").slice(0, 20),
      price: (price.replace(/,/g, "").match(/\d+(\.\d+)?/g) ?? []).every((n) => typed.includes(n)) ? price : "" });
  } catch (e) {
    refund(req.user, cost);
    console.error("Ad words failed:", e.message);
    res.status(502).json({ error: "Could not write it. You were not charged." });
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
  const cost = charge(req.user, AD_TRANSLATE_CREDITS);
  if (!spend(req.user, cost)) return res.status(402).json({ error: "Not enough credits. Buy more." });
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
    refund(req.user, cost);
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

// Screens the user's own live instruction and signs it, so the GPU gateway will accept it.
const lastWords = new Map();
app.post("/api/live-words", requireUser, async (req, res) => {
  const { WORKER_SECRET = "", OPENAI_API_KEY, ANTHROPIC_API_KEY } = process.env;
  const words = String(req.body?.words ?? "").trim();
  if (WORKER_SECRET.length < 24 || !OPENAI_API_KEY || !ANTHROPIC_API_KEY) return res.status(503).json({ error: "Custom instructions are not set up." });
  if (!words || words.length > 200) return res.status(400).json({ error: "Write up to 200 characters." });
  if (Date.now() - (lastWords.get(req.email) ?? 0) < 5000) return res.status(429).json({ error: "Wait a few seconds and try again." });
  lastWords.set(req.email, Date.now());
  const { screenLive, Refused } = await import("./filter.js");
  try {
    await screenLive(words);
  } catch (e) {
    return res.status(e instanceof Refused ? 400 : 502).json({ error: e instanceof Refused ? "That instruction is not allowed." : "The safety check failed. Try again." });
  }
  const exp = Math.floor(Date.now() / 1000) + 3600;
  res.json({ words, exp, sig: createHmac("sha256", WORKER_SECRET).update(`words.${exp}.${words}`).digest("hex") });
});

// Styles engine: copies the look of a reference photo. The result is signed like typed words.
app.use("/api/style-photo", express.json({ limit: "1mb" }));
app.post("/api/style-photo", requireUser, async (req, res) => {
  const { WORKER_SECRET = "", GEMINI_API_KEY, OPENAI_API_KEY, ANTHROPIC_API_KEY } = process.env;
  if (WORKER_SECRET.length < 24 || !GEMINI_API_KEY || !OPENAI_API_KEY || !ANTHROPIC_API_KEY) return res.status(503).json({ error: "Copying a look is not set up." });
  if (Date.now() - (lastWords.get(req.email) ?? 0) < 5000) return res.status(429).json({ error: "Wait a few seconds and try again." });
  lastWords.set(req.email, Date.now());
  const { screenLive, Refused } = await import("./filter.js");
  try {
    const words = await describeStyle(req.body?.photo);
    await screenLive(words);
    const exp = Math.floor(Date.now() / 1000) + 3600;
    res.json({ words, exp, sig: createHmac("sha256", WORKER_SECRET).update(`words.${exp}.${words}`).digest("hex") });
  } catch (e) {
    res.status(e instanceof Refused ? 400 : 502).json({ error: e instanceof Refused ? "That look is not allowed." : e.message });
  }
});

// Records a short sample of the user's own voice, signed so the GPU worker will accept it without
// the server having to store anyone's voice. Re-sent with every /api/voice-token session.
const lastVoiceSample = new Map();
app.post("/api/voice-sample", requireUser, (req, res) => {
  const { WORKER_SECRET = "" } = process.env;
  if (WORKER_SECRET.length < 24) return res.status(503).json({ error: "AI voice is not set up." });
  const audio = String(req.body?.audio ?? "");
  if (!/^data:audio\/[\w.+-]+;base64,/.test(audio) || audio.length > 300_000)
    return res.status(400).json({ error: "Record a short sample first (10 seconds or less)." });
  if (Date.now() - (lastVoiceSample.get(req.email) ?? 0) < 5000) return res.status(429).json({ error: "Wait a few seconds and try again." });
  lastVoiceSample.set(req.email, Date.now());
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const digest = createHash("sha256").update(audio).digest("hex");
  const sig = createHmac("sha256", WORKER_SECRET).update(`voice.${exp}.${digest}`).digest("hex");
  res.json({ audio, exp, sig });
});

app.post("/api/voice-token", requireUser, (req, res) => {
  const { WORKER_SECRET = "", VOICE_WORKER_URL } = process.env;
  if (WORKER_SECRET.length < 24 || !VOICE_WORKER_URL) return res.status(503).json({ error: "AI voice is not available." });
  const seconds = Number(MAX_SECONDS);
  const price = cost("voice", seconds);
  if (!price) return res.status(503).json({ error: "Pricing is not set up." });
  const charged = charge(req.user, price);
  if (!spend(req.user, charged)) return res.status(402).json({ error: "Not enough credits. Buy more." });
  const nonce = randomBytes(12).toString("hex");
  grant(nonce, req.email, charged);
  const body = `${Math.floor(Date.now() / 1000) + 30}.${seconds}.${nonce}`;
  const sig = createHmac("sha256", WORKER_SECRET).update(`voice.${body}`).digest("hex");
  // VOICE_CHUNK_MS: how much microphone sound the browser collects before each send. Unset keeps about 85 ms.
  const chunkMs = Number(process.env.VOICE_CHUNK_MS) || undefined;
  res.json({ url: VOICE_WORKER_URL, token: `${body}.${sig}`, maxSeconds: seconds, sampleRate: 22050, chunkMs });
});

// A character picture is checked, then signed so the GPU worker accepts only that exact picture.
const lastCharacter = new Map();
app.post("/api/character", requireUser, async (req, res) => {
  const { WORKER_SECRET = "", OPENAI_API_KEY, ANTHROPIC_API_KEY, CHARACTER_WORKER_URL } = process.env;
  if (WORKER_SECRET.length < 24 || !CHARACTER_WORKER_URL || !OPENAI_API_KEY || !ANTHROPIC_API_KEY) return res.status(503).json({ error: "Character mode is not available." });
  const photo = String(req.body?.photo ?? "");
  if (!photo.startsWith("data:image/jpeg;base64,")) return res.status(400).json({ error: "Choose a character picture." });
  if (Date.now() - (lastCharacter.get(req.email) ?? 0) < 5000) return res.status(429).json({ error: "Wait a few seconds and try again." });
  lastCharacter.set(req.email, Date.now());
  const { checkCharacter, Refused } = await import("./filter.js");
  try {
    await checkCharacter("image/jpeg", photo.slice(photo.indexOf(",") + 1));
  } catch (e) {
    return res.status(e instanceof Refused ? 400 : 502).json({ error: e instanceof Refused ? "Use a drawn or cartoon character, not a real person." : "Could not check the picture. Try again." });
  }
  const sig = createHmac("sha256", WORKER_SECRET).update(`character.${createHash("sha256").update(photo).digest("hex")}`).digest("hex");
  res.json({ photo, sig });
});

app.post("/api/style-token", requireUser, (req, res) => {
  const { WORKER_SECRET = "" } = process.env;
  const portrait = req.query.engine === "portrait"; // runs on the character worker
  const persona = req.query.engine === "persona"; // its own worker, priced like Character mode
  const engine = persona ? "persona" : portrait ? "character" : ["joy", "character"].includes(req.query.engine) ? req.query.engine : "styles";
  const WORKER_URL = { joy: process.env.JOY_WORKER_URL, character: process.env.CHARACTER_WORKER_URL, styles: process.env.WORKER_URL, persona: process.env.PERSONA_WORKER_URL }[engine];
  if (WORKER_SECRET.length < 24 || !WORKER_URL) return res.status(503).json({ error: persona ? "Lively face is not available." : "This mode is not available." });
  const seconds = Number(MAX_SECONDS);
  const price = cost(persona ? "character" : engine, seconds);
  if (!price) return res.status(503).json({ error: "Pricing is not set up." });
  const charged = charge(req.user, price);
  if (!spend(req.user, charged)) return res.status(402).json({ error: "Not enough credits. Buy more." });
  const nonce = randomBytes(12).toString("hex");
  grant(nonce, req.email, charged);
  const body = `${Math.floor(Date.now() / 1000) + 30}.${seconds}.${nonce}`;
  const sig = createHmac("sha256", WORKER_SECRET).update(`${engine}.${body}`).digest("hex");
  const { JOY_WIDTH = "840", JOY_HEIGHT = "480", JOY_FPS = "24" } = process.env;
  const video = engine === "joy"
    ? { width: Number(JOY_WIDTH), height: Number(JOY_HEIGHT), fps: Number(JOY_FPS) }
    : { width: 832, height: 480, fps: engine === "character" || engine === "persona" ? 20 : 16,
        // PersonaLive sends back 1280x720 unless the pod sets PERSONA_OUT_H=480; PERSONA_OUT_H here must match it.
        ...(engine === "persona" && Number(process.env.PERSONA_OUT_H ?? 720) === 720 && { outWidth: 1280, outHeight: 720 }) };
  res.json({ url: WORKER_URL, token: `${body}.${sig}`, maxSeconds: seconds, video });
});

// LivePortrait in Styles Plus: a real photo, signed for the GPU worker, which labels every frame.
app.post("/api/portrait", express.json({ limit: "4mb" }), requireUser, (req, res) => {
  const { WORKER_SECRET = "" } = process.env;
  if (WORKER_SECRET.length < 24) return res.status(503).json({ error: "LivePortrait is not set up." });
  const photo = String(req.body?.photo ?? "");
  if (!photo.startsWith("data:image/jpeg;base64,")) return res.status(400).json({ error: "Choose a photo." });
  const sig = createHmac("sha256", WORKER_SECRET).update(`portrait.${createHash("sha256").update(photo).digest("hex")}`).digest("hex");
  res.json({ photo, sig });
});

// PersonaLive in Styles Plus. Off until PERSONA_WORKER_URL is set: its authors allow academic research only.
app.post("/api/persona", express.json({ limit: "4mb" }), requireUser, (req, res) => {
  const { WORKER_SECRET = "" } = process.env;
  if (WORKER_SECRET.length < 24) return res.status(503).json({ error: "PersonaLive is not set up." });
  const photo = String(req.body?.photo ?? "");
  if (!photo.startsWith("data:image/jpeg;base64,")) return res.status(400).json({ error: "Choose a photo." });
  const sig = createHmac("sha256", WORKER_SECRET).update(`persona.${createHash("sha256").update(photo).digest("hex")}`).digest("hex");
  res.json({ photo, sig });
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
// Direct streaming to YouTube, Twitch and others: only signed-in accounts that are not closed.
const streamKeys = keyStore(db);
app.get("/api/stream-keys", requireUser, (req, res) => res.json({ on: streamKeys.on, list: streamKeys.list(req.email) }));
app.delete("/api/stream-keys", requireUser, (req, res) => { streamKeys.forget(req.email); res.json({ ok: true }); });
attachLive(server, { keys: streamKeys, userFor: (req) => {
  let email;
  const refuse = { status: () => refuse, json: () => {} };
  requireUser(req, refuse, () => (email = req.email));
  return email;
} });
