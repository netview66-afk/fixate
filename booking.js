// Booked live sessions on rented GPUs. A pod is started before the booking, reused by the next one, and deleted after.
import { createHmac, randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { requireUser, charge, spend, refund } from "./accounts.js";
import { deliver } from "./email.js";

const MIN = 60_000;
export const LEAD = 30 * MIN; // start the pod this long before the booking
export const GRACE = 15 * MIN; // no-show and late-pod limit
export const SLOT = 30 * MIN;

export function config(env = process.env) {
  const tiers = {};
  for (const [id, label] of [["standard", "Standard"], ["premium", "Premium"]]) {
    const key = id.toUpperCase();
    const t = { id, label, gpu: env[`BOOK_GPU_${key}`], volume: env[`BOOK_VOLUME_${key}`], dataCenter: env[`BOOK_DATACENTER_${key}`],
      price: Math.floor(Number(env[`BOOK_CREDITS_${key}`])), fps: Number(env[`BOOK_FPS_${key}`]) || 24 }; // price is per 30 minutes
    // A second data center with the same GPU, used when the first has no card free.
    const spare = { volume: env[`BOOK_VOLUME_${key}_2`], dataCenter: env[`BOOK_DATACENTER_${key}_2`] };
    if (spare.volume && spare.dataCenter) t.spare = spare;
    if (t.gpu && t.volume && t.dataCenter && t.price > 0) tiers[id] = t;
  }
  return { tiers, maxPods: Number(env.BOOK_MAX_PODS) || 2, prefix: env.BOOK_POD_PREFIX || "ls-book-",
    image: env.BOOK_IMAGE, key: env.RUNPOD_API_KEY, secret: env.WORKER_SECRET ?? "",
    voice: env.BOOK_VOICE === "1", stuck: Number(env.BOOK_STUCK_MINUTES ?? 15) * MIN, // 0 never replaces a slow pod
    chunkMs: Number(env.VOICE_CHUNK_MS) || undefined, // only for volumes installed with setup-all.sh
    width: Number(env.JOY_WIDTH) || 840, height: Number(env.JOY_HEIGHT) || 480 };
}
export const ready = (c) => Boolean(c.key && c.image && c.secret.length >= 24 && Object.keys(c.tiers).length);

// The names (never the values) of the settings still needed before anyone can book.
export function missing(c) {
  const need = [["RUNPOD_API_KEY", c.key], ["BOOK_IMAGE", c.image], ["WORKER_SECRET (24 or more characters)", c.secret.length >= 24],
    ["at least one of STANDARD or PREMIUM, with BOOK_GPU_, BOOK_VOLUME_, BOOK_DATACENTER_ and BOOK_CREDITS_", Object.keys(c.tiers).length]];
  return need.filter(([, set]) => !set).map(([name]) => name);
}

export function runpod(c, send = fetch) {
  const call = async (path, options = {}) => {
    const r = await send(`https://api.runpod.io/v2${path}`, { ...options, signal: AbortSignal.timeout(60_000),
      headers: { authorization: `Bearer ${c.key}`, "content-type": "application/json" } });
    if (r.status === 404 && options.method === "DELETE") return {};
    const data = r.status === 204 ? {} : await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`Runpod ${r.status}: ${data.detail ?? "no detail"}`);
    return data;
  };
  return {
    create: async (tier, again) => {
      const start = async (place) => (await call("/pods", { method: "POST", body: JSON.stringify({
      name: `${c.prefix}${tier.id}`, image: c.image, gpu: { id: tier.gpu, count: 1 }, cloud: "SECURE", disk: 40, ports: ["8000/http", "8004/http", "8005/http", ...(c.voice ? ["8003/http"] : [])], // 8004 is LivePortrait, 8005 PersonaLive
      dataCenterIds: [place.dataCenter], mounts: { network: [{ volumeId: place.volume, path: "/workspace" }] },
      cmd: ["bash", "-c", "bash /workspace/start.sh; exec sleep infinity"] }) })).id;
      // A replacement starts in the other data center, in case the first volume is the problem.
      const [first, second] = again && tier.spare ? [tier.spare, tier] : [tier, tier.spare];
      try { return await start(first); }
      catch (e) {
        if (!second) throw e;
        console.error(`${e.message}. Trying ${second.dataCenter}.`);
        return start(second);
      }
    },
    remove: (id) => call(`/pods/${encodeURIComponent(id)}`, { method: "DELETE" }),
    list: async () => (await call("/pods")).pods ?? [],
    // The voice worker has no ready page, but its web server answering "not found" shows it is running.
    speaking: async (id) => {
      const r = await send(`https://${id}-8003.proxy.runpod.net/ready`, { signal: AbortSignal.timeout(8000) }).catch(() => null);
      return r?.ok === true || (r?.status === 404 && (await r.text().catch(() => "")).trim() === "404: Not Found");
    },
    healthy: async (id) => (await send(`https://${id}-8000.proxy.runpod.net/ready`, { signal: AbortSignal.timeout(8000) }).catch(() => null))?.ok === true,
  };
}

export function bookings({ db, cloud, c, pay, remind, alert, now = Date.now }) {
  const warned = new Set();
  // Problems that cost money or sales are sent to the owner, once each.
  const warn = (what, e) => {
    console.error(e.message);
    if (!alert || warned.has(what)) return;
    warned.add(what);
    Promise.resolve(alert(`${what}\n\n${e.message}`)).catch((x) => console.error(x.message));
  };
  db.exec("CREATE TABLE IF NOT EXISTS bookings (id TEXT PRIMARY KEY, email TEXT, tier TEXT, start INTEGER, finish INTEGER, paid INTEGER, back INTEGER DEFAULT 0, status TEXT DEFAULT 'booked', pod TEXT, joined INTEGER)");
  db.exec("CREATE TABLE IF NOT EXISTS pods (id TEXT PRIMARY KEY, tier TEXT, made INTEGER, ready INTEGER)");
  try { db.exec("ALTER TABLE bookings ADD COLUMN reminded INTEGER DEFAULT 0"); } catch {} // already there
  for (const column of ["bookings ADD COLUMN retried INTEGER DEFAULT 0", "pods ADD COLUMN voice INTEGER"])
    try { db.exec(`ALTER TABLE ${column}`); } catch {} // already there
  const q = (sql) => db.prepare(sql);
  const OPEN = "status IN ('booked','live')";
  const open = () => q(`SELECT * FROM bookings WHERE ${OPEN} ORDER BY start`).all();
  const get = (id) => q("SELECT * FROM bookings WHERE id = ?").get(id);
  const overlap = (a, b) => a.start < b.finish && b.start < a.finish;

  // The most pods needed at any moment inside [start, finish), counting the bookings already sold.
  const busiest = (start, finish) => {
    const others = open().filter((b) => overlap(b, { start, finish }));
    return Math.max(0, ...[start, ...others.map((b) => b.start).filter((t) => t > start)].map((t) => others.filter((b) => b.start <= t && t < b.finish).length));
  };

  // Money goes back once: the status change and the refund happen together.
  const close = (b, status, amount) => {
    const back = Math.min(b.paid - b.back, Math.max(0, Math.floor(amount)));
    if (!q(`UPDATE bookings SET status = ?, back = back + ? WHERE id = ? AND ${OPEN}`).run(status, back, b.id).changes) return false;
    if (back) pay.refund(b.email, back);
    return true;
  };

  function book(email, { tier, start, minutes }, paid) {
    const t = c.tiers[tier], finish = start + minutes * MIN;
    if (!t || ![30, 60, 90, 120].includes(minutes) || !Number.isInteger(start) || start % SLOT) return { error: "Choose a time and length from the list." };
    if (start < now() + LEAD) return { error: "Book at least 30 minutes ahead, so we can get your session ready." };
    if (start > now() + 14 * 86_400_000) return { error: "Bookings open 14 days ahead." };
    if (open().some((b) => b.email === email && overlap(b, { start, finish }))) return { error: "You already have a booking at that time." };
    if (busiest(start, finish) >= c.maxPods) return { error: "That time is full. Choose another." };
    const price = paid(t.price * (minutes / 30));
    if (price === null) return { error: "Not enough credits. Buy more." };
    const id = randomBytes(9).toString("base64url");
    q("INSERT INTO bookings (id, email, tier, start, finish, paid) VALUES (?, ?, ?, ?, ?, ?)").run(id, email, tier, start, finish, price);
    return { id };
  }

  function cancel(email, id) {
    const b = get(id);
    if (!b || b.email !== email || b.status !== "booked") return { error: "That booking cannot be cancelled." };
    if (b.pod || now() >= b.start - LEAD) return { error: "We are already getting your session ready, so this booking can no longer be cancelled." };
    close(b, "cancelled", b.paid);
    return {};
  }

  let running = false;
  async function tick() {
    if (running) return;
    running = true;
    try {
      for (const b of open()) {
        const pod = b.pod && q("SELECT * FROM pods WHERE id = ?").get(b.pod);
        if (b.status === "booked" && !pod?.ready && now() >= b.start + GRACE) close(b, "failed", b.paid); // our fault: all of it back
        else if (now() >= b.finish) close(b, pod?.ready ? "done" : "failed", pod?.ready ? 0 : b.paid);
        else if (b.status === "booked" && pod?.ready && now() >= Math.max(b.start, pod.ready) + GRACE) close(b, "noshow", 0);
      }
      // One reminder, in the hour before the start. A failed email does not hold up the computers.
      for (const b of open()) {
        if (!remind || b.status !== "booked" || b.start - now() > 60 * MIN || now() >= b.start) continue;
        if (q("UPDATE bookings SET reminded = 1 WHERE id = ? AND reminded = 0").run(b.id).changes)
          Promise.resolve(remind(b.email, Math.ceil((b.start - now()) / MIN))).catch((e) => console.error(e.message));
      }
      // A pod that is still not ready after a long wait is replaced, once for each booking.
      for (const p of c.stuck ? q("SELECT * FROM pods WHERE ready IS NULL AND made <= ?").all(now() - c.stuck) : []) {
        const waiting = open().filter((b) => b.pod === p.id);
        if (!waiting.length || waiting.some((b) => b.retried) || await cloud.healthy(p.id)) continue;
        try { await cloud.remove(p.id); } catch (e) { warn(`Pod ${p.id} is stuck and could not be deleted. Check Runpod.`, e); continue; }
        q("DELETE FROM pods WHERE id = ?").run(p.id);
        for (const b of waiting) q("UPDATE bookings SET pod = NULL, retried = 1 WHERE id = ?").run(b.id);
        warn(`Pod ${p.id} was stuck, so it is being replaced.`, new Error("It did not become ready in time."));
      }
      // Give each booking that is due a pod: a free one of the same kind first, then a new one.
      for (const b of open()) {
        if (b.pod || now() < b.start - LEAD || !c.tiers[b.tier]) continue;
        const taken = open().filter((o) => o.pod && o.id !== b.id && overlap(o, b)).map((o) => o.pod);
        let id = q("SELECT id FROM pods WHERE tier = ?").all(b.tier).find((p) => !taken.includes(p.id))?.id;
        if (!id) {
          if (q("SELECT COUNT(*) AS n FROM pods").get().n >= c.maxPods) continue;
          try { id = await cloud.create(c.tiers[b.tier], Boolean(b.retried)); } catch (e) { warn(`No pod yet for booking ${b.id}. The app keeps trying.`, e); continue; }
          q("INSERT INTO pods (id, tier, made) VALUES (?, ?, ?)").run(id, b.tier, now());
        }
        q(`UPDATE bookings SET pod = ? WHERE id = ? AND ${OPEN}`).run(id, b.id);
      }
      for (const p of q("SELECT * FROM pods WHERE ready IS NULL").all())
        if (await cloud.healthy(p.id)) q("UPDATE pods SET ready = ? WHERE id = ?").run(now(), p.id);
      // The voice starts separately from the video, so it is checked separately.
      for (const p of c.voice ? q("SELECT * FROM pods WHERE ready IS NOT NULL AND voice IS NULL").all() : []) {
        if (await cloud.speaking(p.id)) q("UPDATE pods SET voice = ? WHERE id = ?").run(now(), p.id);
        else if (now() - p.ready >= 5 * MIN) warn(`The voice has not started on pod ${p.id}.`, new Error("Video is ready but port 8003 does not answer."));
      }
      // Ready after the booked start: give back the minutes that were lost.
      for (const b of open()) {
        const at = b.pod && q("SELECT ready FROM pods WHERE id = ?").get(b.pod)?.ready;
        const owed = at > b.start ? Math.floor((b.paid * Math.min(at - b.start, b.finish - b.start)) / (b.finish - b.start)) : 0;
        if (owed > b.back && q("UPDATE bookings SET back = ? WHERE id = ? AND back = ?").run(owed, b.id, b.back).changes) pay.refund(b.email, owed - b.back);
      }
      // A pod nobody is waiting for costs money, so it is deleted. A failed delete is tried again.
      for (const p of q(`SELECT id FROM pods WHERE id NOT IN (SELECT pod FROM bookings WHERE pod IS NOT NULL AND ${OPEN})`).all())
        try { await cloud.remove(p.id); q("DELETE FROM pods WHERE id = ?").run(p.id); } catch (e) { warn(`Pod ${p.id} could not be deleted and may still be charging you. Check Runpod.`, e); }
      // Pods with our name that we have no record of, for example after a crash part-way through starting one.
      try {
        const known = new Set(q("SELECT id FROM pods").all().map((p) => p.id));
        for (const p of await cloud.list()) if (p.name?.startsWith(c.prefix) && !known.has(p.id)) await cloud.remove(p.id);
      } catch (e) { console.error(e.message); }
    } finally { running = false; }
  }

  // The booking the caller may use right now, with its ready pod.
  function live(email, id) {
    const b = get(id);
    if (!b || b.email !== email || !["booked", "live"].includes(b.status)) return { error: "This booking is not open." };
    if (now() < b.start) return { error: "Your time has not started yet." };
    if (now() >= b.finish) return { error: "This booking has ended." };
    const pod = b.pod && q("SELECT * FROM pods WHERE id = ?").get(b.pod);
    if (!pod?.ready) return { error: "We are still getting your session ready. Try again in a minute. You get credits back for the wait." };
    return { b, pod };
  }
  // A one-time pass for that pod, good until the booking ends. Nothing more is charged.
  function pass(engine, finish) {
    const seconds = Math.floor((finish - now()) / 1000);
    const body = `${Math.floor(now() / 1000) + 30}.${seconds}.${randomBytes(12).toString("hex")}`;
    return { token: `${body}.${createHmac("sha256", c.secret).update(`${engine}.${body}`).digest("hex")}`, maxSeconds: seconds };
  }

  function join(email, id, engine) {
    const { b, pod, error } = live(email, id);
    if (error) return { error };
    q("UPDATE bookings SET status = 'live', joined = COALESCE(joined, ?) WHERE id = ?").run(now(), id);
    if (engine === "persona") return { url: `wss://${pod.id}-8005.proxy.runpod.net/ws`, ...pass("persona", b.finish), video: { width: 832, height: 480, fps: 20 } };
    if (engine === "portrait") return { url: `wss://${pod.id}-8004.proxy.runpod.net/ws`, ...pass("character", b.finish), video: { width: 832, height: 480, fps: 20 } };
    return { url: `wss://${pod.id}-8000.proxy.runpod.net/ws`, ...pass("joy", b.finish),
      video: { width: c.width, height: c.height, fps: c.tiers[b.tier]?.fps ?? 24 } };
  }

  function voice(email, id) {
    if (!c.voice) return { error: "AI voice is not part of bookings yet." };
    const { b, pod, error } = live(email, id);
    if (error) return { error };
    if (!pod.voice) return { error: "The AI voice is still starting. Try again in a minute." };
    return { url: `wss://${pod.id}-8003.proxy.runpod.net/ws`, ...pass("voice", b.finish), sampleRate: 22050, chunkMs: c.chunkMs };
  }

  const mine = (email) => q("SELECT b.id, b.tier, b.start, b.finish, b.paid, b.back, b.status, b.pod, p.ready FROM bookings b LEFT JOIN pods p ON p.id = b.pod WHERE email = ? ORDER BY start DESC LIMIT 20").all(email)
    .map(({ pod, ready, ...b }) => ({ ...b, preparing: Boolean(pod) && !ready, ready: Boolean(ready),
      cancellable: b.status === "booked" && !pod && now() < b.start - LEAD }));

  return { book, cancel, join, voice, mine, tick };
}

export function bookingRoutes(app) {
  const c = config();
  if (!ready(c)) {
    console.log(`Booking is off. Missing server settings: ${missing(c).join(", ")}`);
    return app.get("/api/bookings", requireUser, (req, res) => res.json({ on: false }));
  }
  const db = new DatabaseSync("data/app.db");
  const remind = process.env.EMAIL_API_KEY && process.env.EMAIL_FROM && ((email, minutes) => deliver(email, "Your live session starts soon",
    `Your booked live session starts in about ${minutes} minutes.\n\nOpen ${process.env.BASE_URL || "http://localhost:3000"}/book.html and press Join now at your time.\nIf you have not joined within 15 minutes of the start, the session closes and there is no refund.`));
  const alert = process.env.EMAIL_API_KEY && process.env.EMAIL_FROM && process.env.ALERT_EMAIL
    && ((text) => deliver(process.env.ALERT_EMAIL, "Booking problem", text));
  const b = bookings({ db, cloud: runpod(c), c, remind, alert, pay: { refund: (email, amount) => refund({ email }, amount) } });
  setInterval(() => b.tick().catch((e) => console.error(e.message)), 30_000).unref();
  b.tick().catch((e) => console.error(e.message));
  const reply = (res, out) => res.status(out.error ? 409 : 200).json(out);
  app.get("/api/bookings", requireUser, (req, res) => res.json({ on: true, voice: c.voice, mine: b.mine(req.email),
    tiers: Object.values(c.tiers).map(({ id, label, price }) => ({ id, label, price })) }));
  app.post("/api/bookings", requireUser, (req, res) => reply(res, b.book(req.email,
    { tier: String(req.body?.tier), start: Number(req.body?.start), minutes: Number(req.body?.minutes) },
    (price) => { const amount = charge(req.user, price); return spend(req.user, amount) ? amount : null; })));
  app.post("/api/bookings/:id/cancel", requireUser, (req, res) => reply(res, b.cancel(req.email, String(req.params.id))));
  app.post("/api/bookings/:id/voice", requireUser, (req, res) => reply(res, b.voice(req.email, String(req.params.id))));
  app.post("/api/bookings/:id/join", requireUser, (req, res) => reply(res, b.join(req.email, String(req.params.id), String(req.query.engine ?? ""))));
}
