// "Edit only this area": keeps the original pixels everywhere outside the box.
const area = (() => {
  const pick = document.getElementById("pick"), ctx = pick.getContext("2d");
  let source, box, start, point_, size, tapped;
  const clamp01 = (v) => Math.min(1, Math.max(0, v));
  // Dashed outline: the rough place and width of the new item.
  const outline = () => {
    const w = size * pick.width, h = Math.min(w, pick.height);
    const x = Math.min(pick.width - w, Math.max(0, point_.x * pick.width - w / 2));
    const y = Math.min(pick.height - h, Math.max(0, point_.y * pick.height - h / 2));
    ctx.save();
    ctx.strokeStyle = "#f33";
    ctx.lineWidth = Math.max(2, pick.width / 250);
    ctx.setLineDash([pick.width / 50, pick.width / 80]);
    ctx.strokeRect(x, y, w, h);
    ctx.restore();
  };
  // Exact numbers for the chosen spot, in picture pixels.
  const spotX = document.getElementById("spotX"), spotY = document.getElementById("spotY");
  const numbers = () => {
    spotX.value = point_ && !box ? (point_.x * pick.width).toFixed(1) : "";
    spotY.value = point_ && !box ? (point_.y * pick.height).toFixed(1) : "";
  };
  spotX.onchange = spotY.onchange = () => {
    if (!source) return;
    const read = (el, side, old) => (el.value === "" ? old : clamp01(Number(el.value) / side));
    point_ = { x: read(spotX, pick.width, point_?.x ?? 0.5), y: read(spotY, pick.height, point_?.y ?? 0.5) };
    box = null;
    tapped = true;
    paint();
  };
  const paint = () => {
    numbers();
    ctx.drawImage(source, 0, 0, pick.width, pick.height);
    if (point_ && size && !box) outline();
    if (point_ && !box) {
      ctx.fillStyle = "#f33";
      ctx.beginPath();
      ctx.arc(point_.x * pick.width, point_.y * pick.height, Math.max(5, pick.width / 100), 0, 7);
      ctx.fill();
    }
    if (!box) return;
    ctx.strokeStyle = "#f33";
    ctx.lineWidth = Math.max(2, pick.width / 250);
    ctx.strokeRect(box.x * pick.width, box.y * pick.height, box.w * pick.width, box.h * pick.height);
  };
  const point = (e) => {
    const r = pick.getBoundingClientRect(), clamp = (v) => Math.min(1, Math.max(0, v));
    return [clamp((e.clientX - r.left) / r.width), clamp((e.clientY - r.top) / r.height)];
  };
  pick.onpointerdown = (e) => { start = point(e); pick.setPointerCapture(e.pointerId); };
  pick.onpointermove = (e) => {
    if (!start) return;
    const [x, y] = point(e);
    box = { x: Math.min(x, start[0]), y: Math.min(y, start[1]), w: Math.abs(x - start[0]), h: Math.abs(y - start[1]) };
    paint();
  };
  pick.onpointerup = (e) => {
    // A tap marks a spot; a drag draws a box.
    const [x, y] = point(e);
    if (start && Math.abs(x - start[0]) < 0.02 && Math.abs(y - start[1]) < 0.02) { point_ = { x, y }; tapped = true; box = null; }
    else { point_ = size = null; if (box && (box.w < 0.02 || box.h < 0.02)) box = null; }
    start = null;
    paint();
  };

  const canvas = (w, h) => Object.assign(document.createElement("canvas"), { width: w, height: h });
  // White inside the box, fading out at its edge.
  function mask(w, h) {
    const c = canvas(w, h), m = c.getContext("2d"), soft = Math.max(2, Math.round(Math.min(box.w * w, box.h * h) * 0.06));
    m.filter = `blur(${soft / 2}px)`;
    m.fillStyle = "#fff";
    m.fillRect(box.x * w + soft / 2, box.y * h + soft / 2, box.w * w - soft, box.h * h - soft);
    return c;
  }
  return {
    get box() { return box; },
    get point() { return point_; },
    get widthShare() { return size; },
    get placed() { return Boolean(point_ && size); },
    // A tap counts once, so it cannot undo a later "a bit higher".
    takeTap() { const p = tapped ? point_ : null; tapped = false; return p; },
    // Puts the outline somewhere, or moves and resizes the one already there.
    place({ x, y, dx = 0, dy = 0, scale = 1 }) {
      const from = point_ ?? { x: 0.5, y: 0.5 };
      size = Math.min(0.8, Math.max(0.08, (size ?? 0.25) * scale));
      // Keep the centre where the whole outline fits, so nudges never pile up past an edge.
      const half = size / 2, halfY = Math.min(0.5, (size * pick.width) / pick.height / 2);
      const keep = (v, m) => Math.min(1 - m, Math.max(m, v));
      point_ = { x: keep(clamp01((x ?? from.x) + dx), half), y: keep(clamp01((y ?? from.y) + dy), halfY) };
      box = null;
      paint();
    },
    show(el) {
      source = el;
      const w = el.videoWidth || el.naturalWidth, h = el.videoHeight || el.naturalHeight;
      pick.width = w;
      pick.height = h;
      document.getElementById("areaBox").hidden = false;
      paint();
    },
    reset() { box = point_ = size = tapped = null; numbers(); document.getElementById("areaBox").hidden = true; },
    clear() { box = point_ = size = tapped = null; if (source) paint(); },
    hint() {
      const p = (v) => Math.round(v * 1000) / 10;
      const wide = size ? ` Make it about ${p(size)}% of the picture width.` : "";
      return box ? `\nOnly change the area starting ${p(box.x)}% from the left and ${p(box.y)}% from the top, ${p(box.w)}% wide and ${p(box.h)}% high.` : point_ ? `\nPut its centre ${p(point_.x)}% from the left and ${p(point_.y)}% from the top, even if other words above name a different position.${wide}` : "";
    },
    maskData(w, h) {
      const c = canvas(w, h), m = c.getContext("2d");
      m.fillRect(0, 0, w, h);
      m.drawImage(mask(w, h), 0, 0);
      return c.toDataURL("image/png").split(",")[1];
    },
    // Returns the edited area alone, colour-matched to the original, on a transparent background.
    patch(original, edited) {
      const w = original.width, h = original.height;
      const c = canvas(w, h), x = c.getContext("2d");
      x.drawImage(edited, 0, 0, w, h);
      const a = original.getContext("2d").getImageData(0, 0, w, h).data, img = x.getImageData(0, 0, w, h), b = img.data;
      // Compare a thin ring just outside the box to correct any colour shift.
      const ring = Math.max(4, Math.round(w / 100)), x0 = box.x * w, y0 = box.y * h, x1 = x0 + box.w * w, y1 = y0 + box.h * h;
      const sum = [0, 0, 0];
      let n = 0;
      for (let y = 0; y < h; y += 2) for (let px = 0; px < w; px += 2) {
        const near = px > x0 - ring && px < x1 + ring && y > y0 - ring && y < y1 + ring;
        if (!near || (px >= x0 && px < x1 && y >= y0 && y < y1)) continue;
        const i = (y * w + px) * 4;
        for (let k = 0; k < 3; k++) sum[k] += a[i + k] - b[i + k];
        n++;
      }
      const shift = sum.map((s) => (n ? Math.max(-25, Math.min(25, s / n)) : 0));
      for (let i = 0; i < b.length; i += 4) for (let k = 0; k < 3; k++) b[i + k] += shift[k];
      x.putImageData(img, 0, 0);
      x.globalCompositeOperation = "destination-in";
      x.drawImage(mask(w, h), 0, 0);
      return c;
    },
  };
})();
