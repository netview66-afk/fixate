// Words that are already part of a photo: recolour or erase them by their own pixels. No AI picture is made.
(() => {
  const dist = (d, i, c) => Math.hypot(d[i] - c[0], d[i + 1] - c[1], d[i + 2] - c[2]);
  const middle = (d, list) => [0, 1, 2].map((k) => list.map((i) => d[i + k]).sort((a, b) => a - b)[list.length >> 1]);

  // `data` is RGBA for a box drawn a little wider than the words. Returns null when the measured pixels say
  // this cannot be done cleanly: a busy background, or letters that do not stand out from it.
  function read(data, W, H) {
    const rim = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (x < 2 || y < 2 || x >= W - 2 || y >= H - 2) rim.push((y * W + x) * 4);
    const back = middle(data, rim);
    if (rim.filter((i) => dist(data, i, back) < 28).length < rim.length * 0.92) return null;
    const marks = [];
    for (let i = 0; i < W * H * 4; i += 4) if (dist(data, i, back) > 60) marks.push(i);
    if (marks.length < W * H * 0.02 || marks.length > W * H * 0.65) return null;
    marks.sort((a, b) => dist(data, b, back) - dist(data, a, back));
    const ink = middle(data, marks.slice(0, Math.ceil(marks.length / 2)));
    // Two-colour or gradient lettering would be flattened, so it is left to the AI.
    const gap = ink.map((v, k) => v - back[k]), size = gap.reduce((s, v) => s + v * v, 0);
    const off = (i) => {
      const t = gap.reduce((s, v, k) => s + (data[i + k] - back[k]) * v, 0) / size;
      return Math.hypot(...gap.map((v, k) => data[i + k] - back[k] - t * v));
    };
    if (marks.filter((i) => off(i) > 60).length > marks.length * 0.15) return null;
    return { back, ink, gap, size };
  }

  // The same letter shapes and soft edges in a new colour. Everything else stays see-through.
  function recolour(data, found, rgb) {
    const { back, gap, size } = found, out = new Uint8ClampedArray(data.length);
    for (let i = 0; i < data.length; i += 4) {
      const t = Math.min(1, Math.max(0, gap.reduce((s, v, k) => s + (data[i + k] - back[k]) * v, 0) / size));
      if (t < 0.08) continue;
      for (let k = 0; k < 3; k++) out[i + k] = back[k] + (rgb[k] - back[k]) * t;
      out[i + 3] = 255;
    }
    return out;
  }

  // Are the same letters still there, in the same place? Compared with the frame they were found in.
  function same(first, now, found, slack = 0.25) {
    let letters = 0, changed = 0;
    for (let i = 0; i < first.length; i += 4) {
      if (dist(first, i, found.back) > 60) letters++;
      if (Math.hypot(first[i] - now[i], first[i + 1] - now[i + 1], first[i + 2] - now[i + 2]) > 90) changed++;
    }
    return changed < letters * slack;
  }

  // Where in `area` (RGBA, aw by ah) the w by h picture `first` sits best. A coarse sweep, then pixel by pixel.
  function match(first, w, h, area, aw, ah, near) {
    const s = Math.max(1, Math.floor(Math.min(w, h) / 20));
    let best = { score: Infinity, x: near.x, y: near.y };
    const attempt = (x, y, every) => {
      if (x < 0 || y < 0 || x + w > aw || y + h > ah) return;
      let sum = 0, n = 0;
      for (let v = 0; v < h; v += every) for (let u = 0; u < w; u += every, n++) {
        const i = (v * w + u) * 4, j = ((y + v) * aw + x + u) * 4;
        sum += Math.abs(first[i] - area[j]) + Math.abs(first[i + 1] - area[j + 1]) + Math.abs(first[i + 2] - area[j + 2]);
      }
      // A tiny cost for distance, so equal matches stay where they were expected.
      const score = sum / n + Math.hypot(x - near.x, y - near.y) * 0.01;
      if (score < best.score) best = { score, x, y };
    };
    for (let y = 0; y <= ah - h; y += s) for (let x = 0; x <= aw - w; x += s) attempt(x, y, s);
    attempt(near.x, near.y, s);
    const rough = best;
    best = { ...rough, score: Infinity };
    for (let y = rough.y - s; y <= rough.y + s; y++) for (let x = rough.x - s; x <= rough.x + s; x++) attempt(x, y, 1);
    return best;
  }

  // Follows the words frame by frame, both ways from `at`, for as long as `look` still finds them.
  // `look(t, near)` resolves to their position, or null once they are gone.
  async function follow(at, duration, origin, look, fps = 30, reach = 30) {
    const points = [{ t: at, ...origin }];
    for (const way of [-1, 1]) {
      let last = origin, before = origin;
      for (let n = 1; n <= reach * fps; n++) {
        const t = at + (way * n) / fps;
        if (t < 0 || t >= duration) break;
        // Expect it to keep moving the way it was.
        const found = await look(t, { x: 2 * last.x - before.x, y: 2 * last.y - before.y });
        if (!found) break;
        [before, last] = [last, found];
        points.push({ t, ...found });
      }
    }
    return points.sort((a, b) => a.t - b.t);
  }

  // The one match meant: the only one, or the one nearest a tapped spot.
  function pick(matches, spot) {
    if (matches.length < 2) return matches[0] ?? null;
    if (!spot) return "many";
    const far = (m) => Math.hypot(m.box.x + m.box.w / 2 - spot.x, m.box.y + m.box.h / 2 - spot.y);
    return [...matches].sort((a, b) => far(a) - far(b))[0];
  }

  globalThis.printed = { read, recolour, same, match, follow, pick };
})();
