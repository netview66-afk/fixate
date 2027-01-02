// Sizing and print maths, kept apart from the page so it can be tested.
(() => {
  // Where to draw a w×h picture in a W×H frame. "fill" crops around the chosen point; "fit" shows all of it.
  function place(w, h, W, H, mode, fx = 0.5, fy = 0.5) {
    const k = (mode === "fill" ? Math.max : Math.min)(W / w, H / h), dw = w * k, dh = h * k;
    const at = (size, frame, f) => (size <= frame ? (frame - size) / 2 : Math.min(0, Math.max(frame - size, frame / 2 - size * f)));
    return { x: at(dw, W, fx), y: at(dh, H, fy), w: dw, h: dh };
  }
  // A simple conversion without a printer's colour profile.
  function cmyk(rgba) {
    const out = new Uint8Array(rgba.length);
    for (let i = 0; i < rgba.length; i += 4) {
      const max = Math.max(rgba[i], rgba[i + 1], rgba[i + 2]);
      for (let c = 0; c < 3; c++) out[i + c] = max ? Math.round(((max - rgba[i + c]) / max) * 255) : 0;
      out[i + 3] = 255 - max;
    }
    return out;
  }
  // One page holding one CMYK picture, with bleed and crop marks. Sizes in mm; `data` is deflated CMYK.
  function pdf(data, px, py, trimW, trimH, bleed = 3) {
    const pt = (mm) => +((mm * 72) / 25.4).toFixed(3), margin = 8;
    const W = pt(trimW + 2 * (bleed + margin)), H = pt(trimH + 2 * (bleed + margin));
    const x = pt(margin + bleed), y = x, w = pt(trimW), h = pt(trimH), b = pt(bleed), gap = pt(bleed + 1), len = pt(5);
    let marks = "0.25 w 1 1 1 1 K ";
    for (const cx of [x, x + w]) for (const cy of [y, y + h]) {
      const sx = cx === x ? -1 : 1, sy = cy === y ? -1 : 1;
      marks += `${cx + sx * gap} ${cy} m ${cx + sx * (gap + len)} ${cy} l S ${cx} ${cy + sy * gap} m ${cx} ${cy + sy * (gap + len)} l S `;
    }
    const content = `q ${w + 2 * b} 0 0 ${h + 2 * b} ${x - b} ${y - b} cm /I Do Q ${marks}`;
    const text = new TextEncoder(), parts = [], offsets = [];
    let size = 0;
    const add = (v) => { const bytes = typeof v === "string" ? text.encode(v) : v; parts.push(bytes); size += bytes.length; };
    const object = (n, body, stream) => {
      offsets[n] = size;
      add(`${n} 0 obj\n${body}\n`);
      if (stream) { add("stream\n"); add(stream); add("\nendstream\n"); }
      add("endobj\n");
    };
    add("%PDF-1.4\n");
    object(1, "<< /Type /Catalog /Pages 2 0 R >>");
    object(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
    object(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /TrimBox [${x} ${y} ${x + w} ${y + h}] /BleedBox [${x - b} ${y - b} ${x + w + b} ${y + h + b}] /Resources << /XObject << /I 4 0 R >> >> /Contents 5 0 R >>`);
    object(4, `<< /Type /XObject /Subtype /Image /Width ${px} /Height ${py} /ColorSpace /DeviceCMYK /BitsPerComponent 8 /Filter /FlateDecode /Length ${data.length} >>`, data);
    object(5, `<< /Length ${content.length} >>`, content);
    const xref = size;
    add(`xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
    const all = new Uint8Array(size);
    parts.reduce((at, p) => (all.set(p, at), at + p.length), 0);
    return all;
  }
  globalThis.finishCore = { place, cmyk, pdf };
})();
