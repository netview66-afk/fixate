import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { bookings, config, runpod, LEAD, GRACE, SLOT } from "../booking.js";

const c = config({ BOOK_GPU_STANDARD: "gpu", BOOK_VOLUME_STANDARD: "vol", BOOK_DATACENTER_STANDARD: "dc", BOOK_CREDITS_STANDARD: "100",
  BOOK_IMAGE: "img", RUNPOD_API_KEY: "k", WORKER_SECRET: "x".repeat(32), BOOK_MAX_PODS: "2" });
const T = SLOT * 1_000_000; // a slot boundary

function setup() {
  const s = { now: T - 4 * SLOT, pods: new Map(), made: 0, healthy: true, stock: true, credits: {} };
  const cloud = {
    create: async (t) => { if (!s.stock) throw new Error("no instances"); const id = `p${++s.made}`; s.pods.set(id, { id, name: `ls-book-${t.id}` }); return id; },
    remove: async (id) => s.pods.delete(id), list: async () => [...s.pods.values()], healthy: async () => s.healthy, speaking: async () => s.healthy,
  };
  s.b = bookings({ db: new DatabaseSync(":memory:"), cloud, c, now: () => s.now, pay: { refund: (e, n) => (s.credits[e] = (s.credits[e] ?? 0) + n) } });
  s.book = (email, start = T, minutes = 60) => s.b.book(email, { tier: "standard", start, minutes }, (price) => price);
  s.at = async (time) => { s.now = time; await s.b.tick(); };
  return s;
}

test("overlapping bookings get their own pod, up to the limit", async () => {
  const s = setup();
  assert.ok(s.book("a").id);
  assert.ok(s.book("b").id);
  assert.match(s.book("c").error, /full/);
  assert.ok(s.book("c", T + 2 * SLOT).id); // after them
  await s.at(T - LEAD);
  assert.equal(s.pods.size, 2);
});

test("the next booking reuses the pod, and it is deleted when nobody is left", async () => {
  const s = setup();
  s.book("a"); const second = s.book("b", T + 2 * SLOT).id;
  await s.at(T - LEAD);
  s.b.join("a", "nope");
  await s.at(T + 2 * SLOT - LEAD);
  await s.at(T + 2 * SLOT);
  assert.equal(s.made, 1);
  assert.ok(s.b.join("b", second).url.includes("p1-8000"));
  await s.at(T + 4 * SLOT);
  assert.equal(s.pods.size, 0);
});

test("a no-show loses the fee and the pod stops", async () => {
  const s = setup();
  s.book("a");
  await s.at(T - LEAD);
  await s.at(T + GRACE);
  assert.equal(s.b.mine("a")[0].status, "noshow");
  assert.equal(s.pods.size, 0);
  assert.equal(s.credits.a, undefined);
});

test("no computer means a full refund, once; a late one refunds the lost minutes", async () => {
  const s = setup();
  s.stock = false; s.book("a");
  await s.at(T - LEAD); await s.at(T + GRACE); await s.at(T + GRACE);
  assert.equal(s.credits.a, 200);
  const late = setup();
  late.healthy = false; const id = late.book("a").id;
  await late.at(T - LEAD);
  late.healthy = true;
  await late.at(T + 6 * 60_000); await late.at(T + 7 * 60_000);
  assert.equal(late.credits.a, 20); // 6 of 60 minutes
  assert.ok(late.b.join("a", id).token);
});

test("cancelling is free only before the computer is prepared, and only for the owner", async () => {
  const s = setup();
  const id = s.book("a").id;
  assert.ok(s.b.cancel("b", id).error);
  assert.deepEqual(s.b.cancel("a", id), {});
  assert.equal(s.credits.a, 200);
  const other = s.book("a").id;
  await s.at(T - LEAD);
  assert.ok(s.b.cancel("a", other).error);
});

test("a stray pod with our name is deleted, others are left alone", async () => {
  const s = setup();
  s.pods.set("lost", { id: "lost", name: "ls-book-standard" });
  s.pods.set("mine", { id: "mine", name: "my-training-pod" });
  await s.at(s.now);
  assert.deepEqual([...s.pods.keys()], ["mine"]);
});

test("the pod request follows Runpod's v2 shape", async () => {
  let sent;
  await runpod(c, async (url, o) => { sent = { url, ...JSON.parse(o.body) }; return { ok: true, status: 201, json: async () => ({ id: "x" }) }; }).create(c.tiers.standard);
  assert.equal(sent.url, "https://api.runpod.io/v2/pods");
  assert.deepEqual(sent.gpu, { id: "gpu", count: 1 });
  assert.deepEqual(sent.mounts.network, [{ volumeId: "vol", path: "/workspace" }]);
});

test("voice comes from the booked pod, only to its owner and only when switched on", async () => {
  const s = setup();
  const id = s.book("a").id;
  await s.at(T - LEAD); await s.at(T);
  assert.match(s.b.voice("a", id).error, /not part/);
  c.voice = true;
  try {
    await s.at(T);
    assert.ok(s.b.voice("a", id).url.includes("p1-8003"));
    assert.ok(s.b.voice("someone else", id).error);
    let sent;
    await runpod(c, async (url, o) => { sent = JSON.parse(o.body); return { ok: true, status: 201, json: async () => ({ id: "x" }) }; }).create(c.tiers.standard);
    assert.deepEqual(sent.ports, ["8000/http", "8004/http", "8005/http", "8003/http"]);
  } finally { c.voice = false; }
});

test("one reminder is sent in the hour before a booking", async () => {
  const sent = [], at = 1_800_000_000_000;
  let now = at - 3 * 3_600_000;
  const cloud = { create: async () => "p1", remove: async () => {}, list: async () => [], healthy: async () => false };
  const b = bookings({ db: new DatabaseSync(":memory:"), cloud, now: () => now, pay: { refund() {} }, remind: (email, minutes) => sent.push([email, minutes]),
    c: { tiers: { standard: { id: "standard", price: 1 } }, maxPods: 1, prefix: "x-" } });
  assert.ok(b.book("a@b.co", { tier: "standard", start: at, minutes: 30 }, (price) => price).id);
  await b.tick();
  assert.equal(sent.length, 0);
  now = at - 45 * 60_000;
  await b.tick();
  await b.tick();
  assert.deepEqual(sent, [["a@b.co", 45]]);
});

test("the second data center is used when the first has no card", async () => {
  const { config, runpod } = await import("../booking.js");
  const c = config({ BOOK_IMAGE: "img", RUNPOD_API_KEY: "k", WORKER_SECRET: "x".repeat(32), BOOK_GPU_PREMIUM: "b200", BOOK_VOLUME_PREMIUM: "v1", BOOK_DATACENTER_PREMIUM: "A", BOOK_CREDITS_PREMIUM: "10", BOOK_VOLUME_PREMIUM_2: "v2", BOOK_DATACENTER_PREMIUM_2: "B" });
  const tried = [];
  const cloud = runpod(c, async (url, options) => {
    const body = JSON.parse(options.body);
    tried.push([body.dataCenterIds[0], body.mounts.network[0].volumeId, body.gpu.id]);
    return tried.length === 1 ? { ok: false, status: 500, json: async () => ({ detail: "no card" }) } : { ok: true, status: 201, json: async () => ({ id: "p2" }) };
  });
  assert.equal(await cloud.create(c.tiers.premium), "p2");
  assert.deepEqual(tried, [["A", "v1", "b200"], ["B", "v2", "b200"]]);
});

test("a stuck pod is replaced once, and voice is checked on its own", async () => {
  const { bookings, config, SLOT } = await import("../booking.js");
  const { DatabaseSync } = await import("node:sqlite");
  const c = config({ BOOK_IMAGE: "img", RUNPOD_API_KEY: "k", WORKER_SECRET: "x".repeat(32), BOOK_VOICE: "1", BOOK_GPU_PREMIUM: "g", BOOK_VOLUME_PREMIUM: "v", BOOK_DATACENTER_PREMIUM: "A", BOOK_CREDITS_PREMIUM: "10" });
  const start = SLOT * 1_000_000;
  let now = start - 2 * SLOT, made = 0, video = false, voice = false;
  const cloud = { create: async () => `p${++made}`, remove: async () => {}, list: async () => [], healthy: async () => video, speaking: async () => voice };
  const b = bookings({ db: new DatabaseSync(":memory:"), cloud, c, pay: { refund: () => {} }, now: () => now });
  const { id } = b.book("a@b.co", { tier: "premium", start, minutes: 30 }, (price) => price);
  now = start - SLOT; await b.tick();
  now += 16 * 60_000; await b.tick();
  assert.equal(made, 2);
  now += 16 * 60_000; await b.tick();
  assert.equal(made, 2, "only one replacement");
  video = true; now = start; await b.tick();
  assert.match(b.voice("a@b.co", id).error, /still starting/);
  voice = true; await b.tick();
  assert.match(b.voice("a@b.co", id).url, /p2-8003/);
});
