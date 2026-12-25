// Follow an object: the selected layer moves with whatever is under its centre. Runs in the browser, free.
(() => {
  const R = 12, SEARCH = 24; // patch and search distance, in pixels of the small working copy

  // Grey values around a point, with the average removed so lighting changes matter less.
  function patch(g, w, cx, cy) {
    const out = new Float32Array((2 * R + 1) ** 2);
    let i = 0, sum = 0;
    for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) sum += out[i++] = g[(cy + y) * w + cx + x];
    for (let k = 0; k < out.length; k++) out[k] -= sum / out.length;
    return out;
  }
  const spread = (p) => p.reduce((s, v) => s + Math.abs(v), 0) / p.length;

  // Best match near the last position. score is the average difference: lower is better.
  function find(g, w, h, template, x, y) {
    let best = { score: Infinity };
    const lo = (v) => Math.max(R, v - SEARCH), hi = (v, max) => Math.min(max - R - 1, v + SEARCH);
    for (let cy = lo(y); cy <= hi(y, h); cy++) for (let cx = lo(x); cx <= hi(x, w); cx++) {
      const p = patch(g, w, cx, cy);
      let d = 0;
      for (let k = 0; k < p.length; k++) d += Math.abs(p[k] - template[k]);
      // A tiny cost for distance, so equal matches stay where they were.
      const score = d / p.length + Math.hypot(cx - x, cy - y) * 0.01;
      if (score < best.score) best = { x: cx, y: cy, score };
    }
    return best;
  }

  // The most detailed spot inside a box, preferring its middle. Plain centres (a white cup) cannot be followed.
  function best(g, w, h, box) {
    const inside = (v, max) => Math.round(Math.min(max - R - 1, Math.max(R, v)));
    const at = (u, v) => { const x = inside(box.x + box.w * u, w), y = inside(box.y + box.h * v, h); return { x, y, spread: spread(patch(g, w, x, y)) }; };
    let top = at(0.5, 0.5);
    if (top.spread >= 12) return top;
    for (const u of [0.15, 0.3, 0.5, 0.7, 0.85]) for (const v of [0.15, 0.3, 0.5, 0.7, 0.85]) {
      const p = at(u, v);
      if (p.spread > top.spread) top = p;
    }
    return top;
  }

  // New keyframes: the tracked positions, keeping the layer's own fades, pops and size changes.
  function merge(layer, from, points, sample, setKey) {
    const where = (t) => {
      const i = points.findIndex((p) => p.t >= t);
      if (i <= 0) return i ? points.at(-1) : points[0];
      const a = points[i - 1], b = points[i], n = (t - a.t) / (b.t - a.t);
      return { x: a.x + (b.x - a.x) * n, y: a.y + (b.y - a.y) * n };
    };
    const start = points[0].t, own = layer.keys ?? [];
    const times = [...new Set([...points.map((p) => p.t), ...own.map((k) => k.t).filter((t) => t > start + 0.04)])].sort((a, b) => a - b);
    let keys = own.filter((k) => k.t < start - 0.04);
    for (const t of times) {
      const pose = own.length ? sample(layer, t) : from, { x, y } = where(t);
      keys = setKey(keys, t, { ...pose, x, y }, "linear");
    }
    return keys;
  }

  // Drops points that a straight line between their neighbours already covers.
  function thin(points, tolerance) {
    if (points.length < 3) return points;
    const a = points[0], b = points.at(-1);
    let worst = 0, at = 0;
    for (let i = 1; i < points.length - 1; i++) {
      const n = (points[i].t - a.t) / (b.t - a.t);
      const d = Math.hypot(points[i].x - a.x - (b.x - a.x) * n, points[i].y - a.y - (b.y - a.y) * n);
      if (d > worst) { worst = d; at = i; }
    }
    return worst <= tolerance ? [a, b] : [...thin(points.slice(0, at + 1), tolerance), ...thin(points.slice(at), tolerance).slice(1)];
  }

  globalThis.tracker = { patch, spread, find, thin, best, merge, R };
  if (typeof document === "undefined") return;

  const button = document.getElementById("follow"), video = document.getElementById("video");
  const say = (t) => (document.getElementById("note").textContent = t);
  const seek = (t) => new Promise((done) => {
    if (Math.abs(video.currentTime - t) < 0.001) return done();
    video.addEventListener("seeked", done, { once: true });
    video.currentTime = t;
  });

  // Follows from the current moment. `box` (shares of the picture) is what to watch; without it,
  // whatever is under the layer's centre. `at` moves the layer there first. Returns { ok, message, lost }.
  async function follow(id, { box, at } = {}) {
    const layer = layers.timeline.layers().find((l) => l.id === id);
    const no = (message) => ({ ok: false, message });
    if (!video.videoWidth || video.hidden) return no("Following works on videos.");
    if (!layer) return no("Select a layer and drag it onto the object first.");
    video.pause();
    const start = video.currentTime, from = { ...layer, ...animation.sample(layer, start), ...at };
    const w = Math.min(360, video.videoWidth), k = video.videoWidth / w, h = Math.round(video.videoHeight / k);
    const c = Object.assign(document.createElement("canvas"), { width: w, height: h }), ctx = c.getContext("2d", { willReadFrequently: true });
    const grey = () => {
      ctx.drawImage(video, 0, 0, w, h);
      const d = ctx.getImageData(0, 0, w, h).data, g = new Float32Array(w * h);
      for (let i = 0; i < g.length; i++) g[i] = 0.3 * d[i * 4] + 0.59 * d[i * 4 + 1] + 0.11 * d[i * 4 + 2];
      return g;
    };
    await seek(start);
    const first = grey();
    let x = Math.round(from.x / k), y = Math.round(from.y / k);
    if (box) ({ x, y } = best(first, w, h, { x: box.x * w, y: box.y * h, w: box.w * w, h: box.h * h }));
    if (x < R || y < R || x >= w - R || y >= h - R) return no("Move the layer further from the edge of the picture.");
    let template = patch(first, w, x, y);
    if (spread(template) < 6) return no("That spot is too plain to follow. Put the layer on an edge or detail.");
    const x0 = x, y0 = y, points = [{ t: start, x: from.x, y: from.y }], limit = Math.max(8, spread(template) * 0.8);
    let lost = false;
    for (let t = start + 1 / 12; t < video.duration && !lost; t += 1 / 12) {
      await seek(t);
      const g = grey(), m = find(g, w, h, template, x, y);
      if (!(m.score <= limit)) { lost = true; break; }
      ({ x, y } = m);
      // Let the pattern change slowly as the object turns, only when the match is good.
      if (m.score < limit / 2) { const now = patch(g, w, x, y); template = template.map((v, i) => v * 0.9 + now[i] * 0.1); }
      points.push({ t, x: from.x + (x - x0) * k, y: from.y + (y - y0) * k });
      say(`Following… ${Math.round((t / video.duration) * 100)}%`);
    }
    await seek(start);
    if (!layers.timeline.layers().includes(layer) || points.length < 2) return no("Could not follow that spot.");
    layer.keys = merge(layer, from, thin(points, 2 * k), animation.sample, animation.setKey);
    Object.assign(layer, animation.sample(layer, start), { toX: null, toY: null });
    layers.timeline.commit();
    const end = points.at(-1).t.toFixed(1);
    return { ok: true, lost, message: lost ? `Followed to ${end}s, then lost it. Go there, drag the layer back onto the object and follow again.` : "Followed to the end. Play it to check; undo removes it." };
  }
  globalThis.tracker.follow = follow;

  button.onclick = async () => {
    button.disabled = true;
    say((await follow(layers.timeline.selected())).message);
    button.disabled = false;
  };
})();
