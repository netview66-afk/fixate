// Fixed steps around an AI photo edit, so the editor owns the result:
// 1. send a small enough copy, 2. find what really changed, 3. put only that back on the full-size original.
(() => {
  // a and b are RGBA pixels of the same small size. Returns 1 where the edit changed something.
  function changed(a, b, w, h) {
    // A slight overall tint is the AI drifting, not an edit: measure it (middle value) and take it out.
    const shift = [0, 1, 2].map((k) => {
      const d = [];
      for (let i = 0; i < w * h; i += 7) d.push(b[i * 4 + k] - a[i * 4 + k]);
      return d.sort((x, y) => x - y)[d.length >> 1];
    });
    const diff = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) diff[i] = Math.max(...[0, 1, 2].map((k) => Math.abs(b[i * 4 + k] - a[i * 4 + k] - shift[k])));
    // Average each pixel with its neighbours, so fine grain and redrawn texture do not count.
    const near = (src, i, j, r, pick) => {
      for (let y = Math.max(0, j - r); y <= Math.min(h - 1, j + r); y++)
        for (let x = Math.max(0, i - r); x <= Math.min(w - 1, i + r); x++) pick(src[y * w + x]);
    };
    const solid = new Uint8Array(w * h), mask = new Uint8Array(w * h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      let sum = 0, n = 0;
      near(diff, i, j, 2, (v) => { sum += v; n++; });
      solid[j * w + i] = sum / n > 26 ? 1 : 0;
    }
    // Then widen what is left, to take in soft edges and shadows.
    const grow = Math.max(2, Math.round(w * 0.015));
    let count = 0;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      let hit = 0;
      near(solid, i, j, grow, (v) => (hit |= v));
      count += mask[j * w + i] = hit;
    }
    return { mask, share: count / (w * h), shift };
  }
  // Printed words and logos are easy for AI to smudge. A change inside such a box that does not carry on around it
  // is that kind of smudge, so the original goes back. Something really placed over the box spills outside, and stays.
  function protect(mask, w, h, boxes) {
    for (const b of boxes ?? []) {
      const x0 = Math.floor(b.x * w), y0 = Math.floor(b.y * h), x1 = Math.ceil((b.x + b.w) * w), y1 = Math.ceil((b.y + b.h) * h);
      const pad = Math.max(3, Math.round(w * 0.03));
      let ring = 0, hit = 0;
      for (let y = Math.max(0, y0 - pad); y < Math.min(h, y1 + pad); y++) for (let x = Math.max(0, x0 - pad); x < Math.min(w, x1 + pad); x++)
        if (x < x0 || x >= x1 || y < y0 || y >= y1) { ring++; hit += mask[y * w + x]; }
      if (ring && hit / ring < 0.15) for (let y = Math.max(0, y0); y < Math.min(h, y1); y++) for (let x = Math.max(0, x0); x < Math.min(w, x1); x++) mask[y * w + x] = 0;
    }
    return mask;
  }
  globalThis.keepOriginal = { changed, protect };
  if (typeof document === "undefined") return;

  const canvas = (w, h) => Object.assign(document.createElement("canvas"), { width: Math.round(w), height: Math.round(h) });
  const drawn = (img, w, h) => {
    const c = canvas(w, h), x = c.getContext("2d", { willReadFrequently: true });
    x.drawImage(img, 0, 0, c.width, c.height);
    return [c, x];
  };

  // Writes the exact words in the blank space the AI left for them, as large as they fit.
  keepOriginal.write = (target, words, box) => {
    const x = target.getContext("2d"), bw = box.w * target.width, bh = box.h * target.height;
    const cx = box.x * target.width + bw / 2, cy = box.y * target.height + bh / 2;
    let size = bh * 0.6;
    x.font = `bold ${size}px system-ui, sans-serif`;
    size = Math.min(size, (size * bw * 0.86) / x.measureText(words).width);
    const [r, g, b] = x.getImageData(Math.round(cx), Math.round(cy), 1, 1).data;
    Object.assign(x, { font: `bold ${size}px system-ui, sans-serif`, textAlign: "center", textBaseline: "middle", fillStyle: 0.3 * r + 0.59 * g + 0.11 * b > 140 ? "#111111" : "#ffffff" });
    x.fillText(words, cx, cy);
  };

  // A copy no longer than 2048 pixels on its long side, small enough for any model.
  keepOriginal.smaller = (source) => {
    const k = Math.min(1, 2048 / Math.max(source.width, source.height));
    return drawn(source, source.width * k, source.height * k)[0].toDataURL("image/jpeg", 0.92).split(",")[1];
  };

  // Returns the full-size picture, or null when the edit covers too much to separate (a new background or new light).
  keepOriginal.merge = (original, edited, boxes) => {
    const W = original.width, H = original.height;
    // A different shape means the AI reframed the picture, so the two cannot be lined up.
    if (Math.abs(edited.width / edited.height - W / H) > 0.03 * (W / H)) return null;
    const w = Math.min(384, W), h = Math.max(1, Math.round((H * w) / W));
    const [, a] = drawn(original, w, h), [, b] = drawn(edited, w, h);
    const { mask, share, shift } = changed(a.getImageData(0, 0, w, h).data, b.getImageData(0, 0, w, h).data, w, h);
    if (share > 0.55) return null;
    protect(mask, w, h, boxes);
    const small = canvas(w, h), sx = small.getContext("2d"), dots = sx.createImageData(w, h);
    for (let i = 0; i < w * h; i++) dots.data[i * 4 + 3] = mask[i] * 255;
    sx.putImageData(dots, 0, 0);
    const [patch, px] = drawn(edited, W, H);
    const pixels = px.getImageData(0, 0, W, H);
    for (let i = 0; i < pixels.data.length; i += 4) for (let k = 0; k < 3; k++) pixels.data[i + k] -= shift[k];
    px.putImageData(pixels, 0, 0);
    px.globalCompositeOperation = "destination-in";
    px.filter = `blur(${Math.max(1, W / w)}px)`;
    px.drawImage(small, 0, 0, W, H);
    const [out, ox] = drawn(original, W, H);
    ox.drawImage(patch, 0, 0);
    return { canvas: out, share };
  };
})();
