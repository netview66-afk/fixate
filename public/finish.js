(() => {
  const $ = (id) => document.getElementById(id), note = (t) => ($("note").textContent = t);
  const make = (w, h) => Object.assign(document.createElement("canvas"), { width: w, height: h });
  const view = $("view"), ctx = view.getContext("2d", { willReadFrequently: true });
  let focus = { x: 0.5, y: 0.5 }, history = [], from = null, offset = null, picking = false, painting = false;
  const SIZES = [["Square", 1080, 1080], ["Portrait", 1080, 1350], ["Story", 1080, 1920], ["Landscape", 1920, 1080], ["Web banner", 1200, 300], ["Custom", 0, 0]];

  function render(W, H) {
    const c = make(W, H), x = c.getContext("2d");
    const put = (p) => x.drawImage(view, p.x, p.y, p.w, p.h);
    // Automatic crops only while most of the picture survives it.
    const a = view.width / view.height / (W / H), mode = $("mode").value === "auto" ? (Math.min(a, 1 / a) >= 0.6 ? "fill" : "fit") : $("mode").value;
    if (mode === "fit") {
      // Shrinking and enlarging blurs in every browser.
      const small = make(Math.ceil(W / 24), Math.ceil(H / 24)), s = finishCore.place(view.width, view.height, small.width, small.height, "fill");
      small.getContext("2d").drawImage(view, s.x, s.y, s.w, s.h);
      x.drawImage(small, 0, 0, W, H);
    }
    put(finishCore.place(view.width, view.height, W, H, mode, focus.x, focus.y));
    return c;
  }
  const save = (blob, name) => Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: name }).click();
  const custom = (id) => Math.max(50, Math.min(6000, Math.round(Number($(id).value)) || 1080));
  function previews() {
    $("previews").replaceChildren(...SIZES.map(([name, w, h]) => {
      const W = w || custom("cw"), H = h || custom("ch"), figure = document.createElement("figure"), c = render(W, H);
      const b = Object.assign(document.createElement("button"), { type: "button", textContent: `${name} ${W}×${H}`, onclick: () => render(W, H).toBlob((f) => save(f, `ad-${W}x${H}.png`)) });
      figure.append(c, b);
      return figure;
    }));
  }

  $("file").onchange = async () => {
    const f = $("file").files[0];
    if (!f) return;
    try {
      const img = await createImageBitmap(f), k = Math.min(1, 6000 / Math.max(img.width, img.height));
      Object.assign(view, { width: Math.round(img.width * k), height: Math.round(img.height * k) });
      ctx.drawImage(img, 0, 0, view.width, view.height);
      history = []; from = offset = null; focus = { x: 0.5, y: 0.5 };
      $("work").hidden = false;
      note("");
      previews();
    } catch { note("Could not open that picture."); }
  };

  const at = (e) => { const r = view.getBoundingClientRect(); return { x: ((e.clientX - r.left) / r.width) * view.width, y: ((e.clientY - r.top) / r.height) * view.height }; };
  const radius = () => (Number($("size").value) * view.width) / view.getBoundingClientRect().width / 2;
  // Copies a soft round patch. Healing also matches the patch to the colour around the spot.
  function dab(p, q, heal) {
    const r = Math.ceil(radius()), d = r * 2, patch = make(d, d), x = patch.getContext("2d", { willReadFrequently: true });
    x.drawImage(view, q.x - r, q.y - r, d, d, 0, 0, d, d);
    if (heal) {
      const ring = (c) => {
        const data = c.getImageData(0, 0, d, d).data, sum = [0, 0, 0];
        let n = 0;
        for (let j = 0; j < d; j++) for (let i = 0; i < d; i++) {
          const dist = Math.hypot(i - r, j - r), k = (j * d + i) * 4;
          if (dist > r * 0.8 && dist <= r && data[k + 3]) { n++; for (let c2 = 0; c2 < 3; c2++) sum[c2] += data[k + c2]; }
        }
        return sum.map((v) => v / (n || 1));
      };
      const around = make(d, d).getContext("2d", { willReadFrequently: true });
      around.drawImage(view, p.x - r, p.y - r, d, d, 0, 0, d, d);
      const want = ring(around), have = ring(x), data = x.getImageData(0, 0, d, d);
      for (let i = 0; i < data.data.length; i += 4) for (let c = 0; c < 3; c++) data.data[i + c] += want[c] - have[c];
      x.putImageData(data, 0, 0);
    }
    const soft = x.createRadialGradient(r, r, r * 0.5, r, r, r);
    soft.addColorStop(0, "#000f");
    soft.addColorStop(1, "#0000");
    x.globalCompositeOperation = "destination-in";
    x.fillStyle = soft;
    x.fillRect(0, 0, d, d);
    ctx.drawImage(patch, p.x - r, p.y - r);
  }
  const keep = () => { history.push(ctx.getImageData(0, 0, view.width, view.height)); if (history.length > 8) history.shift(); };
  view.onpointerdown = (e) => {
    const p = at(e), tool = $("tool").value;
    if (picking) { from = p; offset = null; picking = false; return note("Source set. Now paint."); }
    if (tool === "focus") { focus = { x: p.x / view.width, y: p.y / view.height }; previews(); return note("Crops now centre on that point."); }
    if (tool === "clone" && !from) return note("Press “Set clone source”, then click the area to copy.");
    keep();
    if (tool === "heal") {
      // Borrow clean detail from just beside the spot, on whichever side has room.
      const step = radius() * 2.2;
      dab(p, { x: p.x + step < view.width ? p.x + step : p.x - step, y: p.y }, true);
      return previews();
    }
    offset ??= { x: from.x - p.x, y: from.y - p.y };
    painting = true;
    view.setPointerCapture(e.pointerId);
    dab(p, { x: p.x + offset.x, y: p.y + offset.y });
  };
  view.onpointermove = (e) => { if (painting) { const p = at(e); dab(p, { x: p.x + offset.x, y: p.y + offset.y }); } };
  view.onpointerup = view.onpointercancel = () => { if (painting) { painting = false; previews(); } };
  $("source").onclick = () => { $("tool").value = "clone"; picking = true; note("Click the area to copy from."); };
  $("undo").onclick = () => { const last = history.pop(); if (last) { ctx.putImageData(last, 0, 0); previews(); } };
  $("mode").onchange = $("cw").onchange = $("ch").onchange = previews;

  $("carousel").onclick = async () => {
    const n = Math.max(2, Math.min(10, Math.round(Number($("slides").value)) || 3)), wide = render(1080 * n, 1080);
    for (let i = 0; i < n; i++) {
      const c = make(1080, 1080);
      c.getContext("2d").drawImage(wide, i * 1080, 0, 1080, 1080, 0, 0, 1080, 1080);
      await new Promise((done) => c.toBlob((f) => (save(f, `slide-${i + 1}.png`), setTimeout(done, 300))));
    }
  };
  $("print").onclick = async () => {
    if (!window.CompressionStream) return note("This browser cannot make the PDF. Update it or use Chrome.");
    $("print").disabled = true;
    note("Making the PDF…");
    try {
      let [w, h] = $("paper").value.split(",").map(Number);
      if (view.width > view.height) [w, h] = [h, w]; // paper follows the picture
      const px = Math.round(((w + 6) / 25.4) * 300), py = Math.round(((h + 6) / 25.4) * 300), page = render(px, py);
      const data = finishCore.cmyk(page.getContext("2d").getImageData(0, 0, px, py).data);
      const packed = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer());
      save(new Blob([finishCore.pdf(packed, px, py, w, h)], { type: "application/pdf" }), "ad-print.pdf");
      const dpi = Math.round(300 * Math.min(view.width / px, view.height / py));
      note(dpi < 200 ? `Saved. Your picture gives only about ${dpi} DPI at this size, so it may print soft.` : "Saved.");
    } catch (e) { note(`Could not make the PDF: ${e.message}`); }
    $("print").disabled = false;
  };
})();
