// Layers: every added item stays separate on top of the picture, so it can be changed on its own, free.
const layers = (() => {
  const core = layerCore, round = core.round;
  const stage = $("stage"), ctx = stage.getContext("2d");
  const assets = new Map(); // id -> { src, img, cuts }; picture data never changes, so undo stays small
  const past = core.history();
  let list = [], selected = null, drag = null, guides = [], owner = null, saveTimer, touched = false;
  const uid = () => Math.random().toString(36).slice(2, 10);
  const canvas = (w, h) => Object.assign(document.createElement("canvas"), { width: w, height: h });
  const note = (text) => ($("note").textContent = text);
  const size = () => isVideo()
    ? { W: video.videoWidth, H: video.videoHeight }
    : { W: $("photo").naturalWidth, H: $("photo").naturalHeight };
  const current = () => list.find((l) => l.id === selected);

  // The cut-out picture of a layer. Worked out once per setting from the untouched original.
  function cut(l) {
    const a = assets.get(l.asset), key = `${l.key ? l.tolerance : "off"} ${l.adjust ? JSON.stringify(l.adjust) : ""}`;
    if (a.cuts.has(key)) return a.cuts.get(key);
    let out = canvas(a.img.naturalWidth || a.img.width, a.img.naturalHeight || a.img.height);
    const x = out.getContext("2d", { willReadFrequently: true });
    x.drawImage(a.img, 0, 0);
    if (l.key) {
      const data = x.getImageData(0, 0, out.width, out.height);
      const box = core.keyOut(data.data, out.width, out.height, l.tolerance);
      if (box) {
        x.putImageData(data, 0, 0);
        const trimmed = canvas(box.w, box.h);
        trimmed.getContext("2d").drawImage(out, -box.x, -box.y);
        out = trimmed;
      } else out.failed = true;
    }
    if (l.adjust) {
      const c = out.getContext("2d"), data = c.getImageData(0, 0, out.width, out.height);
      color.apply(data.data, l.adjust);
      c.putImageData(data, 0, 0);
    }
    if (a.cuts.size > 6) a.cuts.clear();
    a.cuts.set(key, out);
    return out;
  }
  const height = (l) => { const c = cut(l); return (l.w * c.height) / c.width; };

  // Draws one layer with its centre at x, y. Preview and export share this, so they always match.
  function paint(c, l, x, y) {
    const img = cut(l), h = height(l);
    c.save();
    c.globalAlpha = l.opacity / 100;
    c.globalCompositeOperation = isVideo() ? "source-over" : l.blend;
    if (l.shadow) {
      c.shadowColor = "rgba(0,0,0,.45)";
      c.shadowBlur = l.w * 0.06;
      c.shadowOffsetY = l.w * 0.03;
    }
    c.translate(x, y);
    c.rotate((l.rotation * Math.PI) / 180);
    if (l.flip) c.scale(-1, 1);
    c.drawImage(img, -l.w / 2, -h / 2, l.w, h);
    c.restore();
  }

  // ---- other sizes from the same design (photos) ----
  // The whole photo is kept. Brand and text layers hold their distance from the nearest edges;
  // everything else stays on the same spot of the photo.
  function atSize(TW, TH) {
    const { W, H } = size(), out = canvas(TW, TH), c = out.getContext("2d"), photo = $("photo");
    const cover = Math.max(TW / W, TH / H), k = Math.min(TW / W, TH / H), ox = (TW - W * k) / 2, oy = (TH - H * k) / 2;
    c.filter = "blur(30px) brightness(.75)";
    c.drawImage(photo, (TW - W * cover) / 2, (TH - H * cover) / 2, W * cover, H * cover);
    c.filter = "none";
    c.drawImage(photo, ox, oy, W * k, H * k);
    const s = Math.min(TW, TH) / Math.min(W, H), inset = TH > TW ? TH * 0.08 : 0;
    const place = (v, from, to, pad) => (v < from / 3 ? v * s + pad : v > (from * 2) / 3 ? to - (from - v) * s - pad : (v / from) * to);
    for (const l of list) {
      if (!l.visible) continue;
      const floats = l.brand || /^text/i.test(l.name);
      const copy = { ...l, w: l.w * (floats ? s : k) };
      let x = ox + l.x * k, y = oy + l.y * k;
      if (floats) {
        copy.w = Math.min(copy.w, TW * 0.94);
        x = Math.max(copy.w / 2, Math.min(TW - copy.w / 2, place(l.x, W, TW, 0)));
        y = place(l.y, H, TH, inset);
      }
      paint(c, copy, x, y);
    }
    return out;
  }
  for (const [id, TW, TH] of [["square", 1080, 1080], ["story", 1080, 1920], ["landscape", 1920, 1080]]) $(`size-${id}`).onclick = () => {
    if (isVideo() || !size().W || !list.length) return note("Other sizes need a photo with at least one layer.");
    atSize(TW, TH).toBlob((b) => Object.assign(document.createElement("a"), { href: URL.createObjectURL(b), download: `design-${id}.png` }).click());
  };

  const shown = (l) => l.visible && (!isVideo() || (video.currentTime >= l.start && video.currentTime <= l.end));
  const where = (l) => (isVideo() ? core.at(l, video.currentTime) : { x: l.x, y: l.y });
  const screen = () => stage.width / (stage.getBoundingClientRect().width || stage.width); // picture px per screen px

  // A keyframed layer takes its pose from the video's clock, so handles and hit tests follow it.
  function sync() {
    if (drag || !isVideo()) return;
    for (const l of list) if (l.keys?.length) Object.assign(l, animation.sample(l, video.currentTime), { toX: null, toY: null });
  }
  // A hand edit to a keyframed layer becomes a keyframe at the current moment.
  function record() {
    if (!isVideo()) return;
    for (const l of list) if (l.keys?.length) {
      const was = animation.sample(l, video.currentTime);
      if (Object.keys(was).some((p) => Math.abs(was[p] - l[p]) > 0.15)) l.keys = animation.setKey(l.keys, video.currentTime, l);
    }
  }
  video.addEventListener("play", function tick() { draw(); if (!video.paused) requestAnimationFrame(tick); });

  function draw() {
    sync();
    const { W, H } = size();
    $("layerBox").hidden = !file || !W;
    stage.hidden = !list.length;
    if (!W || !list.length) return;
    if (stage.width !== W || stage.height !== H) Object.assign(stage, { width: W, height: H });
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(isVideo() ? video : $("photo"), 0, 0, W, H);
    for (const l of list) if (shown(l)) { const p = where(l); paint(ctx, l, p.x, p.y); }
    const l = current(), k = screen();
    ctx.save();
    ctx.lineWidth = k;
    ctx.strokeStyle = "#0bd";
    for (const g of guides) {
      ctx.beginPath();
      if (g.x !== undefined) { ctx.moveTo(g.x, 0); ctx.lineTo(g.x, H); } else { ctx.moveTo(0, g.y); ctx.lineTo(W, g.y); }
      ctx.stroke();
    }
    if (l && !l.area && shown(l)) {
      const p = where(l), hw = l.w / 2, hh = height(l) / 2;
      ctx.translate(p.x, p.y);
      ctx.rotate((l.rotation * Math.PI) / 180);
      ctx.lineWidth = 1.5 * k;
      ctx.strokeRect(-hw, -hh, l.w, hh * 2);
      ctx.beginPath(); ctx.moveTo(0, -hh); ctx.lineTo(0, -hh - 28 * k); ctx.stroke();
      ctx.fillStyle = "#fff";
      for (const [x, y] of [[-hw, -hh], [hw, -hh], [-hw, hh], [hw, hh], [0, -hh - 28 * k]]) {
        ctx.beginPath(); ctx.arc(x, y, 6 * k, 0, 7); ctx.fill(); ctx.stroke();
      }
    }
    ctx.restore();
  }

  // ---- panel ----
  const FIELDS = ["x", "y", "w", "rotation", "opacity", "toX", "toY", "start", "end", "tolerance"];
  function panel() {
    const l = current();
    $("layerList").replaceChildren(...[...list].reverse().map((item) => {
      const li = document.createElement("li");
      const eye = document.createElement("input"), name = document.createElement("button");
      eye.type = "checkbox";
      eye.checked = item.visible;
      eye.setAttribute("aria-label", `Show ${item.name}`);
      eye.onchange = () => { item.visible = eye.checked; commit(); };
      name.type = "button";
      name.textContent = item.name;
      name.setAttribute("aria-pressed", item.id === selected);
      name.onclick = () => { selected = item.id; refresh(); };
      li.append(eye, name);
      return li;
    }));
    $("props").hidden = !l;
    $("colourBox").hidden = !l;
    for (const k of color.KEYS) $(`adj_${k}`).value = l?.adjust?.[k] ?? 0;
    $("undoLayer").disabled = !past.canUndo;
    $("redoLayer").disabled = !past.canRedo;
    $("exportPhoto").hidden = isVideo() || !list.length;
    $("exportVideo").hidden = !isVideo() || !list.length;
    for (const el of document.querySelectorAll(".videoOnly")) el.hidden = !isVideo();
    for (const el of document.querySelectorAll(".photoOnly")) el.hidden = isVideo();
    if (!l) return;
    $("keyInfo").textContent = l.keys?.length ? `Keyframes at ${l.keys.map((k) => `${k.t}s`).join(", ")}` : "No keyframes";
    $("name").value = l.name;
    for (const f of FIELDS) $(`p_${f}`).value = l[f] ?? "";
    $("blend").value = l.blend;
    $("shadow").checked = l.shadow;
    $("keyOn").checked = l.key;
    $("p_tolerance").disabled = !l.key;
  }
  function refresh() { panel(); draw(); globalThis.drawTimeline?.(); }

  // Call after every finished change: records it for undo and saves it.
  function commit() {
    const { W, H } = size();
    list.forEach((l) => core.tidy(l, W, H));
    record();
    if (past.commit(list)) { touched = true; save(); }
    refresh();
  }
  function step(dir) {
    const state = past[dir]();
    if (!state) return;
    list = state;
    if (!current()) selected = list.at(-1)?.id ?? null;
    touched = true;
    save();
    refresh();
  }

  const freeName = (base) => {
    let name = base, n = 2;
    while (list.some((l) => l.name === name)) name = `${base} ${n++}`;
    return name;
  };
  async function addAsset(src) {
    const id = uid();
    assets.set(id, { src, img: await load(src), cuts: new Map() });
    return id;
  }
  async function add(src, name, { x, y, width, key = false, full = false, area = false, words, color: ink, under = false } = {}) {
    if (list.length >= 20) throw new Error("Use up to 20 layers.");
    const { W, H } = size();
    const l = { id: uid(), name: freeName(name), asset: await addAsset(src), x: x ?? W / 2, y: y ?? H / 2, w: 0,
      rotation: 0, opacity: 100, flip: false, blend: "source-over", visible: true, shadow: false, key, tolerance: 90,
      area, words, color: ink, start: 0, end: isVideo() ? Math.min(14400, video.duration || 14400) : 14400, toX: null, toY: null };
    const img = cut(l);
    l.w = width ?? W * 0.25;
    l.w = full ? W : Math.min(l.w, (H * 0.9 * img.width) / img.height, W);
    // An adjustment layer sits above earlier selections and below logos and text.
    list.splice(under ? list.reduce((n, item, i) => (item.area ? i + 1 : n), 0) : list.length, 0, l);
    selected = l.id;
    commit();
    return { layer: l, failed: Boolean(img.failed) };
  }

  function apply(c) {
    const l = list.find((item) => item.id === c.id), i = list.indexOf(l);
    selected = l.id;
    if (c.action === "change") Object.assign(l, c.changes);
    else if (c.action === "delete") { list.splice(i, 1); selected = list.at(-1)?.id ?? null; }
    else if (c.action === "duplicate") {
      if (list.length >= 20) return note("Use up to 20 layers.");
      const copy = { ...l, id: uid(), name: freeName(l.name), x: l.x + l.w * 0.15, y: l.y + l.w * 0.15 };
      list.splice(i + 1, 0, copy);
      selected = copy.id;
    } else {
      list.splice(i, 1);
      const to = { front: list.length, back: 0, forward: Math.min(list.length, i + 1), backward: Math.max(0, i - 1) }[c.action];
      list.splice(to, 0, l);
    }
    commit();
  }
  // True when the words were a layer command. It is done here, free, and never sent to the AI.
  function move(text) {
    if (!isVideo()) return false;
    const { W, H } = size(), t = video.currentTime;
    // The layer named in the sentence, otherwise the selected one.
    const l = list.find((item) => text.toLowerCase().includes(item.name.toLowerCase())) ?? current();
    const keys = l && animation.animate(text, l, t, W, H);
    if (!keys) return false;
    l.keys = keys;
    selected = l.id;
    sync(); // so commit() does not mistake the old pose for a hand edit
    commit();
    note(`Animated “${l.name}” from ${round(t)}s. Press play. No credits used.`);
    return true;
  }
  // ---- selections (photos): the AI marks the area once; the edit itself is done here ----
  let masks = new Map(), maskFile = null;
  async function selectAndEdit({ effect, target, invert }) {
    const { W, H } = size(), started = file, subject = invert ? "main subject" : target;
    if (busy) return;
    if (list.some((l) => l.name.toLowerCase() === target)) return note("Selections work on the base photo, not on added layers yet.");
    if (maskFile !== file) { masks = new Map(); maskFile = file; }
    busy = true;
    update();
    try {
      let mask = masks.get(subject);
      if (!mask) {
        note(`Finding the ${subject}. This uses photo edit credits.`);
        const still = snapshot($("photo")).toDataURL("image/jpeg", 0.92);
        const out = await api("/api/studio/edit", { kind: "photo", mime: "image/jpeg", data: still.split(",")[1], prompt: subject, layer: "mask" });
        mask = await load(`data:${out.mime};base64,${out.data}`);
      }
      if (file !== started) throw new Error("The file changed while the area was being found.");
      const c = canvas(W, H), x = c.getContext("2d", { willReadFrequently: true });
      x.drawImage(mask, 0, 0, W, H);
      const m = x.getImageData(0, 0, W, H).data;
      x.clearRect(0, 0, W, H);
      // Start from the photo as it looks with earlier area edits, so edits add up.
      const base = canvas(W, H), b = base.getContext("2d");
      b.drawImage($("photo"), 0, 0, W, H);
      for (const l of list) if (l.area && shown(l)) paint(b, l, l.x, l.y);
      if (effect === "blurry") { // shrinking and enlarging blurs in every browser
        const small = canvas(Math.ceil(W / 12), Math.ceil(H / 12));
        small.getContext("2d").drawImage(base, 0, 0, small.width, small.height);
        x.imageSmoothingQuality = "high";
        x.drawImage(small, 0, 0, W, H);
      } else x.drawImage(base, 0, 0, W, H);
      const data = x.getImageData(0, 0, W, H);
      if (effect !== "blurry") selection.adjust(data.data, effect);
      const full = canvas(W, H);
      full.getContext("2d").putImageData(data, 0, 0);
      const share = selection.applyMask(data.data, m, invert);
      if (share < 0.002 || share > 0.98) throw new Error(`Could not pick out the ${subject}. Try naming it differently.`);
      masks.set(subject, mask);
      x.putImageData(data, 0, 0);
      const fx = await addAsset(full.toDataURL("image/jpeg", 0.92));
      const made = await add(c.toDataURL("image/png"), `${effect} ${target}`, { full: true, area: true });
      made.layer.fx = fx;
      save();
      note("Done, as its own layer. Lower its opacity to soften it, or undo.");
    } catch (e) { note(e.message); }
    busy = false;
    update();
  }
  // ---- brand kit: logo and approved wording, placed free and never sent to the AI ----
  async function addBrand(items) {
    const { W, H } = size(), kit = brandKit.load(), started = file;
    if (!W) return note("Wait for the file to load.");
    if (items.some((i) => i.kind === "logo") && !kit.logo) return note("No logo saved yet. Add it under Brand ads, then try again.");
    busy = true;
    update();
    try {
      await brandKit.font(kit);
      video.pause();
      const edge = Math.min(W, H) * 0.04;
      let floor = H - edge; // wording stacks upwards from the bottom
      // The order line goes in first so that the offer sits above it.
      for (const item of [...items].sort((a, b) => (a.kind === "contact" ? -1 : b.kind === "contact" ? 1 : 0))) {
        if (file !== started) throw new Error("The file changed while the brand items were being added.");
        let src = kit.logo, width, x = W / 2, y;
        if (item.kind === "logo") {
          const img = await load(src), ratio = img.height / img.width;
          width = Math.min(W * 0.22, (H * 0.15) / ratio);
          x = edge + width / 2;
          y = edge + (width * ratio) / 2;
        } else {
          const offer = item.kind === "offer", font = `bold 90px "${kit.font}", sans-serif`;
          const c = canvas(8, 8), g = c.getContext("2d");
          g.font = font;
          Object.assign(c, { width: Math.ceil(g.measureText(item.text).width) + 100, height: 150 });
          g.fillStyle = offer ? kit.accent : kit.bg;
          g.fillRect(0, 0, c.width, c.height);
          Object.assign(g, { font, fillStyle: offer ? brandKit.readable(kit.accent) : kit.ink, textBaseline: "middle", textAlign: "center" });
          g.fillText(item.text, c.width / 2, c.height / 2);
          width = Math.min(W * 0.9, (c.width / c.height) * H * (offer ? 0.1 : 0.07));
          const high = (width * c.height) / c.width;
          y = floor - high / 2;
          floor -= high + edge / 2;
          src = c.toDataURL("image/png");
        }
        // Asking again replaces the earlier copy, so there is never a second logo or a stale offer.
        list = list.filter((l) => l.brand !== item.kind);
        const { layer } = await add(src, item.kind, { x, y, width });
        layer.brand = item.kind;
        commit();
      }
      note("Added from your brand kit. No credits used.");
    } catch (e) { note(e.message || "Could not add the brand items."); }
    busy = false;
    update();
  }
  function brand(text) {
    const wanted = brandKit.parse(text, brandKit.load());
    if (!wanted || !file) return false;
    if (wanted.error) note(wanted.error);
    else if (!busy) addBrand(wanted.items);
    return true;
  }

  function command(text) {
    if (brand(text)) return true;
    const pick = !isVideo() && size().W && selection.parse(text);
    if (pick) { selectAndEdit(pick); return true; }
    if (!list.length) return false;
    const tone = color.parse(text);
    if (tone) return recolour(tone), true;
    const mask = shapeMask.parse(text);
    if (mask) { reshape(mask); return true; }
    if (isVideo() && /\b(word by word|letter by letter)\b/i.test(text)) { reveal(text); return true; }
    if (move(text)) return true;
    const { W, H } = size();
    const c = core.command(text, list, selected, W, H);
    if (!c) return false;
    if (c.error) note(c.error);
    else { apply(c); note(`Updated “${c.name}”. No credits used.`); }
    return true;
  }

  // ---- typed masks: cut a layer to a shape, or bring its whole picture back ----
  async function reshape({ name, shape }) {
    const l = list.find((item) => item.name.toLowerCase() === name) ?? (/^(it|this|layer)$/.test(name) ? current() : null);
    if (!l || l.area) { note(l ? "Shapes work on pictures, logos and text, not selections." : "No layer has that name."); return false; }
    if (shape === "restore") {
      if (!l.fx) { note("That layer has no mask."); return false; }
      l.asset = l.fx;
    } else {
      const img = assets.get(l.asset).img, W = img.width, H = img.height, c = canvas(W, H), x = c.getContext("2d");
      x.beginPath();
      if (shape === "oval") { // a true circle, centred, on a picture of any shape
        const r = Math.min(W, H) / 2;
        x.arc(W / 2, H / 2, r, 0, Math.PI * 2);
      } else x.roundRect(0, 0, W, H, Math.min(W, H) * 0.15);
      x.clip();
      x.drawImage(img, 0, 0);
      l.fx ??= l.asset;
      l.asset = await addAsset(c.toDataURL("image/png"));
    }
    selected = l.id;
    commit();
    note(`Updated “${l.name}”. No credits used.`);
    return true;
  }

  // ---- colour: sliders preview while dragged and are recorded when released ----
  function setColour(l, key, value) {
    l.adjust = { ...l.adjust, [key]: Math.min(100, Math.max(-100, value)) };
  }
  for (const k of color.KEYS) {
    $(`adj_${k}`).oninput = () => { const l = current(); if (l) { setColour(l, k, Number($(`adj_${k}`).value)); draw(); } };
    $(`adj_${k}`).onchange = () => commit();
  }
  $("resetColour").onclick = () => { const l = current(); if (l) { delete l.adjust; commit(); } };
  function recolour({ key, by, name }) {
    const l = list.find((item) => item.name.toLowerCase() === name) ?? (/^(it|this|layer)$/.test(name) ? current() : null);
    if (!l) { note("No layer has that name."); return false; }
    setColour(l, key, (l.adjust?.[key] ?? 0) + by);
    selected = l.id;
    commit();
    note(`Updated “${l.name}”. No credits used.`);
    return true;
  }
  $("addAdjust").onclick = async () => {
    const { W, H } = size();
    if (!file || !W || isVideo()) return;
    const c = canvas(W, H), x = c.getContext("2d");
    x.drawImage($("photo"), 0, 0, W, H);
    for (const l of list) if (l.area && shown(l)) paint(x, l, l.x, l.y);
    try {
      const made = await add(c.toDataURL("image/png"), "colour adjustment", { full: true, area: true, under: true });
      made.layer.fx = made.layer.asset;
      save();
      note("Move the colour sliders. Brush “Paint it away” to keep the change off some areas.");
    } catch (e) { note(e.message); }
  };

  // ---- "put the logo on the cup": find the cup, move the layer there, optionally follow it ----
  let caution = "";
  function named(name) {
    const key = name.toLowerCase().replace(/^(our|the|my|a|an)\s+/, "");
    if (/^(it|this|layer)$/.test(key)) return current();
    return list.findLast((l) => l.name.toLowerCase() === key)
      ?? list.findLast((l) => l.name.toLowerCase().includes(key) || key.includes(l.name.toLowerCase()));
  }
  const moment = (t) => new Promise((done) => {
    if (Math.abs(video.currentTime - t) < 0.001) return done();
    video.addEventListener("seeked", done, { once: true });
    video.currentTime = t;
  });
  async function placeOn({ name, target, where, follow }) {
    const l = named(name), { W, H } = size(), started = file;
    if (!l || l.area) { note(`Add “${name}” first, then ask again.`); return false; }
    selected = l.id;
    if (isVideo()) {
      video.pause();
      if (video.currentTime < l.start || video.currentTime > l.end) await moment(l.start);
    }
    let box, spot;
    if (target) {
      busy = true;
      update();
      note(`Looking for the ${target}…`);
      try {
        const still = snapshot(isVideo() ? video : $("photo"));
        const k = Math.min(1, 1280 / Math.max(still.width, still.height));
        const small = canvas(Math.round(still.width * k), Math.round(still.height * k));
        small.getContext("2d").drawImage(still, 0, 0, small.width, small.height);
        ({ box } = await api("/api/studio/locate", { target, data: small.toDataURL("image/jpeg", 0.85).split(",")[1] }));
      } catch (e) { note(e.message); }
      busy = false;
      update();
      if (!box || file !== started || !list.includes(l)) return false;
      const bw = box.w * W, bh = box.h * H, pose = isVideo() && l.keys?.length ? animation.sample(l, video.currentTime) : l;
      // Something placed on an object should fit on it.
      let grow = 1;
      if (where === "on") grow = Math.min(1, (bw * 0.8) / pose.w, (bh * 0.8) / ((pose.w * height(l)) / l.w));
      const w = Math.max(4, pose.w * grow), hh = (w * height(l)) / l.w, gap = H * 0.02;
      const inside = (v, half, max) => (half * 2 >= max ? max / 2 : Math.min(max - half, Math.max(half, v)));
      spot = { x: inside((box.x + box.w / 2) * W, w / 2, W),
        y: inside(where === "above" ? box.y * H - hh / 2 - gap : where === "below" ? (box.y + box.h) * H + hh / 2 + gap : (box.y + box.h / 2) * H, hh / 2, H) };
      if (grow < 1) l.keys = l.keys?.map((k) => ({ ...k, w: k.w * grow }));
      l.w *= grow;
    }
    if (follow && isVideo()) {
      const out = await tracker.follow(l.id, { box, at: spot });
      if (out.ok) { caution = out.lost ? out.message : ""; note(out.message); return true; }
      if (!spot) { note(out.message); return false; }
      caution = `It was placed, but not followed. ${out.message}`;
    }
    if (spot) {
      // A layer with keyframes is moved as a whole, so it keeps its animation.
      if (l.keys?.length) {
        const was = animation.sample(l, video.currentTime);
        l.keys = l.keys.map((k) => ({ ...k, x: k.x + spot.x - was.x, y: k.y + spot.y - was.y }));
      }
      Object.assign(l, spot, { toX: null, toY: null });
      sync();
      commit();
    }
    note(caution || `Placed “${l.name}” ${where} the ${target}.`);
    return true;
  }

  // ---- planner steps: each resolves to true when it worked ----
  async function runStep(s) {
    const n = list.length;
    caution = "";
    if (s.type === "place") return placeOn(s);
    if (s.type === "brand") {
      const wanted = brandKit.parse(s.command, brandKit.load());
      if (!wanted?.items) { note(wanted?.error ?? "Name what to add from your brand kit, for example “add our logo”."); return false; }
      await addBrand(wanted.items);
      return $("note").textContent.startsWith("Added");
    }
    if (s.type === "select") await selectAndEdit({ effect: s.effect, target: s.target, invert: s.target === "background" });
    else if (s.type === "add") { $("prompt").value = s.command; await generate(); }
    else if (s.type === "text") { $("textValue").value = s.command; await $("addText").onclick(); }
    else if (s.type === "animate") return /\b(word by word|letter by letter)\b/i.test(s.command) ? reveal(s.command) : move(s.command);
    else if (s.type === "layer" && shapeMask.parse(s.command)) return reshape(shapeMask.parse(s.command));
    else if (s.type === "layer" && color.parse(s.command)) return recolour(color.parse(s.command));
    else if (s.type === "layer") {
      const { W, H } = size(), c = core.command(s.command, list, selected, W, H);
      if (!c || c.error) { note(c?.error ?? "No layer matches that."); return false; }
      apply(c);
      return true;
    } else {
      const still = isVideo() ? undefined : snapshot($("photo"));
      await send(isVideo() ? "video" : "photo", file.type, file, s.command, undefined, still);
      return $("note").textContent.startsWith("Check the result");
    }
    return list.length > n;
  }

  // ---- adding ----
  const itemName = (text) => text.toLowerCase()
    .replace(/^(please )?(add|put|place|insert|create)\s+(an?|the|some)?\s*/, "")
    .replace(/\s+(at|on|in|to|near|by|beside)\s.*$/, "").replace(/[^\p{L}\p{N} '-]/gu, "").trim().slice(0, 40);

  async function generate() {
    if (command($("prompt").value)) return;
    const text = $("prompt").value.trim(), name = itemName(text);
    if (!name) return note("Say what to add, for example “add a plant at the top left”.");
    if (/^(remove|delete|erase|change|replace|make|turn)\b/i.test(text)) return note("A new layer can only add something. Use “Edit photo” for other changes.");
    const { W, H } = size();
    if (!W) return note("Wait for the file to load.");
    video.pause();
    // Green things need a magenta backdrop and pink things need a green one, or parts of them vanish.
    const backdrop = /pink|purple|magenta|violet|lilac|flamingo|orchid|rose/i.test(text) ? "green" : "magenta";
    const spot = area.point ?? placeWords.position(text) ?? { x: 0.5, y: 0.5 };
    const width = (area.widthShare ?? 0.25) * W;
    const started = file;
    busy = true;
    update();
    note("Creating the new layer. This can take a few minutes. Keep this page open.");
    try {
      const still = snapshot(isVideo() ? video : $("photo")).toDataURL("image/jpeg", 0.92);
      const out = await api("/api/studio/edit", { kind: "photo", mime: "image/jpeg", data: still.split(",")[1], prompt: text, layer: backdrop });
      if (file !== started) throw new Error("The file changed while the layer was being made.");
      const { failed } = await add(`data:${out.mime};base64,${out.data}`, name, { x: spot.x * W, y: spot.y * H, width, key: true });
      area.clear();
      $("prompt").value = "";
      note(failed ? "Added, but the backdrop could not be removed cleanly. Raise “Cut-out strength”, or delete it and try again."
        : "Added as its own layer. Drag it, or type something like “make it smaller” — free.");
    } catch (e) { note(e.message); }
    busy = false;
    update();
  }

  $("addLayer").onclick = generate;
  $("ownImage").onchange = async () => {
    const f = $("ownImage").files[0];
    $("ownImage").value = "";
    if (!f) return;
    if (f.size > 8e6) return note("Use a picture under 8 MB.");
    try {
      const src = `data:${f.type};base64,${await base64(f)}`;
      await add(src, f.name.replace(/\.\w+$/, "").slice(0, 40) || "picture");
    } catch (e) { note(e.message || "Could not open that picture."); }
  };
  const textImage = (text, color, look) => textStyle.image(text, color, look);
  $("addText").onclick = async () => {
    const text = $("textValue").value.trim(), color = $("textColor").value;
    if (!text) return note("Type the words first.");
    try {
      await add(textImage(text, color).toDataURL("image/png"), text.slice(0, 40), { words: text, color, width: size().W * Math.min(0.8, 0.04 * Math.max(text.length, 5)) });
      $("textValue").value = "";
    } catch (e) { note(e.message); }
  };

  // ---- animated text: each word or letter becomes its own layer, so timeline and export just work ----
  async function reveal(sentence) {
    const by = sentence.match(/\b(word|letter) by \1\b/i)?.[1].toLowerCase();
    const texts = list.filter((l) => l.words);
    const l = texts.find((t) => sentence.toLowerCase().includes(t.name.toLowerCase())) ?? (current()?.words ? current() : texts.at(-1));
    if (!l) { note("Add the words with “Add text” first."); return false; }
    const parts = textSplit.split(l.words, by);
    if (list.length - 1 + parts.length > 20) { note(`That needs ${parts.length} layers and the limit is 20. Try word by word or shorter text.`); return false; }
    const { W, H } = size(), t = video.currentTime, started = file, m = canvas(8, 8).getContext("2d");
    Object.assign(m, { font: textStyle.font(l.look), letterSpacing: `${l.look?.spacing ?? 0}px` });
    await textStyle.ready(l.look);
    const full = textImage(l.words, l.color, l.look).width, scale = l.w / full, angle = (l.rotation * Math.PI) / 180;
    const gap = by === "word" ? 0.3 : 0.08, style = /\bfade\b/i.test(sentence) ? "fade it in" : "pop it in";
    const made = [];
    for (const [i, { piece, before }] of parts.entries()) {
      const image = textImage(piece, l.color, l.look);
      const off = (textStyle.pad(l.look) + m.measureText(before).width + m.measureText(piece).width / 2 - full / 2) * scale;
      const p = { ...l, id: uid(), name: `${by} ${i + 1} ${piece}`.slice(0, 40), words: undefined, keys: undefined, toX: null, toY: null,
        x: l.x + off * Math.cos(angle), y: l.y + off * Math.sin(angle), w: image.width * scale };
      p.asset = await addAsset(image.toDataURL("image/png"));
      p.keys = animation.animate(`${style} over 0.4s`, p, t + i * gap, W, H);
      if (!p.keys) { note("Not enough time left in the video. Move to an earlier moment."); return false; }
      made.push(p);
    }
    if (file !== started || !list.includes(l)) return false;
    list.splice(list.indexOf(l), 1, ...made);
    selected = made[0].id;
    sync();
    commit();
    note(`The words now arrive ${by} by ${by} from ${round(t)}s. Press play. Undo joins them back.`);
    return true;
  }

  // ---- text looks: redraws the words, keeping the letters the same size ----
  async function restyle(change) {
    const l = current()?.words ? current() : list.filter((t) => t.words).at(-1);
    if (!l) { note("Add some text first."); return false; }
    const { color: fill, ...rest } = change, color = fill ?? l.color, look = { ...l.look, ...rest };
    if (fill && !rest.color2) delete look.color2;
    const started = file;
    await Promise.all([textStyle.ready(l.look), textStyle.ready(look)]);
    const before = textImage(l.words, l.color, l.look).width, after = textImage(l.words, color, look);
    const asset = await addAsset(after.toDataURL("image/png"));
    if (file !== started || !list.includes(l)) return false;
    const grow = after.width / before;
    Object.assign(l, { asset, look, color, w: l.w * grow, keys: l.keys?.map((k) => ({ ...k, w: k.w * grow })) });
    selected = l.id;
    sync();
    commit();
    note("Text style changed. Undo brings the old one back.");
    return true;
  }
  const chosen = () => ({ font: $("textFont").value, color: $("textColor").value, color2: $("textGrad").checked ? $("textColor2").value : undefined,
    outline: Number($("textOutline").value), outlineColor: $("textOutlineColor").value, spacing: Number($("textSpacing").value) });
  $("restyle").onclick = () => restyle(chosen());
  $("textPreset").onchange = () => { const p = textStyle.PRESETS[$("textPreset").value]; if (p) restyle({ color2: undefined, outline: 0, spacing: 0, ...p }); };

  // A styled, animated headline for the ad templates.
  async function title({ text, look, y, width, at }) {
    const { color, ...rest } = look, { W, H } = size();
    await textStyle.ready(rest);
    const image = textImage(text, color, rest);
    // Short words would otherwise be very tall and run into each other.
    await add(image.toDataURL("image/png"), text.slice(0, 40), { words: text, color, look: rest, width: Math.min(W * width, H * 0.13 * (image.width / image.height)) });
    const l = current();
    Object.assign(l, { x: W / 2, y: H * y });
    l.keys = at === null ? undefined : animation.animate("pop it in over 0.5s", l, at, W, H) ?? undefined; // null: a still picture
    sync();
    commit();
  }

  // ---- panel controls ----
  for (const f of FIELDS) $(`p_${f}`).onchange = () => {
    const l = current();
    if (!l) return;
    const raw = $(`p_${f}`).value;
    if (raw === "" && f !== "toX" && f !== "toY") return panel();
    l[f] = raw === "" ? null : Number(raw);
    if (f === "tolerance") l[f] = Math.min(200, Math.max(20, l[f]));
    commit();
  };
  const set = (id, key, read) => ($(id).onchange = () => { const l = current(); if (l) { l[key] = read($(id)); commit(); } });
  set("name", "name", (el) => el.value.trim().slice(0, 40) || "layer");
  set("blend", "blend", (el) => el.value);
  set("shadow", "shadow", (el) => el.checked);
  set("keyOn", "key", (el) => el.checked);
  for (const [id, action] of [["front", "forward"], ["back", "backward"], ["dup", "duplicate"], ["del", "delete"]])
    $(id).onclick = () => { if (current()) apply({ id: selected, action }); };
  $("addKey").onclick = () => {
    const l = current();
    if (l) { l.keys = animation.setKey(l.keys, video.currentTime, l, $("ease").value); commit(); }
  };
  $("removeKey").onclick = () => {
    const l = current();
    if (l?.keys) { l.keys = l.keys.filter((k) => Math.abs(k.t - video.currentTime) > 0.1); commit(); }
  };
  $("clearKeys").onclick = () => { const l = current(); if (l) { delete l.keys; commit(); } };
  $("flipLayer").onclick = () => { const l = current(); if (l) { l.flip = !l.flip; commit(); } };
  $("undoLayer").onclick = () => step("undo");
  $("redoLayer").onclick = () => step("redo");
  $("runCommand").onclick = () => {
    if (command($("commandText").value)) $("commandText").value = "";
    else note("Try “make the plant smaller” or “move it 20px left”. Use a layer’s name from the list.");
  };
  $("commandText").onkeydown = (e) => { if (e.key === "Enter") $("runCommand").click(); };
  $("zoom").onchange = () => {
    const z = Number($("zoom").value);
    stage.style.width = z ? `${stage.width * z}px` : "";
    stage.style.maxWidth = z ? "none" : "";
    stage.style.maxHeight = z ? "none" : "";
    draw();
  };

  // ---- direct handling on the picture ----
  const pointer = (e) => {
    const r = stage.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * stage.width, y: ((e.clientY - r.top) / r.height) * stage.height };
  };
  // A point in the layer's own unrotated space.
  const local = (l, p) => {
    const c = where(l), a = (-l.rotation * Math.PI) / 180, dx = p.x - c.x, dy = p.y - c.y;
    return { x: dx * Math.cos(a) - dy * Math.sin(a), y: dx * Math.sin(a) + dy * Math.cos(a) };
  };
  function solid(l, p) {
    const q = local(l, p), img = cut(l), h = height(l);
    if (Math.abs(q.x) > l.w / 2 || Math.abs(q.y) > h / 2) return false;
    const u = (l.flip ? -q.x : q.x) / l.w + 0.5, v = q.y / h + 0.5;
    const px = img.getContext("2d").getImageData(Math.min(img.width - 1, u * img.width), Math.min(img.height - 1, v * img.height), 1, 1).data;
    return px[3] > 20;
  }
  stage.onpointerdown = (e) => {
    stage.focus({ preventScroll: true });
    const p = pointer(e), k = screen(), l = current();
    let mode = null;
    if (l && !l.area && shown(l)) {
      const q = local(l, p), hw = l.w / 2, hh = height(l) / 2;
      if (Math.hypot(q.x, q.y + hh + 28 * k) < 14 * k) mode = "rotate";
      else if (Math.hypot(Math.abs(q.x) - hw, Math.abs(q.y) - hh) < 14 * k) mode = "scale";
    }
    if (!mode) {
      const hit = [...list].reverse().find((item) => !item.area && shown(item) && solid(item, p));
      selected = hit?.id ?? null;
      mode = hit && "move";
    }
    const target = current();
    if (mode && target) {
      const c = where(target);
      drag = { mode, p, from: { ...target }, c, d: Math.hypot(p.x - c.x, p.y - c.y) || 1 };
      stage.setPointerCapture(e.pointerId);
    }
    refresh();
  };
  // ---- brush: paint a selection's edge by hand; free, and undo removes one stroke ----
  const dragHandlers = { down: stage.onpointerdown };
  let stroke = null;
  function dab(e) {
    const { l, work, mode } = stroke, q = local(l, pointer(e)), k = work.width / l.w;
    const at = { x: ((l.flip ? -q.x : q.x) + l.w / 2) * k, y: (q.y + height(l) / 2) * k };
    const radius = (Number($("brushSize").value) * screen() * k) / 2, from = stroke.last ?? at;
    const x = work.getContext("2d"), steps = Math.max(1, Math.ceil(Math.hypot(at.x - from.x, at.y - from.y) / (radius / 3)));
    for (let i = 1; i <= steps; i++) {
      const cx = from.x + ((at.x - from.x) * i) / steps, cy = from.y + ((at.y - from.y) * i) / steps;
      x.save();
      x.beginPath();
      x.arc(cx, cy, radius, 0, Math.PI * 2);
      if (mode === "remove") { x.globalCompositeOperation = "destination-out"; x.fill(); }
      else { x.clip(); x.drawImage(assets.get(l.fx).img, 0, 0, work.width, work.height); }
      x.restore();
    }
    stroke.last = at;
    assets.get(l.asset).cuts.clear();
    draw();
  }
  stage.onpointerdown = (e) => {
    const mode = $("brush").value, l = current();
    if (!mode) return dragHandlers.down(e);
    if (!l || !shown(l)) return note("Pick a layer to brush.");
    if (l.area && !l.fx) return note("Make this selection again to brush it.");
    l.fx ??= l.asset;
    const img = assets.get(l.asset).img, work = canvas(img.width, img.height), id = uid();
    work.getContext("2d").drawImage(img, 0, 0);
    assets.set(id, { src: "", img: work, cuts: new Map() });
    stroke = { l, work, mode, id, before: l.asset };
    l.asset = id;
    stage.setPointerCapture(e.pointerId);
    dab(e);
  };
  const endStroke = () => {
    if (!stroke) return;
    assets.get(stroke.id).src = stroke.work.toDataURL("image/png");
    stroke = null;
    commit();
  };
  for (const name of ["pointerup", "pointercancel"]) stage.addEventListener(name, endStroke);

  stage.onpointermove = (e) => {
    if (stroke) return dab(e);
    const l = current();
    if (!drag || !l) return;
    const p = pointer(e), { from, c } = drag, { W, H } = size(), near = 6 * screen();
    guides = [];
    if (drag.mode === "scale") l.w = round(Math.max(4, from.w * Math.hypot(p.x - c.x, p.y - c.y) / drag.d));
    else if (drag.mode === "rotate") {
      let deg = (Math.atan2(p.y - c.y, p.x - c.x) * 180) / Math.PI + 90;
      if (deg > 180) deg -= 360;
      l.rotation = e.shiftKey ? Math.round(deg / 15) * 15 : round(deg);
    } else {
      let x = c.x + p.x - drag.p.x, y = c.y + p.y - drag.p.y;
      const h = height(l);
      if (!e.altKey) { // snap the middle or an edge to the picture's middle and edges
        const sx = [[W / 2, W / 2], [l.w / 2, 0], [W - l.w / 2, W]].find(([v]) => Math.abs(x - v) < near);
        const sy = [[H / 2, H / 2], [h / 2, 0], [H - h / 2, H]].find(([v]) => Math.abs(y - v) < near);
        if (sx) { x = sx[0]; guides.push({ x: sx[1] }); }
        if (sy) { y = sy[0]; guides.push({ y: sy[1] }); }
      }
      shift(l, from, x - c.x, y - c.y);
    }
    refresh();
  };
  stage.onpointerup = stage.onpointercancel = () => { if (drag) { drag = null; guides = []; commit(); } };
  // Moving a gliding layer carries its whole path along.
  function shift(l, from, dx, dy) {
    l.x = round(from.x + dx);
    l.y = round(from.y + dy);
    if (from.toX !== null) l.toX = round(from.toX + dx);
    if (from.toY !== null) l.toY = round(from.toY + dy);
  }
  stage.onkeydown = (e) => {
    const l = current(), mod = e.ctrlKey || e.metaKey, key = e.key.toLowerCase();
    if (mod && key === "z") { e.preventDefault(); return step(e.shiftKey ? "redo" : "undo"); }
    if (mod && key === "y") { e.preventDefault(); return step("redo"); }
    if (!l) return;
    if (mod && key === "d") { e.preventDefault(); return apply({ id: l.id, action: "duplicate" }); }
    if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); return apply({ id: l.id, action: "delete" }); }
    const dir = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[key];
    if (!dir) return;
    e.preventDefault();
    const by = e.shiftKey ? 10 : e.altKey ? 0.1 : 1;
    shift(l, { ...l }, dir[0] * by, dir[1] * by);
    commit();
  };

  // ---- export ----
  $("exportPhoto").onclick = () => {
    const { W, H } = size(), c = canvas(W, H), x = c.getContext("2d");
    x.drawImage($("photo"), 0, 0, W, H);
    for (const l of list) if (l.visible) paint(x, l, l.x, l.y);
    c.toBlob((blob) => {
      const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: "edited.png", textContent: "Download" });
      const img = Object.assign(document.createElement("img"), { src: a.href, alt: "Finished picture" });
      $("result").replaceChildren(img, document.createElement("br"), a);
      note("Done, at full size. Your layers are still editable.");
    }, "image/png");
  };
  // The picture (or the video's current frame) with its layers, for other panels. Null if nothing is open.
  function composite({ withoutBrand = false } = {}) {
    const { W, H } = size();
    if (!file || !W) return null;
    const c = canvas(W, H), x = c.getContext("2d");
    x.drawImage(isVideo() ? video : $("photo"), 0, 0, W, H);
    for (const l of list) if (shown(l) && !(withoutBrand && l.brand)) { const p = where(l); paint(x, l, p.x, p.y); }
    return c;
  }
  // The whole video with its layers, and optionally one full-size picture over everything.
  async function videoWith(overlay) {
    const frames = list.some((l) => l.keys?.length) ? render(overlay) : undefined;
    let flat;
    if (!frames) {
      flat = list.filter((l) => l.visible && l.end > l.start).map((l) => {
        // Each layer is flattened with its rotation, fade and shadow, then placed by ffmpeg.
        const h = height(l), pad = l.shadow ? l.w * 0.2 : 2, side = Math.ceil(Math.hypot(l.w, h) + pad * 2);
        const c = canvas(side, side);
        paint(c.getContext("2d"), l, side / 2, side / 2);
        return { image: c.toDataURL("image/png").split(",")[1], x: l.x - side / 2, y: l.y - side / 2,
          toX: (l.toX ?? l.x) - side / 2, toY: (l.toY ?? l.y) - side / 2, start: l.start, end: l.end };
      });
      if (overlay) flat.push({ image: overlay.toDataURL("image/png").split(",")[1], x: 0, y: 0, toX: 0, toY: 0, start: 0, end: Math.min(14400, video.duration || 14400) });
    }
    return api("/api/studio/layers", { video: await upload(file), width: video.videoWidth, height: video.videoHeight, frames, layers: flat });
  }
  $("exportVideo").onclick = async () => {
    if (busy) return;
    busy = true;
    update();
    note("Putting your layers into the video…");
    try {
      const out = await videoWith();
      show(out, "video");
      note("Done. Play it to check. Your layers are still editable.");
    } catch (e) { note(e.message); }
    busy = false;
    update();
  };

  // Animated export: the browser draws the layers for every frame, so it matches the preview.
  // Identical frames are sent once.
  function render(overlay) {
    const { W, H } = size(), c = canvas(W & ~1, H & ~1), x = c.getContext("2d"), fps = 24;
    const images = [], runs = [], seen = new Map();
    let bytes = 0, before;
    for (let i = 0; i < Math.ceil(Math.min(14400, video.duration || 14400) * fps); i++) {
      const t = i / fps;
      const shownNow = list.filter((l) => l.visible && t >= l.start && t <= l.end)
        .map((l) => (l.keys?.length ? { ...l, ...animation.sample(l, t) } : { ...l, ...core.at(l, t) }));
      const look = shownNow.map((p) => `${p.id} ${p.x} ${p.y} ${p.w} ${p.rotation} ${p.opacity}`).join();
      if (look === before) { runs.at(-1)[1]++; continue; } // nothing moved, so hold the last picture
      before = look;
      if (!seen.has(look)) {
        x.clearRect(0, 0, W, H);
        for (const p of shownNow) paint(x, p, p.x, p.y);
        if (overlay) x.drawImage(overlay, 0, 0);
        const png = c.toDataURL("image/png").split(",")[1];
        if (images.length >= 1464 || (bytes += png.length) > 45e6) throw new Error("There is too much movement to export. Shorten the moves or use smaller layers.");
        seen.set(look, images.push(png) - 1);
      }
      runs.push([seen.get(look), 1]);
    }
    return { fps, images, runs };
  }

  // ---- saving on this device, so a reload never loses paid layers ----
  const db = () => new Promise((done, fail) => {
    const r = indexedDB.open("editor-layers", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("saves");
    r.onsuccess = () => done(r.result);
    r.onerror = () => fail(r.error);
  });
  const store = async (mode, run) => {
    const d = await db();
    try {
      return await new Promise((done, fail) => {
        const t = d.transaction("saves", mode), r = run(t.objectStore("saves"));
        t.oncomplete = () => done(r.result);
        t.onerror = t.onabort = () => fail(t.error);
      });
    } finally { d.close(); }
  };
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      if (!owner || !touched || !file) return;
      const used = [...new Set(list.flatMap((l) => (l.fx ? [l.asset, l.fx] : [l.asset])))];
      try {
        await store("readwrite", (s) => (list.length
          ? s.put({ base: file, name: file.name, type: file.type, list, assets: used.map((id) => [id, assets.get(id).src]) }, owner)
          : s.delete(owner)));
      } catch { note("This browser could not save your layers. Export before you leave."); }
    }, 400);
  }
  async function openSaved(saved) {
    history.length = 0;
    for (const [id, src] of saved.assets) assets.set(id, { src, img: await load(src), cuts: new Map() });
    open(new File([saved.base], saved.name, { type: saved.type }));
    list = saved.list;
    selected = list.at(-1)?.id ?? null;
    past.reset(list);
  }

  // ---- sharing with teammates ----
  const dataUrl = (blob) => new Promise((done, fail) => { const r = new FileReader(); r.onload = () => done(r.result); r.onerror = fail; r.readAsDataURL(blob); });
  $("shareProject").onclick = async () => {
    if (!file || !list.length) return note("Add a file and at least one layer first.");
    $("shareProject").disabled = true;
    note("Saving to the server…");
    try {
      const used = [...new Set(list.flatMap((l) => (l.fx ? [l.asset, l.fx] : [l.asset])))];
      const body = new Blob([JSON.stringify({ name: file.name, type: file.type, base: await dataUrl(file), list, assets: used.map((id) => [id, assets.get(id).src]) })]);
      const r = await fetch("/api/projects", { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(r.status === 401 ? "Sign in first, then share." : data.error ?? "Could not share.");
      $("shareLink").value = `${location.origin}${location.pathname}?p=${data.id}`;
      $("shareLink").hidden = false;
      note("Saved. Send this link to a teammate.");
    } catch (e) { note(e.message); }
    $("shareProject").disabled = false;
  };
  const shared = new URLSearchParams(location.search).get("p");
  if (shared) (async () => {
    const r = await fetch(`/api/projects/${encodeURIComponent(shared)}`);
    if (!r.ok) return note(r.status === 401 ? "Sign in first, then open the link again." : "That shared project is no longer available.");
    const saved = await r.json();
    // Another person made this file: only embedded pictures and video are loaded.
    if (!Array.isArray(saved.list) || saved.list.length > 20 || !saved.assets.every(([, src]) => src.startsWith("data:image/")) || !/^data:(image|video)\//.test(saved.base))
      throw new Error("unsafe");
    saved.base = await (await fetch(saved.base)).blob();
    await openSaved(saved);
    refresh();
  })().catch(() => note("Could not open the shared project."));

  $("restore").onclick = async () => {
    try {
      const saved = await store("readonly", (s) => s.get(owner));
      if (!saved || busy) return;
      await openSaved(saved);
      $("restore").hidden = true;
      refresh();
    } catch { note("Could not restore the saved session."); }
  };
  api("/api/me").then(async (me) => {
    owner = me.email;
    $("restore").hidden = !(await store("readonly", (s) => s.get(owner))) || Boolean(file);
  }).catch(() => {});

  for (const type of ["seeked", "loadeddata", "timeupdate"]) video.addEventListener(type, draw);
  video.addEventListener("play", function tick() { draw(); if (!video.paused && !video.ended) requestAnimationFrame(tick); });
  $("photo").addEventListener("load", () => {
    const { W, H } = size();
    list.forEach((l) => core.tidy(l, W, H));
    refresh();
  });
  video.addEventListener("loadedmetadata", refresh);

  return {
    command,
    brand,
    run: runStep,
    warning: () => caution,
    composite,
    videoWith,
    restyle,
    title,
    timeline: {
      layers: () => list,
      selected: () => selected,
      select(id) { selected = id; refresh(); },
      redraw: draw,
      commit() { draw(); commit(); }, // draw first, so poses match the new keyframe times
    },
    context: () => ({ layers: list.map((l) => l.name), selected: current()?.name }),
    found: (target) => maskFile === file && masks.has(target === "background" ? "main subject" : target),
    // A newly chosen file starts a new project.
    reset() { clearTimeout(saveTimer); list = []; selected = null; touched = false; past.reset(list); $("restore").hidden = true; refresh(); },
    baseChanged() { $("layerBox").hidden = true; touched ||= list.length > 0; save(); },
  };
})();
