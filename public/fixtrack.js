// Follows a surface from frame to frame: many detailed spots near it vote on how it moved, grew and turned.
(() => {
  const R = 7, S = 14;
  function grey(canvas) {
    const d = canvas.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height).data, g = new Float32Array(canvas.width * canvas.height);
    for (let i = 0; i < g.length; i++) g[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
    return { g, w: canvas.width, h: canvas.height };
  }
  // Spots with detail in both directions, inside an area around the four corners.
  function spots(f, quad) {
    const xs = quad.map((p) => p.x), ys = quad.map((p) => p.y), mx = (Math.max(...xs) - Math.min(...xs)) * 0.4, my = (Math.max(...ys) - Math.min(...ys)) * 0.6;
    const found = [], edge = R + S + 1;
    for (let y = Math.max(edge, Math.round(Math.min(...ys) - my)); y < Math.min(f.h - edge, Math.max(...ys) + my); y += 7)
      for (let x = Math.max(edge, Math.round(Math.min(...xs) - mx)); x < Math.min(f.w - edge, Math.max(...xs) + mx); x += 7) {
        let a = 0, b = 0, c = 0;
        for (let j = -R; j <= R; j += 2) for (let i = -R; i <= R; i += 2) {
          const k = (y + j) * f.w + x + i, dx = f.g[k + 1] - f.g[k - 1], dy = f.g[k + f.w] - f.g[k - f.w];
          a += dx * dx; b += dx * dy; c += dy * dy;
        }
        const strength = (a + c - Math.hypot(a - c, 2 * b)) / 2;
        if (strength > 4000) found.push({ x, y, strength });
      }
    const picked = [];
    for (const p of found.sort((a, b) => b.strength - a.strength)) {
      if (picked.every((q) => Math.hypot(p.x - q.x, p.y - q.y) > 11)) picked.push(p);
      if (picked.length === 28) break;
    }
    return picked;
  }
  function match(from, to, p) {
    const difference = (x, y) => {
      let shift = 0, n = 0;
      for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++, n++) shift += to.g[(y + j) * to.w + x + i] - from.g[(p.y + j) * from.w + p.x + i];
      shift /= n; // a change in brightness alone does not count
      let sum = 0;
      for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) sum += Math.abs(to.g[(y + j) * to.w + x + i] - shift - from.g[(p.y + j) * from.w + p.x + i]);
      return sum / n;
    };
    let best = { score: Infinity };
    for (let dy = -S; dy <= S; dy++) for (let dx = -S; dx <= S; dx++) {
      const score = difference(p.x + dx, p.y + dy) + Math.hypot(dx, dy) * 0.02;
      if (score < best.score) best = { x: p.x + dx, y: p.y + dy, score };
    }
    return best;
  }
  const median = (list) => list.sort((a, b) => a - b)[list.length >> 1];
  // Returns the corners in the new frame, or null when the surface is lost.
  function step(from, to, quad) {
    const pairs = spots(from, quad).map((p) => [p, match(from, to, p)]).filter(([, m]) => m.score < 18);
    if (pairs.length < 4) return null;
    const scales = [], turns = [];
    for (let i = 0; i < pairs.length; i++) for (let j = i + 1; j < pairs.length; j++) {
      const [a, b] = pairs[i], [c, d] = pairs[j], was = Math.hypot(c.x - a.x, c.y - a.y);
      if (was < 30) continue;
      scales.push(Math.hypot(d.x - b.x, d.y - b.y) / was);
      const turn = Math.atan2(d.y - b.y, d.x - b.x) - Math.atan2(c.y - a.y, c.x - a.x);
      turns.push(Math.atan2(Math.sin(turn), Math.cos(turn)));
    }
    const k = scales.length ? median(scales) : 1, t = turns.length ? median(turns) : 0, cos = Math.cos(t) * k, sin = Math.sin(t) * k;
    const tx = median(pairs.map(([a, b]) => b.x - (cos * a.x - sin * a.y))), ty = median(pairs.map(([a, b]) => b.y - (sin * a.x + cos * a.y)));
    return quad.map((p) => ({ x: cos * p.x - sin * p.y + tx, y: sin * p.x + cos * p.y + ty }));
  }
  globalThis.fixTrack = { grey, step };
})();
