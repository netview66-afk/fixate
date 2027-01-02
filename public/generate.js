// Three layouts from one photo. Each is drawn in three parts (photo, shading, words) so the server can animate them.
(() => {
  const $ = (id) => document.getElementById(id);
  const LAYOUTS = ["Bold", "Panel", "Centred"];
  let photo;

  function parts(layout, W, H) {
    const made = () => Object.assign(document.createElement("canvas"), { width: W, height: H });
    const [p, s, t] = [made(), made(), made()], g = s.getContext("2d"), x = t.getContext("2d");
    const u = Math.min(W, H) / 1080, wide = W > H, accent = $("accent").value;
    const k = Math.max(W / photo.width, H / photo.height);
    p.getContext("2d").drawImage(photo, (W - photo.width * k) / 2, (H - photo.height * k) / 2, photo.width * k, photo.height * k);

    let left = 72 * u, width = W - 144 * u, bottom = H - (H > W ? 260 : 72) * u; // stories keep clear of app controls
    if (layout === "Panel") {
      g.fillStyle = "#12131a";
      if (wide) { g.fillRect(0, 0, W * 0.42, H); width = W * 0.42 - 144 * u; }
      else g.fillRect(0, H * 0.62, W, H * 0.38);
    } else {
      const shade = g.createLinearGradient(0, H * 0.4, 0, H);
      shade.addColorStop(0, "#0000"); shade.addColorStop(1, "#000d");
      g.fillStyle = shade; g.fillRect(0, 0, W, H);
    }
    const items = [];
    const centred = layout === "Centred", at = centred ? W / 2 : left;
    x.textAlign = centred ? "center" : "left";
    // Text shrinks until it fits, so long words are never cut off.
    const write = (text, size, weight, colour, y, max = width) => {
      let px = size * u;
      do x.font = `${weight} ${px}px Bricolage, system-ui, sans-serif`; while (x.measureText(text).width > max && (px -= 2) > 14);
      x.fillStyle = colour; x.fillText(text, at, y);
      const wide_ = x.measureText(text).width;
      if (text.trim()) items.push({ text, colour, px, x: centred ? at : at + wide_ / 2, y: y - px * 0.35 });
      return x.measureText(text).width;
    };
    const cta = $("button").value.trim();
    if (cta) {
      x.font = `700 ${38 * u}px Bricolage, system-ui, sans-serif`;
      const bw = Math.min(width, x.measureText(cta).width + 72 * u), bx = centred ? (W - bw) / 2 : left;
      x.fillStyle = accent; x.beginPath(); x.roundRect(bx, bottom - 86 * u, bw, 86 * u, 43 * u); x.fill();
      const lum = [1, 3, 5].reduce((n, i, j) => n + parseInt(accent.slice(i, i + 2), 16) * [0.3, 0.59, 0.11][j], 0);
      const pill = Object.assign(document.createElement("canvas"), { width: Math.ceil(bw), height: Math.ceil(86 * u) }), pg = pill.getContext("2d");
      pg.fillStyle = accent; pg.beginPath(); pg.roundRect(0, 0, bw, 86 * u, 43 * u); pg.fill();
      items.push({ image: pill, x: bx + bw / 2, y: bottom - 43 * u, width: bw },
        { text: cta, colour: lum > 140 ? "#151826" : "#ffffff", px: 38 * u, x: bx + bw / 2, y: bottom - 43 * u });
      x.textBaseline = "middle"; x.textAlign = "center";
      x.fillStyle = lum > 140 ? "#151826" : "#fff"; x.fillText(cta, bx + bw / 2, bottom - 43 * u, bw - 40 * u);
      x.textBaseline = "alphabetic"; x.textAlign = centred ? "center" : "left";
    }
    write($("price").value, 60, 700, layout === "Bold" ? accent : "#fff", bottom - 126 * u);
    write($("head").value, 104, 800, "#fff", bottom - 214 * u);
    return { photo: p, shade: s, words: t, items };
  }

  async function video(layout, figure, button) {
    button.disabled = true;
    $("note").textContent = "Rendering the video…";
    try {
      const size = $("size").value, made = parts(layout, ...size.split("x").map(Number));
      const body = { size, preset: $("preset").value };
      for (const [name, c] of Object.entries({ photo: made.photo, shade: made.shade, words: made.words })) body[name] = c.toDataURL("image/png");
      const r = await fetch("/api/motion-ad", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "The video could not be made.");
      const src = URL.createObjectURL(await r.blob());
      figure.querySelectorAll("video,.mp4").forEach((e) => e.remove());
      figure.append(Object.assign(document.createElement("video"), { src, controls: true, autoplay: true, muted: true, loop: true, playsInline: true }),
        Object.assign(document.createElement("a"), { className: "mp4", href: src, download: `ad-${layout.toLowerCase()}.mp4`, textContent: "Download video" }));
      $("note").textContent = "Video ready.";
    } catch (e) { $("note").textContent = e.message; }
    button.disabled = false;
  }

  function draw() {
    if (!photo) return;
    const [W, H] = $("size").value.split("x").map(Number);
    $("out").replaceChildren(...LAYOUTS.map((layout) => {
      const figure = document.createElement("figure"), c = Object.assign(document.createElement("canvas"), { width: W, height: H });
      const g = c.getContext("2d"), made = parts(layout, W, H);
      for (const part of [made.photo, made.shade, made.words]) g.drawImage(part, 0, 0);
      const edit = Object.assign(document.createElement("button"), { type: "button", textContent: "Edit layers" });
      edit.onclick = () => {
        try {
          sessionStorage.setItem("adHandoff", JSON.stringify({ W, H, photo: made.photo.toDataURL("image/jpeg", 0.92), shade: made.shade.toDataURL("image/png"),
            items: made.items.map((i) => (i.image ? { ...i, image: i.image.toDataURL("image/png") } : i)) }));
          location.href = "editor.html#ad";
        } catch { $("note").textContent = "This picture is too large to hand over. Download it and open it in the editor."; }
      };
      c.setAttribute("aria-label", `${layout} ad`);
      const save = Object.assign(document.createElement("button"), { type: "button", textContent: "Download picture" });
      save.onclick = () => c.toBlob((b) => Object.assign(document.createElement("a"), { href: URL.createObjectURL(b), download: `ad-${layout.toLowerCase()}-${W}x${H}.png` }).click());
      const move = Object.assign(document.createElement("button"), { type: "button", className: "primary", textContent: "Make video" });
      move.onclick = () => video(layout, figure, move);
      figure.append(c, save, edit, move);
      return figure;
    }));
  }

  $("photo").onchange = async (e) => {
    try {
      photo = await createImageBitmap(e.target.files[0]);
      await document.fonts.load("800 40px Bricolage");
      $("note").textContent = "Change any field and all three update.";
      draw();
    } catch { $("note").textContent = "That file could not be opened as a picture."; }
  };
  $("write").onclick = async () => {
    $("write").disabled = true;
    $("note").textContent = "Writing…";
    try {
      const r = await fetch("/api/ads/words", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: $("say").value }) });
      const out = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(out.error || "Could not write it.");
      for (const id of ["head", "price", "button"]) $(id).value = out[id];
      $("note").textContent = "Words written. Check them before you post.";
      draw();
    } catch (e) { $("note").textContent = e.message; }
    $("write").disabled = false;
  };
  for (const id of ["head", "price", "button", "accent", "size"]) $(id).oninput = draw;
})();
