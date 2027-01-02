// Tap to fix: put your real logo or words over what came out wrong in a photo. Free, all on this device.
(() => {
  const $ = (id) => document.getElementById(id);
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const make = (w, h) => el("canvas", { width: w, height: h });

  // Maps the unit square onto the four corners (top left, top right, bottom right, bottom left), and back.
  function mapping(p) {
    const [a, b, c, d] = p;
    const sx = a.x - b.x + c.x - d.x, sy = a.y - b.y + c.y - d.y, dx1 = b.x - c.x, dx2 = d.x - c.x, dy1 = b.y - c.y, dy2 = d.y - c.y;
    const den = dx1 * dy2 - dx2 * dy1 || 1e-9, g = (sx * dy2 - dx2 * sy) / den, h = (dx1 * sy - sx * dy1) / den;
    const m = [b.x - a.x + g * b.x, d.x - a.x + h * d.x, a.x, b.y - a.y + g * b.y, d.y - a.y + h * d.y, a.y, g, h, 1];
    const [A, B, C, D, E, F, G, H, I] = m;
    const n = [E * I - F * H, C * H - B * I, B * F - C * E, F * G - D * I, A * I - C * G, C * D - A * F, D * H - E * G, B * G - A * H, A * E - B * D];
    const through = (q, x, y) => { const w = q[6] * x + q[7] * y + q[8]; return [(q[0] * x + q[1] * y + q[2]) / w, (q[3] * x + q[4] * y + q[5]) / w]; };
    return { to: (u, v) => through(m, u, v), from: (x, y) => through(n, x, y) };
  }

  // photo and art are canvases. Returns a new canvas; neither input is changed.
  function compose(photo, art, quad, { bend = 0, wrap = 0, light = true, cover = false, opacity = 1 }) {
    const W = photo.width, H = photo.height, out = make(W, H), g = out.getContext("2d", { willReadFrequently: true });
    g.drawImage(photo, 0, 0);
    const image = g.getImageData(0, 0, W, H), px = image.data, map = mapping(quad);
    const at = (x, y) => (Math.min(H - 1, Math.max(0, Math.round(y))) * W + Math.min(W - 1, Math.max(0, Math.round(x)))) * 4;
    const pad = Math.abs(bend) * Math.hypot(quad[3].x - quad[0].x, quad[3].y - quad[0].y) + 2;
    const xs = quad.map((q) => q.x), ys = quad.map((q) => q.y);
    const x0 = Math.max(0, Math.floor(Math.min(...xs) - pad)), x1 = Math.min(W - 1, Math.ceil(Math.max(...xs) + pad));
    const y0 = Math.max(0, Math.floor(Math.min(...ys) - pad)), y1 = Math.min(H - 1, Math.ceil(Math.max(...ys) + pad));
    const original = new Uint8ClampedArray(px);
    // Cover the old one: blend in the colours found just outside each edge. Suits plain surfaces.
    // Each edge colour is the middle value of a few neighbours, so a speck outside is not smeared across.
    const STEPS = 128, rims = !cover ? [] : [(t) => [-0.06, t], (t) => [1.06, t], (t) => [t, -0.08], (t) => [t, 1.08]].map((rim) =>
      Array.from({ length: STEPS + 1 }, (_, n) => {
        const near = [-0.16, -0.12, -0.08, -0.04, 0, 0.04, 0.08, 0.12, 0.16].map((d) => at(...map.to(...rim(n / STEPS + d))));
        return [0, 1, 2].map((k) => near.map((j) => original[j + k]).sort((a, b) => a - b)[4]);
      }));
    if (cover) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const [u, v] = map.from(x, y);
      if (u < 0 || u > 1 || v < 0 || v > 1) continue;
      const edges = [[v, u], [v, 1 - u], [u, v], [u, 1 - v]], i = at(x, y);
      let total = 0; const sum = [0, 0, 0];
      edges.forEach(([along, far], side) => {
        const colour = rims[side][Math.round(along * STEPS)], w = 1 / (far + 0.02);
        total += w; for (let k = 0; k < 3; k++) sum[k] += colour[k] * w;
      });
      for (let k = 0; k < 3; k++) px[i + k] = sum[k] / total;
    }
    // The surface's light and shade, smoothed, so the new mark darkens and brightens with it.
    const surface = make(W, H), sg = surface.getContext("2d", { willReadFrequently: true });
    g.putImageData(image, 0, 0);
    sg.filter = `blur(${Math.max(2, Math.round((x1 - x0) / 25))}px)`;
    sg.drawImage(out, 0, 0);
    const soft = sg.getImageData(0, 0, W, H).data, luma = (d, i) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    let mean = 0, count = 0;
    for (let y = y0; y <= y1; y += 3) for (let x = x0; x <= x1; x += 3) { mean += luma(soft, at(x, y)); count++; }
    mean = mean / count || 1;
    const source = art.getContext("2d").getImageData(0, 0, art.width, art.height).data;
    const angle = wrap * 1.45;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      let [u, v] = map.from(x, y);
      if (u < 0 || u > 1) continue;
      const side = 2 * u - 1;
      v -= bend * (1 - side * side);
      if (v < 0 || v > 1) continue;
      if (angle) u = 0.5 + Math.asin(side * Math.sin(angle)) / (2 * angle); // squeezed towards the sides, as round things look
      const ax = u * (art.width - 1), ay = v * (art.height - 1), bx = Math.floor(ax), by = Math.floor(ay), fx = ax - bx, fy = ay - by;
      const c = [0, 0, 0, 0];
      for (const [dx, dy, w] of [[0, 0, (1 - fx) * (1 - fy)], [1, 0, fx * (1 - fy)], [0, 1, (1 - fx) * fy], [1, 1, fx * fy]]) {
        const j = (Math.min(art.height - 1, by + dy) * art.width + Math.min(art.width - 1, bx + dx)) * 4, a = (source[j + 3] / 255) * w;
        c[3] += a; for (let k = 0; k < 3; k++) c[k] += source[j + k] * a;
      }
      if (!c[3]) continue;
      const i = at(x, y), alpha = c[3] * opacity, shade = light ? Math.min(1.35, Math.max(0.35, luma(soft, i) / mean)) : 1;
      for (let k = 0; k < 3; k++) px[i + k] = px[i + k] * (1 - alpha) + (c[k] / c[3]) * shade * alpha;
    }
    g.putImageData(image, 0, 0);
    return out;
  }
  function match(photo, picked, text) {
    const xs = picked.map((p) => p.x), ys = picked.map((p) => p.y);
    const x0 = Math.max(0, Math.floor(Math.min(...xs))), y0 = Math.max(0, Math.floor(Math.min(...ys)));
    const w = Math.min(photo.width, Math.ceil(Math.max(...xs))) - x0, h = Math.min(photo.height, Math.ceil(Math.max(...ys))) - y0;
    if (w < 8 || h < 8) return null;
    const d = photo.getContext("2d").getImageData(x0, y0, w, h).data;
    const edge = [[], [], []];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!x || !y || x === w - 1 || y === h - 1) for (let k = 0; k < 3; k++) edge[k].push(d[(y * w + x) * 4 + k]);
    const bg = edge.map((c) => c.sort((a, b) => a - b)[c.length >> 1]);
    const far = (i) => Math.hypot(d[i] - bg[0], d[i + 1] - bg[1], d[i + 2] - bg[2]);
    let most = 0;
    for (let i = 0; i < d.length; i += 4) most = Math.max(most, far(i));
    if (most < 40) return null;
    let l = w, t = h, r = 0, b = 0, n = 0; const sum = [0, 0, 0];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (far(i) < most * 0.5) continue;
      l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y); n++;
      for (let k = 0; k < 3; k++) sum[k] += d[i + k];
    }
    const iw = r - l + 1, ih = b - t + 1, pad = Math.ceil(ih * 0.12) + 2;
    const ink = "#" + sum.map((v) => Math.round(v / n).toString(16).padStart(2, "0")).join("");
    const c = make(iw + pad * 2, ih + pad * 2), g = c.getContext("2d");
    g.font = `${n / (iw * ih) > 0.3 ? 800 : 500} 160px Bricolage, sans-serif`;
    const m = g.measureText(text), tw = m.actualBoundingBoxLeft + m.actualBoundingBoxRight, th = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
    g.fillStyle = ink;
    g.translate(pad, pad); g.scale(iw / tw, ih / th); g.fillText(text, m.actualBoundingBoxLeft, m.actualBoundingBoxAscent);
    const quad = [[l - pad, t - pad], [r + 1 + pad, t - pad], [r + 1 + pad, b + 1 + pad], [l - pad, b + 1 + pad]].map(([x, y]) => ({ x: x0 + x, y: y0 + y }));
    return { art: c, quad };
  }
  globalThis.tapFix = { compose, match, track: () => [] };
  if (!$("file")) return;

  globalThis.tapFix.track = () => track;
  const view = make(1, 1), field = (text, control) => el("label", {}, text, control);
  const logo = el("input", { type: "file", accept: "image/png,image/webp,image/jpeg" }), words = el("input", { maxLength: 40, placeholder: "Or type the correct words" });
  const colour = el("input", { type: "color", value: "#111111" });
  const slider = (min, max, value) => el("input", { type: "range", min, max, value });
  const bend = slider(-30, 30, 0), wrap = slider(0, 100, 0), strength = slider(20, 100, 100);
  const light = el("input", { type: "checkbox", checked: true }), cover = el("input", { type: "checkbox", checked: true });
  let picked = null; // the box the person drew round the old thing
  const say = el("p", { className: "hint" }); say.setAttribute("role", "status");
  let photo, art, quad, grab = null, hold = false, result;
  // Video: the clip, and where the four corners are at each moment.
  const FPS = 15, clip = el("video", { muted: true, playsInline: true, preload: "auto" });
  let isVideo = false, track = [], busy = false;
  const time = el("input", { type: "range", min: 0, value: 0, step: 1 });
  const seek = (t) => new Promise((done) => { if (Math.abs(clip.currentTime - t) < 0.001 && clip.readyState >= 2) return done(); clip.onseeked = () => done(); clip.currentTime = t; });
  const settings = () => ({ bend: bend.value / 100, wrap: wrap.value / 100, light: light.checked, cover: cover.checked, opacity: strength.value / 100 });
  // Draws the fix on one frame. Only the area around it is worked on, which keeps video quick.
  function patchFrame(g, frame, q) {
    g.drawImage(frame, 0, 0, photo.width, photo.height);
    if (!q || !art) return;
    const xs = q.map((p) => p.x), ys = q.map((p) => p.y), mx = (Math.max(...xs) - Math.min(...xs)) * 0.3 + 4, my = (Math.max(...ys) - Math.min(...ys)) * 0.6 + 4;
    const x = Math.max(0, Math.floor(Math.min(...xs) - mx)), y = Math.max(0, Math.floor(Math.min(...ys) - my));
    const w = Math.min(photo.width, Math.ceil(Math.max(...xs) + mx)) - x, h = Math.min(photo.height, Math.ceil(Math.max(...ys) + my)) - y;
    if (w < 4 || h < 4) return;
    const part = make(w, h);
    part.getContext("2d").drawImage(g.canvas, x, y, w, h, 0, 0, w, h);
    g.drawImage(compose(part, art, q.map((p) => ({ x: p.x - x, y: p.y - y })), settings()), x, y);
  }

  function artwork(source, w, h) {
    const k = Math.min(1, 900 / Math.max(w, h)), c = make(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
    c.getContext("2d").drawImage(source, 0, 0, c.width, c.height);
    return c;
  }
  function typed() {
    const c = make(10, 10), g = c.getContext("2d"), font = "800 160px Bricolage, sans-serif";
    g.font = font; c.width = Math.ceil(g.measureText(words.value).width) + 20; c.height = 200;
    Object.assign(g, { font, fillStyle: colour.value, textBaseline: "middle" }); g.fillText(words.value, 10, 105);
    return c;
  }
  // Reads the old words inside the picked box (colour, size, place), then makes the new ones to match.
  function matchOld() {
    const xs = picked.map((p) => p.x), ys = picked.map((p) => p.y);
    const x0 = Math.max(0, Math.floor(Math.min(...xs))), y0 = Math.max(0, Math.floor(Math.min(...ys)));
    const w = Math.min(photo.width, Math.ceil(Math.max(...xs))) - x0, h = Math.min(photo.height, Math.ceil(Math.max(...ys))) - y0;
    if (w < 8 || h < 8) return false;
    const d = photo.getContext("2d").getImageData(x0, y0, w, h).data;
    const edge = [[], [], []];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!x || !y || x === w - 1 || y === h - 1) for (let k = 0; k < 3; k++) edge[k].push(d[(y * w + x) * 4 + k]);
    const bg = edge.map((c) => c.sort((a, b) => a - b)[c.length >> 1]);
    const far = (i) => Math.hypot(d[i] - bg[0], d[i + 1] - bg[1], d[i + 2] - bg[2]);
    let most = 0;
    for (let i = 0; i < d.length; i += 4) most = Math.max(most, far(i));
    if (most < 40) return false;
    let l = w, t = h, r = 0, b = 0, n = 0; const sum = [0, 0, 0];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (far(i) < most * 0.5) continue;
      l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y); n++;
      for (let k = 0; k < 3; k++) sum[k] += d[i + k];
    }
    const iw = r - l + 1, ih = b - t + 1, pad = Math.ceil(ih * 0.12) + 2;
    colour.value = "#" + sum.map((v) => Math.round(v / n).toString(16).padStart(2, "0")).join("");
    const c = make(iw + pad * 2, ih + pad * 2), g = c.getContext("2d");
    g.font = `${n / (iw * ih) > 0.3 ? 800 : 500} 160px Bricolage, sans-serif`;
    const m = g.measureText(words.value), tw = m.actualBoundingBoxLeft + m.actualBoundingBoxRight, th = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
    g.fillStyle = colour.value;
    g.translate(pad, pad); g.scale(iw / tw, ih / th); g.fillText(words.value, m.actualBoundingBoxLeft, m.actualBoundingBoxAscent);
    art = c;
    quad = [[l - pad, t - pad], [r + 1 + pad, t - pad], [r + 1 + pad, b + 1 + pad], [l - pad, b + 1 + pad]].map(([x, y]) => ({ x: x0 + x, y: y0 + y }));
    return true;
  }
  // AI: finds a named thing, and changes what is in the box. Only the boxed area is sent and pasted back.
  let aiOut = null, working = false;
  const want = el("textarea", { rows: 2, maxLength: 300, placeholder: "e.g. change SALLE to SALE in the same font, or remove the cup" });
  const spoken = (text) => { say.textContent = text; };
  async function run(job) {
    if (working) return;
    if (!want.value.trim()) return spoken("Say what to find or change first.");
    if (isVideo) return spoken("This works on photos. For video, use the main prompt box.");
    working = findIt.disabled = change.disabled = true;
    try { await job(photo, want.value.trim()); }
    catch (e) { working = findIt.disabled = change.disabled = false; return spoken(e.message); }
    working = findIt.disabled = change.disabled = false;
  }
  const findIt = el("button", { type: "button", textContent: "Find it (1 credit)", onclick: () => run(async (still, target) => {
    const k = Math.min(1, 1024 / Math.max(still.width, still.height)), small = make(Math.round(still.width * k), Math.round(still.height * k));
    small.getContext("2d").drawImage(still, 0, 0, small.width, small.height);
    spoken("Looking…");
    const { box } = await api("/api/studio/locate", { target, data: small.toDataURL("image/jpeg", 0.85).split(",")[1] });
    if (!box) throw new Error("I could not find that. Drag a box round it instead.");
    if (still !== photo || !dialog.open) return;
    const x = box.x * still.width, y = box.y * still.height, x2 = x + box.w * still.width, y2 = y + box.h * still.height;
    quad = [[x, y], [x2, y], [x2, y2], [x, y2]].map(([a, b]) => ({ x: a, y: b }));
    picked = quad.map((q) => ({ ...q })); aiOut = art = null; draw();
  }) });
  const change = el("button", { type: "button", textContent: "Change with AI (15 credits)", onclick: () => run(async (still, text) => {
    if (!quad) throw new Error("Drag a box round the thing first, or use Find it.");
    const xs = quad.map((q) => q.x), ys = quad.map((q) => q.y), pad = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * 0.15 + 8;
    const x = Math.max(0, Math.floor(Math.min(...xs) - pad)), y = Math.max(0, Math.floor(Math.min(...ys) - pad));
    const w = Math.min(still.width, Math.ceil(Math.max(...xs) + pad)) - x, h = Math.min(still.height, Math.ceil(Math.max(...ys) + pad)) - y;
    const crop = make(w, h); crop.getContext("2d").drawImage(still, x, y, w, h, 0, 0, w, h);
    spoken("Changing it…");
    const prompt = `${text}. Erase the old one completely and rebuild the background behind it. Unless told otherwise, match its font, weight, colour, size, angle, lighting and texture exactly. Keep the framing and everything else unchanged.`;
    const out = await api("/api/studio/edit", { kind: "photo", mime: "image/png", prompt, data: crop.toDataURL("image/png").split(",")[1] });
    const img = await createImageBitmap(await (await fetch(`data:${out.mime};base64,${out.data}`)).blob());
    if (still !== photo || !dialog.open) return;
    // Soft edges, so the pasted area does not show a seam.
    const patch = make(w, h), g = patch.getContext("2d"), f = Math.max(2, Math.round(pad / 3));
    g.filter = `blur(${f / 2}px)`; g.fillRect(f, f, w - 2 * f, h - 2 * f); g.filter = "none";
    g.globalCompositeOperation = "source-in"; g.drawImage(img, 0, 0, w, h);
    aiOut = make(still.width, still.height);
    const whole = aiOut.getContext("2d"); whole.drawImage(still, 0, 0); whole.drawImage(patch, x, y);
    art = null; draw();
  }) });
  // Tap and move: list what is in the picture, tap one, drag it.
  let things = [], sel = null;
  const boxQuad = (b) => [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]].map(([x, y]) => ({ x: x * photo.width, y: y * photo.height }));
  // Cuts the thing out, dropping the plain colour around it, and fills the hole it leaves.
  function select(t) {
    const q = boxQuad(t.box), x = Math.round(q[0].x), y = Math.round(q[0].y), w = Math.max(2, Math.round(q[2].x - q[0].x)), h = Math.max(2, Math.round(q[2].y - q[0].y));
    const cut = make(w, h), g = cut.getContext("2d"); g.drawImage(photo, x, y, w, h, 0, 0, w, h);
    const image = g.getImageData(0, 0, w, h), d = image.data, edge = [[], [], []];
    for (let i = 0; i < w; i++) for (const j of [i, (h - 1) * w + i]) for (let k = 0; k < 3; k++) edge[k].push(d[j * 4 + k]);
    const bg = edge.map((c) => c.sort((a, b) => a - b)[c.length >> 1]);
    const far = (i) => Math.hypot(d[i] - bg[0], d[i + 1] - bg[1], d[i + 2] - bg[2]);
    // Only background reached from the edges is removed, so matching colours inside the thing stay.
    const todo = [], seen = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) if (i < w || i >= w * (h - 1) || i % w === 0 || i % w === w - 1) todo.push(i);
    while (todo.length) {
      const i = todo.pop();
      if (i < 0 || i >= w * h || seen[i] || far(i * 4) > 30) continue;
      seen[i] = 1; d[i * 4 + 3] = 0;
      todo.push(i - w, i + w); if (i % w) todo.push(i - 1); if (i % w < w - 1) todo.push(i + 1);
    }
    g.putImageData(image, 0, 0);
    sel = { name: t.name, q, cut, hole: compose(photo, make(2, 2), q, { cover: true, light: false }) };
    quad = q.map((p) => ({ ...p })); picked = q.map((p) => ({ ...p })); art = aiOut = null; words.value = ""; want.value = "";
    draw();
  }
  function moved() {
    if (!sel || art || (Math.abs(quad[0].x - sel.q[0].x) < 2 && Math.abs(quad[0].y - sel.q[0].y) < 2)) return null;
    const out = make(photo.width, photo.height), g = out.getContext("2d");
    g.drawImage(sel.hole, 0, 0); g.drawImage(sel.cut, quad[0].x, quad[0].y);
    return out;
  }
  const showThings = el("button", { type: "button", textContent: "Tap and move: show things (1 credit)", onclick: async () => {
    if (isVideo) return spoken("This works on photos for now.");
    if (working) return;
    working = showThings.disabled = true; spoken("Looking at the picture…");
    const still = photo, k = Math.min(1, 1024 / Math.max(still.width, still.height)), small = make(Math.round(still.width * k), Math.round(still.height * k));
    small.getContext("2d").drawImage(still, 0, 0, small.width, small.height);
    try {
      const out = await api("/api/studio/things", { data: small.toDataURL("image/jpeg", 0.85).split(",")[1] });
      working = showThings.disabled = false;
      if (still !== photo || !dialog.open) return;
      things = out.things; quad = sel = aiOut = art = null; draw();
    } catch (e) { working = showThings.disabled = false; spoken(e.message); }
  } });
  const scale = () => view.width / (view.getBoundingClientRect().width || view.width);
  function place(x, y) {
    const w = view.width * 0.3, h = art ? (w * art.height) / art.width : w / 2;
    quad = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => ({ x: x + (i * w) / 2, y: y + (j * h) / 2 }));
  }
  let waiting = false;
  function draw() {
    if (waiting) return;
    waiting = true;
    requestAnimationFrame(() => {
      waiting = false;
      const g = view.getContext("2d");
      if (isVideo) { result = art && track.length ? true : null; hold ? g.drawImage(photo, 0, 0) : patchFrame(g, photo, quad); }
      else {
        result = aiOut || moved() || (art && quad ? compose(photo, art, quad, settings()) : null);
        g.drawImage(hold || !result ? photo : result, 0, 0);
      }
      keep.disabled = !result || busy;
      if (!working) say.textContent = things.length && !sel ? "Tap a thing, then drag it." : sel && !aiOut ? `${sel.name}: drag to move it, or say what to change.` : aiOut ? "Check it, then keep it." : !art ? "Add your logo, or type the words." : !quad ? "Drag a box round the old one." : "Drag the four dots onto the surface.";
      if (!hold && !sel && !aiOut && things.length) {
        g.lineWidth = 2 * scale(); g.strokeStyle = "#2f3cdb";
        for (const t of things) g.strokeRect(t.box.x * view.width, t.box.y * view.height, t.box.w * view.width, t.box.h * view.height);
      }
      if (!quad || hold || aiOut) return;
      const r = 9 * scale();
      g.lineWidth = 2 * scale(); g.strokeStyle = "#ffffff"; g.fillStyle = "#2f3cdb";
      g.beginPath(); quad.forEach((q, i) => g[i ? "lineTo" : "moveTo"](q.x, q.y)); g.closePath(); g.setLineDash([8 * scale(), 6 * scale()]); g.stroke(); g.setLineDash([]);
      for (const q of quad) { g.beginPath(); g.arc(q.x, q.y, r, 0, 7); g.fill(); g.stroke(); }
    });
  }
  // Tracks from the frame on screen to the end (and, the first time, back to the start).
  async function follow() {
    if (!quad) return (say.textContent = "Tap the spot first.");
    busy = true; follower.disabled = keep.disabled = time.disabled = true;
    const start = Number(time.value), k = Math.min(1, 480 / photo.width), small = make(Math.round(photo.width * k), Math.round(photo.height * k));
    const read = async (i) => { await seek(i / FPS); small.getContext("2d", { willReadFrequently: true }).drawImage(clip, 0, 0, small.width, small.height); return fixTrack.grey(small); };
    const first = !track.length, lost = [];
    const origin = quad.map((p) => ({ ...p }));
    track[start] = origin;
    for (const dir of first ? [1, -1] : [1]) {
      let q = origin.map((p) => ({ x: p.x * k, y: p.y * k })), before = await read(start);
      for (let i = start + dir; i >= 0 && i <= Number(time.max) && dialog.open; i += dir) {
        const now = await read(i), next = fixTrack.step(before, now, q);
        if (next) q = next; else lost.push(i / FPS);
        before = now; track[i] = q.map((p) => ({ x: p.x / k, y: p.y / k }));
        say.textContent = `Following… ${(i / FPS).toFixed(1)} s`;
      }
    }
    busy = false; follower.disabled = time.disabled = false;
    await show_(start);
    setTimeout(() => (say.textContent = lost.length ? `It lost the surface near ${Math.min(...lost).toFixed(1)} s. Go there, move the dots, and press “Follow it” again.` : "Drag the time bar to check it. Where it slips, move the dots and follow again."), 60);
  }
  async function show_(i) {
    await seek(i / FPS);
    photo.getContext("2d").drawImage(clip, 0, 0, photo.width, photo.height);
    if (track[i]) quad = track[i].map((p) => ({ ...p }));
    draw();
  }
  time.oninput = () => !busy && show_(Number(time.value));
  const follower = el("button", { type: "button", textContent: "Follow it", onclick: follow });
  const videoBar = el("div", { hidden: true }, el("label", {}, "Time in the clip", time), follower);

  // Plays the clip once, drawing the fix on each frame, and records it with its sound.
  async function record() {
    busy = true; keep.disabled = follower.disabled = true;
    say.textContent = "Saving your video. Keep this tab open.";
    const out = make(photo.width, photo.height), g = out.getContext("2d"), player = el("video", { src: clip.src, playsInline: true, preload: "auto" });
    await new Promise((done) => (player.onloadeddata = done));
    const ctx = new AudioContext(), sound = ctx.createMediaStreamDestination();
    ctx.createMediaElementSource(player).connect(sound);
    await ctx.resume();
    const type = ["video/webm", "video/mp4"].find((m) => MediaRecorder.isTypeSupported(m));
    const rec = new MediaRecorder(new MediaStream([...out.captureStream(30).getVideoTracks(), ...sound.stream.getAudioTracks()]), { mimeType: type, videoBitsPerSecond: 8e6 }), chunks = [];
    rec.ondataavailable = (e) => chunks.push(e.data);
    const stopped = new Promise((done) => (rec.onstop = done));
    const paint = () => patchFrame(g, player, track[Math.min(Number(time.max), Math.round(player.currentTime * FPS))]);
    paint(); rec.start(); await player.play();
    await new Promise((done) => (function tick() { paint(); player.ended || !dialog.open ? done() : requestAnimationFrame(tick); })());
    rec.stop(); await stopped; ctx.close();
    let blob = new Blob(chunks, { type });
    if (type === "video/webm") {
      const r = await fetch("/api/video/mp4", { method: "POST", headers: { "Content-Type": "video/webm" }, body: blob }).catch(() => null);
      if (r?.ok) blob = await r.blob(); // otherwise keep the WebM rather than lose the work
    }
    busy = false; follower.disabled = false;
    return new File([blob], blob.type === "video/mp4" ? "fixed.mp4" : "fixed.webm", { type: blob.type.split(";")[0] });
  }
  let around = null; // set while working on one shot of a longer video
  async function open_(file) {
    if (around) {
      say.textContent = "Putting the shot back into your video…";
      try { file = await around.shot.back(file); } catch (e) { say.textContent = e.message; busy = false; return; }
    }
    // A change to the same work, not a new file: layers stay on top and Undo can bring the old version back.
    history.push($("file").files[0]);
    open(file); // editor.js
    around = null;
    dialog.close();
  }

  const point = (e) => { const r = view.getBoundingClientRect(); return { x: (e.clientX - r.left) * scale(), y: (e.clientY - r.top) * scale() }; };
  view.onpointerdown = (e) => {
    if (aiOut || working) return;
    const p = point(e);
    if (things.length) {
      const inside = (q) => p.x >= q[0].x && p.x <= q[2].x && p.y >= q[0].y && p.y <= q[2].y;
      if (!sel || !inside(quad)) {
        const hit = things.filter((t) => inside(boxQuad(t.box))).sort((a, b) => a.box.w * a.box.h - b.box.w * b.box.h)[0];
        if (!hit) return;
        select(hit);
      }
      grab = { from: p }; view.setPointerCapture(e.pointerId);
      return draw();
    }
    const near = quad?.findIndex((q) => Math.hypot(q.x - p.x, q.y - p.y) < 22 * scale());
    if (near >= 0) grab = { corner: near };
    else if (quad) grab = { from: p };
    else grab = { box: p };
    view.setPointerCapture(e.pointerId);
    draw();
  };
  view.onpointermove = (e) => {
    if (!grab) return;
    const p = point(e);
    if (grab.box) {
      const a = grab.box;
      quad = [[a.x, a.y], [p.x, a.y], [p.x, p.y], [a.x, p.y]].map(([x, y]) => ({ x, y }));
    } else if (grab.from) { for (const q of quad) { q.x += p.x - grab.from.x; q.y += p.y - grab.from.y; } grab.from = p; }
    else quad[grab.corner] = p;
    draw();
  };
  view.onpointerup = view.onpointercancel = () => {
    if (grab?.box) {
      const a = grab.box, c = quad?.[2];
      if (!c || Math.abs(c.x - a.x) < 12 || Math.abs(c.y - a.y) < 12) place(a.x, a.y);
      else quad = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([i, j]) => ({ x: i ? Math.max(a.x, c.x) : Math.min(a.x, c.x), y: j ? Math.max(a.y, c.y) : Math.min(a.y, c.y) }));
      picked = quad.map((q) => ({ ...q }));
      if (words.value.trim() && !matchOld()) art = typed();
      draw();
    } else if (grab && !grab.from) picked = quad.map((q) => ({ ...q }));
    // A move made by hand on a tracked clip holds for that moment until followed again.
    if (grab && isVideo && track.length) track[Number(time.value)] = quad.map((p) => ({ ...p }));
    grab = null;
  };

  logo.onchange = async () => {
    const [file] = logo.files;
    if (!file) return;
    try { const img = await createImageBitmap(file); art = artwork(img, img.width, img.height); words.value = ""; if (quad) place((quad[0].x + quad[2].x) / 2, (quad[0].y + quad[2].y) / 2); draw(); }
    catch { say.textContent = "That picture could not be opened. Try a PNG."; }
  };
  words.oninput = () => {
    aiOut = null;
    if (!words.value.trim()) art = null;
    else if (!(picked && matchOld())) art = typed();
    draw();
  };
  colour.oninput = () => { art = words.value.trim() ? typed() : null; draw(); };
  for (const input of [bend, wrap, strength, light, cover]) input.oninput = draw;

  const compare = el("button", { type: "button", textContent: "Hold to see before" });
  const show = (before) => () => { hold = before; draw(); };
  compare.onpointerdown = show(true); compare.onpointerup = compare.onpointerleave = show(false);
  compare.onkeydown = (e) => e.key === " " && show(true)(); compare.onkeyup = show(false);
  const keep = el("button", { type: "button", className: "primary", textContent: "Keep it", onclick: () => {
    if (isVideo) return record().then((file) => dialog.open && open_(file)).catch(() => { busy = false; follower.disabled = false; draw(); setTimeout(() => (say.textContent = "The video could not be saved. Try Chrome and a shorter clip."), 60); });
    result.toBlob((blob) => open_(new File([blob], "fixed.png", { type: "image/png" })), "image/png");
  } });

  const dialog = el("dialog", { className: "fixer" },
    el("div", { className: "fixView" }, view),
    el("div", { className: "fixSide" }, el("h2", { textContent: "Tap to fix" }), say, videoBar, showThings,
      field("Or say what to change", want), el("div", { className: "row" }, findIt, change),
      field("Your logo (a PNG with a clear background works best)", logo), words, field("Word colour", colour),
      field("Curve", bend), field("Wrap around a cup or bottle", wrap), field("Strength", strength),
      el("label", {}, light, " Match light and shadow"), el("label", {}, cover, " Erase the old one first (plain surfaces only)"),
      el("div", { className: "row" }, compare, keep, el("button", { type: "button", textContent: "Cancel", onclick: () => dialog.close() }))));
  dialog.setAttribute("aria-label", "Tap to fix");
  document.body.append(dialog);

  (document.querySelector(".view") ?? document.querySelector(".toolbar"))?.append(el("button", { type: "button", className: "fixToggle", textContent: "Tap to fix", onclick: async () => {
    let [file] = $("file").files;
    around = null;
    if (!file) return ($("note").textContent = "Choose a photo or a video first.");
    isVideo = file.type.startsWith("video/"); track = []; busy = false;
    let img;
    if (isVideo) {
      clip.src = URL.createObjectURL(file);
      await new Promise((done) => (clip.onloadeddata = done));
      let from = 0;
      if (!(clip.duration <= 15.5)) {
        const at = $("video").currentTime;
        $("note").textContent = "Finding the shot at the playhead…";
        try { around = { shot: await oneShot(file, at) }; } catch (e) { return ($("note").textContent = e.message); }
        file = around.shot.clip;
        from = Math.max(0, at - around.shot.start);
        clip.src = URL.createObjectURL(file);
        await new Promise((done) => (clip.onloadeddata = done));
        $("note").textContent = `Working on the shot from ${around.shot.start.toFixed(1)} s to ${around.shot.end.toFixed(1)} s. The rest stays as it is.`;
      }
      from = Math.min(from, clip.duration - 0.05);
      await seek(from);
      img = clip; time.max = Math.floor((clip.duration - 0.05) * FPS); time.value = Math.floor(from * FPS);
    } else img = await createImageBitmap(file);
    const w = img.videoWidth || img.width, h = img.videoHeight || img.height, k = Math.min(1, (isVideo ? 1280 : 2000) / Math.max(w, h));
    photo = make(Math.round((w * k) / 2) * 2, Math.round((h * k) / 2) * 2);
    photo.getContext("2d").drawImage(img, 0, 0, photo.width, photo.height);
    videoBar.hidden = !isVideo; follower.disabled = time.disabled = false;
    Object.assign(view, { width: photo.width, height: photo.height });
    quad = picked = aiOut = sel = null; things = []; want.value = ""; art = null; words.value = "";
    dialog.showModal();
    draw();
  } }));
})();
