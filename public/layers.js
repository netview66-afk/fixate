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

  // A layer's source is a picture, or a video that keeps its own clock.
  const sounding = (src) => new Promise((done, fail) => {
    const a = new Audio();
    a.preload = "auto";
    a.onloadeddata = () => done(Object.assign(a, { width: 100, height: 20 }));
    a.onerror = () => fail(new Error("This browser can't play that sound. Try an MP3."));
    a.src = src;
  });
  // How loud and solid a clip is at time t, given its fades.
  const gain = (l, t) => Math.max(0, Math.min(1, l.fadeIn ? (t - l.start) / l.fadeIn : 1, l.fadeOut ? (Math.min(l.end, video.duration || l.end) - t) / l.fadeOut : 1));
  const media = (src) => src.startsWith("data:audio/") ? sounding(src) : (!src.startsWith("data:video/") ? load(src) : new Promise((done, fail) => {
    const v = Object.assign(document.createElement("video"), { muted: true, preload: "auto", playsInline: true });
    v.onloadeddata = () => { v.width = v.videoWidth; v.height = v.videoHeight; done(v); };
    v.onseeked = () => draw();
    v.onerror = () => fail(new Error("This browser can't play that video. Try an MP4."));
    v.src = src;
  }));
  // Each video layer follows the main video's clock. A copy of a layer shares its source, so only one of them leads.
  function follow() {
    const led = new Set();
    for (const l of [...list].reverse()) {
      const v = assets.get(l.asset)?.img;
      if (!(l.video || l.audio) || !v || led.has(v)) continue;
      const speed = l.speed || 1, t = footage(l, video.currentTime), on = l.visible && video.currentTime >= l.start && video.currentTime <= l.end && t < v.duration;
      if (on) led.add(v);
      v.muted = l.mute || l.freeze || l.reverse || video.muted || video.paused;
      if (on) { v.playbackRate = speed; v.volume = Math.min(1, ((l.volume ?? 100) / 100) * gain(l, video.currentTime)); }
      if (on && !video.paused && !l.freeze && !l.reverse) {
        if (Math.abs(v.currentTime - t) > 0.3) v.currentTime = t;
        if (v.paused) v.play().catch(() => { v.muted = true; v.play().catch(() => {}); });
      } else {
        v.pause();
        if (on && Math.abs(v.currentTime - t) > 0.05) v.currentTime = t;
      }
    }
    for (const a of assets.values()) if (a.img.pause && !led.has(a.img)) a.img.pause();
  }

  // The cut-out picture of a layer. Worked out once per setting from the untouched original.
  function cut(l) {
    const a = assets.get(l.asset), key = `${l.key ? l.tolerance : "off"} ${l.adjust ? JSON.stringify(l.adjust) : ""}`;
    if (l.video || a.img.tagName === "AUDIO") return a.img;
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
  const height = (l) => { const c = cut(l), crop = l.video ? (1 - ((l.cropT ?? 0) + (l.cropB ?? 0)) / 100) / (1 - ((l.cropL ?? 0) + (l.cropR ?? 0)) / 100) : 1; return ((l.w * c.height) / c.width) * crop; };
  // Which second of its own footage a clip shows at time now.
  const footage = (l, now) => (l.freeze ? l.skip ?? 0 : (l.skip ?? 0) + (l.reverse ? Math.min(l.end, video.duration || l.end) - now : now - l.start) * (l.speed || 1));
  // A video layer as it arrives: its transition plays over the first half second.
  function entering(l, p, t) {
    const k = l.trans ? Math.max(0, Math.min(1, (t - l.start) / 0.5)) : 1;
    if (k === 1) return p;
    const { W, H } = size();
    return { ...p, o: p.o * (l.trans === "fade" || l.trans === "zoom" ? k : 1), x: p.x + (l.trans === "left" ? (1 - k) * W : 0),
      y: p.y + (l.trans === "up" ? (1 - k) * H : 0), w: p.w * (l.trans === "zoom" ? 0.6 + 0.4 * k : 1) };
  }

  // Draws one layer with its centre at x, y. Preview and export share this, so they always match.
  function paint(c, l, x, y) {
    if (assets.get(l.asset)?.img.tagName === "AUDIO") return; // sound has nothing to draw
    const img = cut(l), h = height(l);
    // A video can be placed, sized, turned, flipped and faded. "fill" covers the whole frame, cropping the edges.
    if (l.video) {
      const { W, H } = size(), p = entering(l, { x, y, w: l.w, o: (l.opacity / 100) * gain(l, video.currentTime) }, video.currentTime);
      const sx = (img.width * (l.cropL ?? 0)) / 100, sy = (img.height * (l.cropT ?? 0)) / 100;
      const sw = img.width - sx - (img.width * (l.cropR ?? 0)) / 100, sh = img.height - sy - (img.height * (l.cropB ?? 0)) / 100;
      const k = l.fill ? Math.max(W / sw, H / sh) : p.w / sw;
      c.save();
      c.globalAlpha = p.o;
      c.filter = `brightness(${l.bright ?? 100}%) contrast(${l.contrast ?? 100}%) saturate(${l.sat ?? 100}%)`;
      c.translate(l.fill ? W / 2 : p.x, l.fill ? H / 2 : p.y);
      if (!l.fill) c.rotate((l.rotation * Math.PI) / 180);
      if (l.flip) c.scale(-1, 1);
      c.drawImage(img, sx, sy, sw, sh, (-sw * k) / 2, (-sh * k) / 2, sw * k, sh * k);
      return c.restore();
    }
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
    c.drawImage(l.feather ? soften(img, l.feather) : img, -l.w / 2, -h / 2, l.w, h);
    c.restore();
  }
  // Fades each side of a copy of the picture; `amount` is a percentage of its shorter side.
  function soften(img, amount) {
    const out = canvas(img.width, img.height), g = out.getContext("2d"), { width: W, height: H } = out;
    const d = (Math.min(W, H) * Math.min(50, Math.max(0, amount))) / 100;
    g.drawImage(img, 0, 0);
    g.globalCompositeOperation = "destination-out";
    for (const [x0, y0, x1, y1] of [[0, 0, d, 0], [W, 0, W - d, 0], [0, 0, 0, d], [0, H, 0, H - d]]) {
      const fade = g.createLinearGradient(x0, y0, x1, y1);
      fade.addColorStop(0, "#000"); fade.addColorStop(1, "#0000");
      g.fillStyle = fade; g.fillRect(0, 0, W, H);
    }
    return out;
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

  const shown = (l) => !l.audio && l.visible && (!isVideo() || (video.currentTime >= l.start && video.currentTime <= l.end));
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
    follow();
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
  const VIDEO_FIELDS = [["trans", ""], ["bright", 100, 0, 200], ["contrast", 100, 0, 200], ["sat", 100, 0, 200], ["cropL", 0, 0, 45], ["cropR", 0, 0, 45], ["cropT", 0, 0, 45], ["cropB", 0, 0, 45]];
  const FIELDS = ["x", "y", "w", "rotation", "opacity", "toX", "toY", "start", "end", "tolerance", "feather"];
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
    // The style controls show what the tapped words look like now, so changing one keeps the rest.
    document.querySelector(".textGroup").hidden = !l?.words;
    if (l?.words) {
      const look = l.look ?? {};
      $("textInk").value = l.color ?? "#ffffff";
      $("textWords").value = l.words;
      $("textBold").checked = look.bold !== false;
      $("textItalic").checked = Boolean(look.italic);
      $("textAlign").value = look.align ?? "center";
      // Size is the letter height in the finished picture's pixels.
      $("textSize").value = Math.round((160 * l.w) / textStyle.image(l.words, l.color, look).width);
      $("textFont").value = look.font ?? "System";
      $("textGrad").checked = Boolean(look.color2);
      if (look.color2) $("textColor2").value = look.color2;
      $("textOutline").value = look.outline ?? 0;
      $("textOutlineColor").value = look.outlineColor ?? "#111111";
      $("textSpacing").value = look.spacing ?? 0;
    }
    $("colourBox").hidden = !l;
    for (const k of color.KEYS) $(`adj_${k}`).value = l?.adjust?.[k] ?? 0;
    $("undoLayer").disabled = !past.canUndo;
    $("redoLayer").disabled = !past.canRedo;
    $("exportPhoto").hidden = $("photoType").hidden = isVideo() || !file;
    $("exportVideo").hidden = !isVideo() || !list.length;
    for (const el of document.querySelectorAll(".videoOnly")) el.hidden = !isVideo();
    for (const el of document.querySelectorAll(".photoOnly")) el.hidden = isVideo();
    if (!l) return;
    $("keyInfo").textContent = l.keys?.length ? `Keyframes at ${l.keys.map((k) => `${k.t}s`).join(", ")}` : "No keyframes";
    for (const c of $("props").querySelectorAll("input, select, button")) if (c.dataset.was !== undefined || l.locked) { c.disabled = l.locked ? true : c.dataset.was === "1"; if (l.locked) c.dataset.was ??= "0"; else delete c.dataset.was; }
    $("lockLayer").disabled = false;
    $("lockLayer").textContent = l.locked ? "Unlock" : "Lock";
    $("groupLayer").textContent = l.group ? "Ungroup" : "Group with layer below";
    $("name").value = l.name;
    for (const f of FIELDS) $(`p_${f}`).value = l[f] ?? (f === "feather" ? 0 : "");
    $("blend").value = l.blend;
    $("shadow").checked = l.shadow;
    $("keyOn").checked = l.key;
    $("p_tolerance").disabled = !l.key;
    $("fillBox").hidden = !l.video;
    $("p_fill").checked = Boolean(l.fill);
    $("fillBox").hidden = !l.video;
    $("videoBox").hidden = !l.video;
    if (l.video) $("colourBox").hidden = true; // video has its own colour controls
    for (const [f, usual] of VIDEO_FIELDS) $(`p_${f}`).value = l[f] ?? usual;
    $("p_reverse").checked = Boolean(l.reverse);
    $("p_reverse").disabled = $("freeze").disabled = Boolean(l.freeze);
    $("opacitySlide").value = l.opacity;
    $("clipBox").hidden = !(l.video || l.audio);
    for (const [f, usual] of [["speed", 1], ["volume", 100], ["fadeIn", 0], ["fadeOut", 0]]) $(`p_${f}`).value = l[f] ?? usual;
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

  // "pay", "pay 2", "pay 3": a copy of "pay 2" is the next in that row, never "pay 2 2".
  const freeName = (base) => {
    const numbered = base.match(/^(.*\S) (\d{1,2})$/);
    // Only our own numbers are taken off, so a layer that really says "Day 2" keeps it.
    if (numbered && list.some((l) => l.name === numbered[1] || (l.name === base && l.words && l.words !== base))) base = numbered[1];
    const taken = list.flatMap((l) => (l.name === base ? [1] : l.name.startsWith(`${base} `) && /^\d+$/.test(l.name.slice(base.length + 1)) ? [Number(l.name.slice(base.length + 1))] : []));
    return taken.length ? `${base} ${Math.max(...taken) + 1}` : base;
  };
  // A copy of "Logo 2" is "Logo 3", not "Logo 2 2". A number that is part of the words ("Sale 50") stays.
  const copyName = (l) => {
    const [, stem] = /^(.*) \d+$/.exec(l.name) ?? [];
    const numbered = stem && (l.copyOf === stem || list.some((other) => other.name === stem));
    const base = numbered ? stem : l.name;
    return { name: freeName(base), copyOf: base };
  };
  async function addAsset(src) {
    const id = uid();
    assets.set(id, { src, img: await media(src), cuts: new Map() });
    return id;
  }
  // New words go to the nearest place that does not cover other words.
  function freeSpot(w, h) {
    const { W, H } = size(), others = list.filter((i) => i.words && i.visible).map((i) => { const m = cut(i); return { x: i.x, y: i.y, w: i.w, h: (i.w * m.height) / m.width }; });
    // Text pictures have empty space above and below the letters, so only the middle part counts.
    const covered = (x, y) => others.reduce((sum, o) => sum +
      Math.max(0, Math.min(x + w / 2, o.x + o.w / 2) - Math.max(x - w / 2, o.x - o.w / 2)) *
      Math.max(0, Math.min(y + h * 0.35, o.y + o.h * 0.35) - Math.max(y - h * 0.35, o.y - o.h * 0.35)), 0);
    let best;
    for (const x of [W / 2, W * 0.22, W * 0.78]) for (let n = 0; n < 24; n++) {
      // Middle first, then alternately below and above it.
      const y = H / 2 + (n % 2 ? 1 : -1) * Math.ceil(n / 2) * h * 0.72;
      if (y < h * 0.35 || y > H - h * 0.35 || x - w / 2 < 0 || x + w / 2 > W) continue;
      const score = covered(x, y);
      if (!score) return { x, y };
      if (!best || score < best.score) best = { x, y, score };
    }
    return best ? { x: best.x, y: best.y } : { x: W / 2, y: H / 2 };
  }

  async function add(src, name, { x, y, width, key = false, full = false, area = false, words, color: ink, under = false, piece, start = 0, end, path } = {}) {
    if (list.length >= 20) throw new Error("Use up to 20 layers.");
    const { W, H } = size();
    const l = { id: uid(), name: freeName(name), asset: await addAsset(src), x: x ?? W / 2, y: y ?? Math.min(H * 0.92, H / 2 + (words ? list.filter((i) => i.words).length * H * 0.15 : 0)), w: 0, // new words sit below earlier ones
      rotation: 0, opacity: 100, flip: false, blend: "source-over", visible: true, shadow: false, key, tolerance: 90,
      area, words, color: ink, piece, start, end: end ?? (isVideo() ? Math.min(14400, video.duration || 14400) : 14400), toX: null, toY: null };
    const img = cut(l);
    l.w = width ?? W * 0.25;
    l.w = full ? W : Math.min(l.w, (H * 0.9 * img.width) / img.height, W);
    if (words && y === undefined) Object.assign(l, freeSpot(l.w, (l.w * img.height) / img.width));
    // Offsets from where the layer was placed, one for each moment the thing under it moved.
    if (path) l.keys = path.map((p) => ({ t: p.t, x: l.x + p.dx, y: l.y + p.dy, w: l.w, rotation: 0, opacity: 100, ease: "linear" }));
    // An adjustment layer sits above earlier selections and below logos and text.
    list.splice(under ? list.reduce((n, item, i) => (item.area ? i + 1 : n), 0) : list.length, 0, l);
    selected = l.id;
    commit();
    return { layer: l, failed: Boolean(img.failed) };
  }

  function apply(c) {
    if (c.action !== "duplicate" && list.find((i) => i.id === c.id)?.locked) return note("That layer is locked. Unlock it first.");
    const l = list.find((item) => item.id === c.id), i = list.indexOf(l);
    selected = l.id;
    if (c.action === "change") Object.assign(l, c.changes);
    else if (c.action === "delete") { list.splice(i, 1); selected = list.at(-1)?.id ?? null; }
    else if (c.action === "duplicate") {
      if (list.length >= 20) return note("Use up to 20 layers.");
      const copy = { ...l, id: uid(), ...copyName(l), x: l.x + l.w * 0.15, y: l.y + l.w * 0.15 };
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
    else if (!busy) return addBrand(wanted.items).then(() => $("note").textContent.startsWith("Added"));
    return Promise.resolve(false);
  }

  function command(text) {
    if (brand(text)) return true;
    const pick = !isVideo() && size().W && selection.parse(text);
    if (pick) { selectAndEdit(pick); return true; }
    if (!list.length) return false;
    const tinting = textColour(text);
    if (tinting) return tinting(), true;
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

  // Puts a layer's centre exactly on a tapped spot (x and y are shares of the picture). Free, no AI.
  function moveTo(name, spot) {
    const l = named(name), { W, H } = size();
    if (!l || l.area || l.locked) { note(l?.locked ? "That layer is locked." : `There is no layer called “${name}”.`); return false; }
    const to = { x: spot.x * W, y: spot.y * H };
    selected = l.id;
    // A layer with keyframes is moved as a whole, measured at the moment the spot was tapped.
    if (l.keys?.length) {
      const was = animation.sample(l, spot.t ?? video.currentTime);
      l.keys = l.keys.map((k) => ({ ...k, x: k.x + to.x - was.x, y: k.y + to.y - was.y }));
    }
    Object.assign(l, to, { toX: null, toY: null });
    sync();
    commit();
    note(`Done. “${l.name}” is now exactly on your spot. Type “undo” to step back.`);
    return true;
  }

  // A typed layer's colour is redrawn here, exactly: no AI and no credits.
  // Returns null when the sentence is about something else, otherwise the job to run.
  function textColour(sentence) {
    const t = textStyle.tint(sentence);
    if (!t) return null;
    const l = core.find(t.who, list, selected), named = /\blayer\b/i.test(sentence);
    const refuse = (why) => async () => { note(why); return false; };
    if (l === "many") return refuse("More than one layer has that name. Tap the one you mean, then try again.");
    if (!l) return named ? refuse("No text layer has that name. Nothing was charged.") : null;
    if (!l.words) return named || /\b(text|words?)\b/i.test(sentence) ? refuse(`“${l.name}” is not typed text, so its words can’t be recoloured this way. For a button or badge, select it and change its “Words” colour.`) : null;
    return () => { selected = l.id; return restyle({ color: t.color }); };
  }

  // ---- words already in the photo ----
  async function editPrinted({ find, color, words, spot }) {
    const moving = isVideo();
    if (moving) video.pause();
    const started = file, at = moving ? video.currentTime : 0, still = snapshot(moving ? video : $("photo")), W = still.width, H = still.height;
    const small = canvas(Math.round(W * Math.min(1, 1600 / Math.max(W, H))), Math.round(H * Math.min(1, 1600 / Math.max(W, H))));
    small.getContext("2d").drawImage(still, 0, 0, small.width, small.height);
    let hit;
    try {
      note(`Looking for “${find}” in the picture…`);
      const out = await api("/api/studio/locate", { words: true, target: find, data: small.toDataURL("image/jpeg", 0.9).split(",")[1] });
      hit = printed.pick(out.matches, spot);
    } catch (e) { note(e.message); return false; }
    if (file !== started) return false;
    if (!hit) { note(`I could not find “${find}” in the picture.`); return false; }
    if (hit === "many") { note(`“${find}” appears more than once. Tap the one you mean, then ask again.`); return false; }
    const { box } = hit, pad = Math.max(4, Math.round(box.h * H * 0.2));
    const x = Math.max(0, Math.floor(box.x * W) - pad), y = Math.max(0, Math.floor(box.y * H) - pad);
    const w = Math.min(W - x, Math.ceil(box.w * W) + 2 * pad), h = Math.min(H - y, Math.ceil(box.h * H) + 2 * pad);
    const data = still.getContext("2d").getImageData(x, y, w, h).data, found = printed.read(data, w, h);
    if (!found) {
      // The measured pixels, not the planner, decide that this needs a redraw. It is never run unasked.
      const change = [words && `say “${words}”`, color && `be the colour ${color}`].filter(Boolean).join(" and ");
      const redraw = moving ? Math.ceil(info.video * (video.duration > 10.5 ? 1.5 : 1)) : info.photo;
      if (!(await askUser("Redraw this with AI?", { text: `The background behind “${find}” is too detailed, or the lettering too mixed, to change exactly. An AI redraw costs ${redraw} credits and may alter nearby detail.`, ok: `Spend ${redraw} credits` }))) { note("Nothing was changed."); return false; }
      if (file !== started) return false;
      if (moving && video.duration > 15.5) {
        const places = await wherever({ x, y, w, h }, still);
        const total = places?.reduce((sum, [a, b]) => sum + b - a, 0);
        if (places?.length && total < video.duration - 5) {
          const list = places.map(([a, b]) => `${a} s to ${b} s`).join(", ");
          if (await askUser("Redraw only where the words appear?", { text: `They were seen from ${list}. Words shown at another size or angle can be missed. Cancel to choose the whole video instead.`, ok: "Only those stretches" })) globalThis.editRanges = places;
          video.currentTime = at;
        }
      }
      return runStep({ type: "edit", command: `Change only the words “${find}” so they ${change}. Keep the same font, size and place, and change nothing else.` });
    }
    // In a video the change follows those letters, and lasts only while they can still be seen.
    let shown = {}, moved = false;
    if (moving) {
      note("Following those words through the video…");
      const probe = canvas(W, H), p = probe.getContext("2d", { willReadFrequently: true });
      const margin = Math.max(32, Math.round(h * 0.6)), frame = Math.floor(at * 30 + 0.001) / 30;
      const points = await printed.follow(frame, video.duration, { x, y }, async (t, near) => {
        if (file !== started) return null;
        await new Promise((done) => { video.addEventListener("seeked", done, { once: true }); video.currentTime = t + 1 / 60; });
        p.drawImage(video, 0, 0, W, H);
        const ax = Math.max(0, Math.round(near.x) - margin), ay = Math.max(0, Math.round(near.y) - margin);
        const aw = Math.min(W - ax, w + 2 * margin), ah = Math.min(H - ay, h + 2 * margin);
        if (aw < w || ah < h) return null;
        const best = printed.match(data, w, h, p.getImageData(ax, ay, aw, ah).data, aw, ah, { x: Math.round(near.x) - ax, y: Math.round(near.y) - ay });
        const to = { x: ax + best.x, y: ay + best.y };
        return printed.same(data, p.getImageData(to.x, to.y, w, h).data, found) ? to : null;
      });
      video.currentTime = at;
      if (file !== started) return false;
      shown = { start: Math.max(0, points[0].t - 0.005), end: Math.min(video.duration, points.at(-1).t + 0.02) };
      if (shown.end - shown.start < 0.3) { note(`“${find}” changes too quickly to replace exactly. Nothing was changed.`); return false; }
      moved = points.some((q) => Math.hypot(q.x - x, q.y - y) > 1.5);
      if (moved) shown.path = tracker.thin(points, 1).map((q) => ({ t: q.t, dx: ((q.x - x) * size().W) / W, dy: ((q.y - y) * size().W) / W }));
      caution = `It ${moved ? "follows the words" : "shows"} from ${shown.start.toFixed(1)}s to ${points.at(-1).t.toFixed(1)}s. Play it to check. If they appear elsewhere, pause there and ask again.`;
    }
    const rgb = color ? [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)) : found.ink;
    const patch = canvas(w, h), g = patch.getContext("2d");
    if (words) { g.fillStyle = `rgb(${found.back})`; g.fillRect(0, 0, w, h); }
    else {
      const fresh = printed.recolour(data, found, rgb);
      // A moving patch can be a pixel out, so it carries the background too and hides the old edges.
      if (moved) for (let i = 0; i < fresh.length; i += 4) if (!fresh[i + 3]) fresh.set([...found.back, 255], i);
      g.putImageData(new ImageData(fresh, w, h), 0, 0);
    }
    const size_ = size(), k = size_.W / W;
    await add(patch.toDataURL("image/png"), `${words ? "cover" : "recoloured"} ${find}`, { x: (x + w / 2) * k, y: (y + h / 2) * k, width: w * k, ...shown });
    if (words) {
      const ink = "#" + rgb.map((v) => v.toString(16).padStart(2, "0")).join("");
      const art = textImage(words, ink), tall = box.h * size_.H * 1.6;
      await add(art.toDataURL("image/png"), words.slice(0, 40), { words, color: ink, x: (box.x + box.w / 2) * size_.W, y: (box.y + box.h / 2) * size_.H, width: Math.min((tall * art.width) / art.height, box.w * size_.W * 1.4), ...shown });
    }
    note(`Done. ${moving ? caution : ""}`);
    return true;
  }

  // Style and font requests go to the text layer they name. False means stop: the name was not clear.
  function aimAt(sentence) {
    const typed = list.filter((l) => l.words), t = String(sentence).toLowerCase();
    const quoted = t.match(/(?:^|\s)["“‘']([^"“”‘’']+)["”’'](?=\s|[.!,]|$)/)?.[1];
    const rest = t.replace(new RegExp(`(${textStyle.FONTS.join("|")}) font|gradient( from)? \\w+ (to|and) \\w+|\\w+ (outline|style|look)`, "gi"), " ");
    const esc = (s) => s.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const hits = typed.filter((l) => (quoted ? l.name.toLowerCase() === quoted : new RegExp(`(^|\\W)${esc(l.name)}(\\W|$)`).test(rest)));
    if (hits.length > 1) return note("More than one layer has that name. Tap the one you mean, then try again."), false;
    if (!hits.length && quoted) return note(`No text layer says “${quoted}”. Nothing was changed.`), false;
    if (hits.length) selected = hits[0].id;
    return true;
  }

  // ---- planner steps: each resolves to true when it worked ----
  // Samples the video to find where the boxed words can be seen, so only those stretches are redrawn and paid for.
  async function wherever(box, still) {
    const W = video.videoWidth, H = video.videoHeight, k = 120 / W, fw = 120, fh = Math.round(H * k);
    const tw = Math.round(box.w * k), th = Math.round(box.h * k);
    if (tw < 8 || th < 4) return null; // too small to recognise reliably
    const small = canvas(fw, fh), c = small.getContext("2d", { willReadFrequently: true }), tpl = canvas(tw, th), t = tpl.getContext("2d");
    const grey = (data) => Uint8Array.from({ length: data.length / 4 }, (_, i) => (data[i * 4] * 3 + data[i * 4 + 1] * 6 + data[i * 4 + 2]) / 10);
    t.drawImage(still, box.x, box.y, box.w, box.h, 0, 0, tw, th);
    const want = grey(t.getImageData(0, 0, tw, th).data), step = Math.max(0.5, video.duration / 600), times = [];
    note("Looking for where those words appear…");
    video.pause();
    for (let at = 0; at < video.duration; at += step) {
      await new Promise((done) => { video.addEventListener("seeked", done, { once: true }); video.currentTime = at + 0.001; });
      c.drawImage(video, 0, 0, fw, fh);
      if (seen.score(want, tw, th, grey(c.getImageData(0, 0, fw, fh).data), fw, fh) >= 0.6) times.push(at);
    }
    return seen.ranges(times, step, video.duration);
  }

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
    if (s.type === "printed") return editPrinted(s);
    const rewrite = s.type === "layer" && s.command.match(/^change the words of (.+?) to ["“]?(.+?)["”]?$/i);
    if (rewrite) {
      const l = core.find(rewrite[1], list, selected);
      if (!l?.words) { note("No text layer has that name."); return false; }
      selected = l.id;
      return restyle({ words: rewrite[2] });
    }
    const tinting = s.type === "layer" && textColour(s.command);
    if (tinting) return tinting();
    if (s.type === "select") await selectAndEdit({ effect: s.effect, target: s.target, invert: s.target === "background" });
    else if (s.type === "add") { $("prompt").value = s.command; await generate(); }
    else if (s.type === "text") { $("textValue").value = s.command; await $("addText").onclick(); }
    else if (s.type === "animate") return /\b(word by word|letter by letter)\b/i.test(s.command) ? reveal(s.command) : move(s.command);
    else if (s.type === "layer" && shapeMask.parse(s.command)) return reshape(shapeMask.parse(s.command));
    else if (s.type === "layer" && color.parse(s.command)) return recolour(color.parse(s.command));
    else if (s.type === "layer") {
      const { W, H } = size(), c = core.command(s.command, list, selected, W, H);
      if (!c || c.error) { note(c?.error ?? "I can only move text that was added as a layer. If the words are part of the picture itself, they cannot be moved this way."); return false; }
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
      await add(textImage(text, color).toDataURL("image/png"), text.replace(/\s+/g, " ").slice(0, 40), { words: text, color, width: size().W * Math.min(0.8, 0.04 * Math.max(...text.split("\n").map((line) => line.length), 5)) });
      $("textValue").value = "";
    } catch (e) { note(e.message); }
  };

  // ---- animated text: each word or letter becomes its own layer, so timeline and export just work ----
  async function reveal(sentence) {
    const by = sentence.match(/\b(word|letter) by \1\b/i)?.[1].toLowerCase();
    const texts = list.filter((l) => l.words);
    const l = texts.find((t) => sentence.toLowerCase().includes(t.name.toLowerCase())) ?? (current()?.words ? current() : texts.at(-1));
    if (!l) { note("Add the words with “Add text” first."); return false; }
    if (l.words.includes("\n")) { note("Word by word works on a single line of text."); return false; }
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
    const { color: fill, words = l.words, ...rest } = change, color = fill ?? l.color, look = { ...l.look, ...rest };
    if (fill && !rest.color2) delete look.color2;
    const started = file;
    await Promise.all([textStyle.ready(l.look), textStyle.ready(look)]);
    const before = textImage(l.words, l.color, l.look).width, after = textImage(words, color, look);
    const asset = await addAsset(after.toDataURL("image/png"));
    if (file !== started || !list.includes(l)) return false;
    const grow = after.width / before;
    Object.assign(l, { asset, look, color, words, name: words === l.words ? l.name : words.slice(0, 40), w: l.w * grow, keys: l.keys?.map((k) => ({ ...k, w: k.w * grow })) });
    selected = l.id;
    sync();
    commit();
    note("Text style changed. Undo brings the old one back.");
    return true;
  }
  const chosen = () => ({ font: $("textFont").value, color: $("textInk").value, color2: $("textGrad").checked ? $("textColor2").value : undefined,
    outline: Number($("textOutline").value), outlineColor: $("textOutlineColor").value, spacing: Number($("textSpacing").value),
    bold: $("textBold").checked, italic: $("textItalic").checked, align: $("textAlign").value, words: $("textWords").value.trim() || undefined });
  $("restyle").onclick = () => restyle(chosen());
  for (const id of ["textWords", "textBold", "textItalic", "textAlign"]) $(id).onchange = () => restyle(chosen());
  $("textSize").onchange = () => {
    const l = current(), size = Math.min(600, Math.max(8, Number($("textSize").value)));
    if (!l?.words || !size) return;
    const grow = (textImage(l.words, l.color, l.look).width * size) / 160 / l.w;
    Object.assign(l, { w: l.w * grow, keys: l.keys?.map((k) => ({ ...k, w: k.w * grow })) });
    commit();
    refresh();
  };
  $("textInk").onchange = () => restyle({ color: $("textInk").value });
  $("textPreset").onchange = () => { const p = textStyle.PRESETS[$("textPreset").value]; if (p) restyle({ color2: undefined, outline: 0, spacing: 0, ...p }); };

  // A styled, animated headline for the ad templates.
  // An ad made on the generator page arrives as separate layers, with its words still editable.
  async function adopt({ W, shade, items }) {
    await add(shade, "shading", { full: true });
    for (const item of items) {
      if (item.image) { await add(item.image, "button", { x: item.x, y: item.y, width: item.width }); continue; }
      await textStyle.ready({});
      const picture = textImage(item.text, item.colour, {});
      const probe = canvas(1, 1).getContext("2d");
      probe.font = `800 ${item.px}px Bricolage, sans-serif`;
      // textImage pads its picture, so the layer is a little wider than the letters.
      await add(picture.toDataURL("image/png"), item.text.slice(0, 40), { words: item.text, color: item.colour, x: item.x, y: item.y, width: Math.min(W * 0.95, probe.measureText(item.text).width * 1.08) });
    }
  }
  async function title({ text, look, y, width, at, until }) {
    const { color, ...rest } = look, { W, H } = size();
    await textStyle.ready(rest);
    const image = textImage(text, color, rest);
    // Short words would otherwise be very tall and run into each other.
    await add(image.toDataURL("image/png"), text.slice(0, 40), { words: text, color, look: rest, width: Math.min(W * width, H * 0.13 * (image.width / image.height)) });
    const l = current();
    Object.assign(l, { x: W / 2, y: H * y });
    l.keys = at === null ? undefined : animation.animate("pop it in over 0.5s", l, at, W, H) ?? undefined; // null: a still picture
    if (until) Object.assign(l, { start: at, end: until });
    sync();
    commit();
    const picture = cut(l);
    return (0.85 * l.w * picture.height) / picture.width / H; // room for the next line
  }

  // Used by the prompt box: a picture or exact words at a chosen spot (x and y are 0 to 1).
  // A second video, on top of the main one, with its own place, size and time on screen.
  async function addVideo({ src, name, x, y, width, start = 0, length, mute = false, fill = false }) {
    if (!isVideo()) throw new Error("Open a video first.");
    const { W, H } = size(), end = video.duration || 14400;
    const { layer: l } = await add(src, name, { x: x * W, y: y * H, width: width * W, start: Math.max(0, Math.min(start, end - 0.1)), end });
    const clip = assets.get(l.asset).img;
    Object.assign(l, { video: true, mute, fill, skip: 0, clip: clip.duration || undefined, end: Math.min(end, l.start + Math.min(length ?? Infinity, clip.duration || Infinity)) });
    // A corner position keeps the whole picture in view.
    const h = height(l);
    Object.assign(l, { x: Math.max(l.w / 2, Math.min(W - l.w / 2, l.x)), y: Math.max(h / 2, Math.min(H - h / 2, l.y)) });
    commit();
  }

  // Music or a voiceover on its own bar.
  async function addAudio({ src, name, start = 0, volume = 100, fadeOut = 0 }) {
    if (!isVideo()) throw new Error("Sound needs a video.");
    const end = video.duration || 14400;
    const { layer: l } = await add(src, name, { start: Math.max(0, Math.min(start, end - 0.1)), end });
    const clip = assets.get(l.asset).img.duration;
    Object.assign(l, { audio: true, volume, fadeOut, skip: 0, clip: clip || undefined, end: Math.min(end, l.start + (clip || Infinity)) });
    commit();
  }

  // Cuts the selected layer in two at the playhead.
  function split() {
    const l = current(), t = round(video.currentTime);
    if (!l || l.locked || !isVideo()) return note("Pick an unlocked layer on a video first.");
    if (!(t > l.start + 0.05 && t < Math.min(l.end, video.duration || l.end) - 0.05)) return note("Move the playhead inside that layer, then split.");
    const half = { ...structuredClone(l), id: uid(), start: t, fadeIn: 0 };
    if ((l.video || l.audio) && !l.freeze) {
      if (l.reverse) l.skip = round(footage(l, t)); // the first part now shows the later footage
      else half.skip = round(footage(l, t));
    }
    if (l.keys) half.keys = l.keys.filter((k) => k.t >= t);
    Object.assign(l, { end: t, fadeOut: 0, ...(l.keys && { keys: l.keys.filter((k) => k.t <= t) }) });
    list.splice(list.indexOf(l) + 1, 0, half);
    selected = half.id;
    commit();
  }

  // Holds the frame under the playhead for two seconds, then carries on.
  function freeze() {
    const l = current(), t = round(video.currentTime), long = video.duration || 14400;
    if (!l?.video || l.locked || l.freeze) return note("Pick an unlocked video layer first.");
    if (!(t >= l.start && t < Math.min(l.end, long))) return note("Move the playhead inside that video, then freeze.");
    const held = { ...structuredClone(l), id: uid(), freeze: true, reverse: false, trans: "", start: t, end: Math.min(long, t + 2), skip: round(footage(l, t)) };
    const rest = { ...structuredClone(l), id: uid(), trans: "", fadeIn: 0, start: Math.min(long, t + 2), end: Math.min(long, l.end + 2), skip: l.reverse ? l.skip : held.skip };
    if (l.keys) rest.keys = l.keys.map((k) => ({ ...k, t: k.t + 2 }));
    const after = rest.end - rest.start > 0.05 && l.end - t > 0.05 ? [held, rest] : [held];
    if (l.reverse) l.skip = held.skip;
    list.splice(list.indexOf(l) + 1, 0, ...after);
    if (t - l.start > 0.05) l.end = t;
    else list.splice(list.indexOf(l), 1);
    selected = held.id;
    commit();
  }

  async function place({ src, text, name, x, y, start }) {
    const { W, H } = size(), color = $("textColor").value;
    const width = text ? W * Math.min(0.8, 0.04 * Math.max(text.length, 5)) : W * 0.25;
    const { layer } = await add(src ?? textImage(text, color).toDataURL("image/png"), (name ?? text).slice(0, 40),
      { x: W * x, y: H * Math.min(0.95, Math.max(0.05, y)), width, ...(text && { words: text, color }) });
    if (start != null) layer.start = start;
    refresh();
    const m = cut(layer);
    return { bottom: (layer.y + (layer.w * m.height) / m.width / 2) / H };
  }

  // ---- panel controls ----
  $("split").onclick = split;
  $("freeze").onclick = freeze;
  const update = (change) => { const l = current(); if (!l || l.locked) return; change(l); commit(); refresh(); };
  $("opacitySlide").oninput = () => { const l = current(); if (l && !l.locked) { l.opacity = Number($("opacitySlide").value); $("p_opacity").value = l.opacity; draw(); } };
  $("opacitySlide").onchange = () => update(() => {});
  $("p_trans").onchange = () => update((l) => (l.trans = $("p_trans").value));
  $("p_reverse").onchange = () => update((l) => (l.reverse = $("p_reverse").checked));
  $("p_look").onchange = () => update((l) => {
    const [bright, contrast, sat] = { normal: [100, 100, 100], vivid: [105, 115, 140], soft: [108, 90, 90], mono: [100, 110, 0] }[$("p_look").value] ?? [];
    if (bright !== undefined) Object.assign(l, { bright, contrast, sat });
    $("p_look").value = "";
  });
  for (const [f, , low, high] of VIDEO_FIELDS.slice(1)) $(`p_${f}`).onchange = () => update((l) => {
    const v = Number($(`p_${f}`).value);
    if (Number.isFinite(v)) l[f] = Math.max(low, Math.min(high, v));
  });
  for (const [f, low, high] of [["speed", 0.25, 4], ["volume", 0, 200], ["fadeIn", 0, 30], ["fadeOut", 0, 30]]) $(`p_${f}`).onchange = () => {
    const l = current(), v = Number($(`p_${f}`).value);
    if (!l || l.locked || !Number.isFinite(v)) return;
    l[f] = Math.max(low, Math.min(high, v));
    // A faster clip runs out sooner.
    if (f === "speed" && l.clip) l.end = round(Math.min(l.end, l.start + (l.clip - (l.skip ?? 0)) / l.speed));
    commit();
    refresh();
  };
  $("p_fill").onchange = () => { const l = current(); if (l) { l.fill = $("p_fill").checked; commit(); } };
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
  $("lockLayer").onclick = () => { const l = current(); if (l) { l.locked = !l.locked; commit(); } };
  $("groupLayer").onclick = () => {
    const l = current(), below = list[list.indexOf(l) - 1];
    if (!l) return;
    if (l.group) { const g = l.group; list.forEach((i) => { if (i.group === g) delete i.group; }); }
    else if (below) l.group = below.group ??= uid();
    else return note("There is no layer below this one.");
    commit();
  };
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
    if (l.video) return true; // a video has no see-through parts
    const u = (l.flip ? -q.x : q.x) / l.w + 0.5, v = q.y / h + 0.5;
    const px = img.getContext("2d").getImageData(Math.min(img.width - 1, u * img.width), Math.min(img.height - 1, v * img.height), 1, 1).data;
    return px[3] > 20;
  }
  stage.onpointerdown = (e) => {
    stage.focus({ preventScroll: true });
    const p = pointer(e), k = screen(), l = current();
    let mode = null;
    if (l && !l.area && !l.locked && shown(l)) {
      const q = local(l, p), hw = l.w / 2, hh = height(l) / 2;
      if (Math.hypot(q.x, q.y + hh + 28 * k) < 14 * k) mode = "rotate";
      else if (Math.hypot(Math.abs(q.x) - hw, Math.abs(q.y) - hh) < 14 * k) mode = "scale";
    }
    if (!mode) {
      const top = [...list].reverse().filter((item) => !item.area && !item.locked && shown(item));
      // Solid pixels win. Otherwise anywhere inside a layer's box counts, so gaps between letters still select it.
      const boxed = (item) => { const q = local(item, p); return item.w < stage.width && Math.abs(q.x) <= item.w / 2 && Math.abs(q.y) <= height(item) * (item.words ? 0.35 : 0.5); };
      const hit = top.find((item) => solid(item, p)) ?? top.find(boxed);
      selected = hit?.id ?? null;
      mode = hit && "move";
    }
    const target = current();
    if (mode && target) {
      const c = where(target);
      drag = { mates: mates(target), mode, p, from: { ...target }, c, d: Math.hypot(p.x - c.x, p.y - c.y) || 1 };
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
    if (l.video) return note("The brush works on pictures, not videos.");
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
        // Other layers' middles and edges are snap targets too: [where the middle goes, where the guide is drawn].
        const others = list.filter((i) => i !== l && !i.area && !i.locked && shown(i) && !drag.mates.some((m) => m.layer === i));
        const beside = (axis, half, size) => others.flatMap((i) => {
          const mid = where(i)[axis], r = size(i) / 2;
          return [[mid, mid], [mid - r + half, mid - r], [mid + r - half, mid + r]];
        });
        const sx = [[W / 2, W / 2], [l.w / 2, 0], [W - l.w / 2, W], ...beside("x", l.w / 2, (i) => i.w)].find(([v]) => Math.abs(x - v) < near);
        const sy = [[H / 2, H / 2], [h / 2, 0], [H - h / 2, H], ...beside("y", h / 2, height)].find(([v]) => Math.abs(y - v) < near);
        if (sx) { x = sx[0]; guides.push({ x: sx[1] }); }
        if (sy) { y = sy[0]; guides.push({ y: sy[1] }); }
      }
      shift(l, from, x - c.x, y - c.y);
      for (const m of drag.mates) shift(m.layer, m.from, x - c.x, y - c.y);
    }
    refresh();
  };
  stage.onpointerup = stage.onpointercancel = () => { if (drag) { drag = null; guides = []; commit(); } };
  // Moving a gliding layer carries its whole path along.
  const mates = (l) => list.filter((i) => l.group && i.group === l.group && i !== l && !i.locked).map((layer) => ({ layer, from: { ...layer } }));
  function shift(l, from, dx, dy) {
    l.x = round(from.x + dx);
    l.y = round(from.y + dy);
    if (from.toX !== null) l.toX = round(from.toX + dx);
    if (from.toY !== null) l.toY = round(from.toY + dy);
  }
  // Shortcuts work wherever you are, except while typing in a box.
  let clip = null;
  document.addEventListener("keydown", (e) => {
    if (!file || e.defaultPrevented || e.target.closest?.("input, textarea, select, [contenteditable], dialog")) return;
    const l = current(), mod = e.ctrlKey || e.metaKey, key = e.key.toLowerCase();
    if (mod && key === "z") { e.preventDefault(); return step(e.shiftKey ? "redo" : "undo"); }
    if (mod && key === "y") { e.preventDefault(); return step("redo"); }
    if (mod && key === "v" && clip) {
      e.preventDefault();
      // A layer copied from another file has no picture here, so it is not pasted.
      if (clip.file !== file) return note("Copy a layer from this file first.");
      if (list.length >= 20) return note("Use up to 20 layers.");
      const copy = { ...clip.layer, id: uid(), ...copyName(clip.layer), x: clip.layer.x + clip.layer.w * 0.15, y: clip.layer.y + clip.layer.w * 0.15, locked: false };
      list.push(copy);
      selected = copy.id;
      return commit();
    }
    if (!l) return;
    if (mod && key === "c" && !String(getSelection())) { e.preventDefault(); clip = { file, layer: { ...l } }; return note("Layer copied. Ctrl+V pastes it."); }
    if (mod && key === "d") { e.preventDefault(); return apply({ id: l.id, action: "duplicate" }); }
    if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); return apply({ id: l.id, action: "delete" }); }
    const dir = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[key];
    if (!dir || (e.target !== stage && e.target !== document.body)) return;
    e.preventDefault();
    const by = e.shiftKey ? 10 : e.altKey ? 0.1 : 1;
    if (l.locked) return note("That layer is locked. Unlock it first.");
    for (const m of mates(l)) shift(m.layer, m.from, dir[0] * by, dir[1] * by);
    shift(l, { ...l }, dir[0] * by, dir[1] * by);
    commit();
  });

  // ---- export ----
  $("exportPhoto").onclick = () => {
    const { W, H } = size(), c = canvas(W, H), x = c.getContext("2d");
    x.drawImage($("photo"), 0, 0, W, H);
    for (const l of list) if (l.visible) paint(x, l, l.x, l.y);
    const type = $("photoType").value;
    // JPG has no see-through parts, so they become white.
    if (type === "jpeg") { x.globalCompositeOperation = "destination-over"; x.fillStyle = "#ffffff"; x.fillRect(0, 0, W, H); }
    c.toBlob((blob) => {
      const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: type === "jpeg" ? "edited.jpg" : "edited.png", textContent: "Download" });
      const img = Object.assign(document.createElement("img"), { src: a.href, alt: "Finished picture" });
      $("result").replaceChildren(img, document.createElement("br"), a);
      note("Done, at full size. Your layers are still editable.");
    }, `image/${type}`, 0.92);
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
    // Layers are applied from the bottom up, in runs: each video on its own, pictures and words together.
    const runs = [];
    for (const l of list.filter((l) => l.visible && l.end > l.start)) {
      const still = (i) => !i.video && !i.audio;
      if (still(l) && runs.at(-1)?.[0] && still(runs.at(-1)[0])) runs.at(-1).push(l);
      else runs.push([l]);
    }
    if (overlay && (!runs.length || runs.at(-1)[0].video || runs.at(-1)[0].audio)) runs.push([]);
    let base = file, out;
    for (const [n, run] of runs.entries()) {
      if (out) base = await (await fetch(out.url ?? `data:${out.mime};base64,${out.data}`)).blob(); // a pass answers with a link or the file itself
      out = run[0]?.video || run[0]?.audio ? await clipOnto(base, run[0]) : await stillsOnto(base, run, n === runs.length - 1 ? overlay : undefined);
    }
    return out ?? stillsOnto(base, [], overlay);
  }
  async function clipOnto(base, l) {
    const { W, H } = size(), end = Math.min(l.end, video.duration || l.end);
    // Where the video is, ten times a second while it moves. Still stretches are sent once.
    const moving = l.keys?.length || l.toX != null || l.toY != null || (l.video && !l.audio && (l.fadeIn || l.fadeOut || l.trans));
    const step = moving ? Math.max(0.1, (end - l.start) / 100) : end - l.start;
    const points = [];
    for (let i = 0; i <= Math.ceil((end - l.start) / step - 1e-6); i++) {
      const t = Math.min(end, l.start + i * step), p = l.keys?.length ? { ...l, ...animation.sample(l, t) } : { ...l, ...core.at(l, t) };
      const q = entering(l, { x: p.x, y: p.y, w: p.w, o: (p.opacity / 100) * (l.audio ? 1 : gain(l, t)) }, t);
      points.push({ t, x: q.x / W, y: q.y / H, w: q.w / W, r: p.rotation, o: q.o });
    }
    return api("/api/studio/overlay", { video: await upload(base), clip: assets.get(l.asset).src.split(",")[1],
      points, start: l.start, length: end - l.start, skip: l.skip ?? 0, full: Boolean(l.fill), flip: Boolean(l.flip), mute: Boolean(l.mute), audio: Boolean(l.audio), speed: l.speed || 1, volume: (l.volume ?? 100) / 100, fadeIn: l.fadeIn || 0, fadeOut: l.fadeOut || 0,
      freeze: Boolean(l.freeze), reverse: Boolean(l.reverse), crop: [l.cropL, l.cropR, l.cropT, l.cropB].map((v) => (v ?? 0) / 100),
      color: [l.bright, l.contrast, l.sat].map((v) => (v ?? 100) / 100) });
  }
  async function stillsOnto(base, set, overlay) {
    const frames = set.some((l) => l.keys?.length) ? render(set, overlay) : undefined;
    let flat;
    if (!frames) {
      flat = set.map((l) => {
        // Each layer is flattened with its rotation, fade and shadow, then placed by ffmpeg.
        const h = height(l), pad = l.shadow ? l.w * 0.2 : 2, side = Math.ceil(Math.hypot(l.w, h) + pad * 2);
        const c = canvas(side, side);
        paint(c.getContext("2d"), l, side / 2, side / 2);
        return { image: c.toDataURL("image/png").split(",")[1], x: l.x - side / 2, y: l.y - side / 2,
          toX: (l.toX ?? l.x) - side / 2, toY: (l.toY ?? l.y) - side / 2, start: l.start, end: l.end };
      });
      if (overlay) flat.push({ image: overlay.toDataURL("image/png").split(",")[1], x: 0, y: 0, toX: 0, toY: 0, start: 0, end: Math.min(14400, video.duration || 14400) });
    }
    return api("/api/studio/layers", { video: await upload(base), width: video.videoWidth, height: video.videoHeight, frames, layers: flat });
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
  function render(set, overlay) {
    const { W, H } = size(), c = canvas(W & ~1, H & ~1), x = c.getContext("2d"), fps = 30;
    const images = [], runs = [], seen = new Map();
    let bytes = 0, before;
    for (let i = 0; i < Math.ceil(Math.min(14400, video.duration || 14400) * fps); i++) {
      const t = i / fps;
      const shownNow = set.filter((l) => t >= l.start && t <= l.end)
        .map((l) => (l.keys?.length ? { ...l, ...animation.sample(l, t) } : { ...l, ...core.at(l, t) }));
      const look = shownNow.map((p) => `${p.id} ${p.x} ${p.y} ${p.w} ${p.rotation} ${p.opacity}`).join();
      if (look === before) { runs.at(-1)[1]++; continue; } // nothing moved, so hold the last picture
      before = look;
      if (!seen.has(look)) {
        x.clearRect(0, 0, W, H);
        for (const p of shownNow) paint(x, p, p.x, p.y);
        if (overlay) x.drawImage(overlay, 0, 0);
        const png = c.toDataURL("image/png").split(",")[1];
        if (images.length >= 1830 || (bytes += png.length) > 45e6) throw new Error("There is too much movement to export. Shorten the moves or use smaller layers.");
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
          ? s.put({ base: file, name: file.name, type: file.type, list, assets: used.map((id) => [id, assets.get(id).src]), chat: window.chatLog?.get() }, owner)
          : s.delete(owner)));
      } catch { note("This browser could not save your layers. Export before you leave."); }
    }, 400);
  }
  async function openSaved(saved) {
    history.length = 0;
    for (const [id, src] of saved.assets) assets.set(id, { src, img: await media(src), cuts: new Map() });
    open(new File([saved.base], saved.name, { type: saved.type }));
    list = saved.list;
    selected = list.at(-1)?.id ?? null;
    past.reset(list);
    window.chatLog?.set(saved.chat);
  }

  // ---- My projects: saved on this device as you work ----
  var projectKey = null; // a new file starts a new project
  let lastSaved = "", saving = false;
  const shelf = $("myProjects"), rows = shelf.querySelector("ul");
  // A small picture of the project as it looks now, for the My projects page.
  function thumbnail() {
    const { W, H } = size();
    if (!W || !H || (isVideo() && video.readyState < 2)) return null;
    const c = canvas(320, Math.round((320 * H) / W)), x = c.getContext("2d");
    x.scale(320 / W, 320 / W);
    x.drawImage(isVideo() ? video : $("photo"), 0, 0, W, H);
    for (const l of list) if (l.visible && !l.area) paint(x, l, l.x, l.y);
    return c.toDataURL("image/jpeg", 0.7);
  }
  async function keepProject() {
    if (!file || saving || !thumbnail()) return;
    const signature = `${projectKey}|${file.name}|${file.size}|${file.lastModified}|${JSON.stringify(list)}|${JSON.stringify(window.chatLog?.get())}`;
    if (projectKey && signature === lastSaved) return;
    const used = [...new Set(list.flatMap((l) => (l.fx ? [l.asset, l.fx] : [l.asset])))];
    if (used.some((id) => !assets.get(id))) return;
    saving = true;
    if (projectKey === "deleted") projectKey = null;
    const key = (projectKey ??= `project:${owner ?? "guest"}:${crypto.randomUUID()}`);
    try {
      const old = await store("readonly", (s) => s.get(key));
      await store("readwrite", (s) => s.put({ base: file, name: file.name, type: file.type, list, assets: used.map((id) => [id, assets.get(id).src]),
        chat: window.chatLog?.get(), thumb: thumbnail() ?? old?.thumb, title: old?.title ?? file.name, cloud: old?.cloud, updated: Date.now() }, key));
      lastSaved = signature.replace(/^null/, key);
      navigator.storage?.persist?.(); // asks the browser not to clear it when space runs low
      if (shelf.open) await showProjects();
    } catch { note("This browser could not save your project. Export before you leave."); }
    saving = false;
  }
  // ---- copies in the person's account ----
  let account = null, sending = false;
  async function askServer(path, options) {
    const r = await fetch(path, options);
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(data.error ?? "The server did not answer."), { status: r.status });
    return data;
  }
  async function saveCopy(key) {
    if (sending) return;
    sending = true;
    try {
      const p = await store("readonly", (s) => s.get(key));
      const id = p.cloud?.id ?? crypto.randomUUID().replaceAll("-", "");
      const body = new Blob([JSON.stringify({ name: p.name, type: p.type, base: await dataUrl(p.base), list: p.list, assets: p.assets, thumb: p.thumb, chat: p.chat })]);
      const { version } = await askServer(`/api/saved/${id}?base=${p.cloud?.version ?? ""}&name=${encodeURIComponent(p.title)}`,
        { method: "PUT", headers: { "Content-Type": "application/octet-stream" }, body });
      // A missing picture must not make the save fail.
      if (p.thumb) await askServer(`/api/saved/${id}/thumb`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ thumb: p.thumb }) }).catch(() => {});
      const now = await store("readonly", (s) => s.get(key));
      await store("readwrite", (s) => s.put({ ...now, cloud: { id, version, synced: p.updated } }, key));
    } finally { sending = false; }
  }
  async function download(remote, key) {
    const saved = await askServer(`/api/saved/${remote.id}`);
    if (!/^data:(image|video)\//.test(saved.base) || !saved.assets.every(([, src]) => /^data:(image|video|audio)\//.test(src))) throw new Error("That project could not be read.");
    const base = await (await fetch(saved.base)).blob(), updated = Date.now();
    await store("readwrite", (s) => s.put({ ...saved, base, title: remote.name, updated, cloud: { id: remote.id, version: remote.version, synced: updated } }, key));
  }
  // Projects already in the account are updated half a minute at a time.
  setInterval(async () => {
    if (!owner || !projectKey || projectKey === "deleted") return;
    const p = await store("readonly", (s) => s.get(projectKey));
    if (p?.cloud && p.updated > p.cloud.synced) await saveCopy(projectKey).catch((e) => note(`Not saved to your account: ${e.message}`));
  }, 30_000);

  async function openProject(key) {
    try {
      await keepProject(); // the one on screen is saved first
      window.freshChat?.();
      const saved = await store("readonly", (s) => s.get(key));
      projectKey = key;
      await openSaved(saved);
      refresh();
      shelf.open = false;
    } catch { note("Could not open that project."); }
  }
  async function showProjects(answered) {
    const mine = [`project:${owner ?? "guest"}:`, "project:guest:"];
    const keys = (await store("readonly", (s) => s.getAllKeys())).filter((k) => mine.some((p) => String(k).startsWith(p)));
    const found = await Promise.all(keys.map(async (key) => ({ key, ...(await store("readonly", (s) => s.get(key))) })));
    const button = (text, onclick) => Object.assign(document.createElement("button"), { type: "button", textContent: text, onclick });
    if (!owner) account = null;
    else if (answered !== true) askServer("/api/saved").then((a) => { account = a; if (!rows.contains(document.activeElement)) return showProjects(true); }).catch(() => {});
    const local = new Set(found.map((p) => p.cloud?.id));
    rows.replaceChildren(...found.sort((a, b) => b.updated - a.updated).map((p) => {
      const li = document.createElement("li"), name = Object.assign(document.createElement("input"), { value: p.title, maxLength: 60 });
      name.setAttribute("aria-label", "Project name");
      name.onchange = async () => {
        const now = await store("readonly", (s) => s.get(p.key));
        await store("readwrite", (s) => s.put({ ...now, title: name.value.trim() || now.name }, p.key));
      };
      // The saved picture; older projects without one show their photo or the video's first moment.
      const video_ = !p.thumb && p.type?.startsWith("video/");
      const shot = Object.assign(document.createElement(video_ ? "video" : "img"), { className: "projectShot" });
      if (video_) Object.assign(shot, { muted: true, preload: "metadata", src: `${URL.createObjectURL(p.base)}#t=0.1` });
      else Object.assign(shot, { alt: "", src: p.thumb ?? URL.createObjectURL(p.base) });
      li.append(shot, name, ` ${new Date(p.updated).toLocaleString()} `,
        button("Continue editing", () => openProject(p.key)),
        button("Delete", async (e) => {
          if (e.target.textContent !== "Really delete?") return (e.target.textContent = "Really delete?");
          await store("readwrite", (s) => s.delete(p.key));
          if (projectKey === p.key) { projectKey = null; lastSaved = ""; }
          // The open file is not saved again unless it changes.
          if (file) { projectKey = "deleted"; lastSaved = `deleted|${file.name}|${file.size}|${file.lastModified}|${JSON.stringify(list)}`; }
          await showProjects();
        }));
      if (account) {
        const remote = account.projects.find((r) => r.id === p.cloud?.id);
        const run = (work) => async (e) => {
          e.target.disabled = true;
          try { await work(); note("Done."); } catch (err) {
            // Changed elsewhere: this device's work goes up as a separate project.
            if (err.status === 409) { const now = await store("readonly", (s) => s.get(p.key)); await store("readwrite", (s) => s.put({ ...now, cloud: undefined, title: `${now.title} (this device)` }, p.key)); }
            note(err.status === 409 ? `${err.message} Save again to keep both.` : err.message);
          }
          await showProjects();
        };
        if (remote && remote.version !== p.cloud.version) li.append(button("Get newer copy", run(async () => {
          // What is on this device is kept as its own project.
          const mine = await store("readonly", (s) => s.get(p.key));
          if (mine.updated > p.cloud.synced) await store("readwrite", (s) => s.put({ ...mine, cloud: undefined, title: `${mine.title} (this device)` }, `project:${owner}:${crypto.randomUUID()}`));
          await download(remote, p.key);
          if (projectKey === p.key) await openProject(p.key);
        })));
        else li.append(button(remote ? "Update account copy" : "Save to my account", run(() => saveCopy(p.key))));
        if (remote) li.append(" In your account", button("Remove from account", run(async () => {
          await askServer(`/api/saved/${remote.id}`, { method: "DELETE" });
          const now = await store("readonly", (s) => s.get(p.key));
          await store("readwrite", (s) => s.put({ ...now, cloud: undefined }, p.key));
        })));
      }
      return li;
    }));
    for (const remote of account?.projects ?? []) if (!local.has(remote.id)) {
      const li = document.createElement("li");
      li.append(...(remote.thumb ? [Object.assign(document.createElement("img"), { className: "projectShot", alt: "", src: remote.thumb })] : []), `${remote.name} (in your account) `, button("Open on this device", async () => {
        try {
          const key = `project:${owner}:${crypto.randomUUID()}`;
          await download(remote, key);
          await openProject(key);
        } catch (err) { note(err.message); }
      }));
      rows.append(li);
    }
    if (!rows.children.length) rows.replaceChildren(Object.assign(document.createElement("li"), { textContent: "Nothing saved yet. Choose a file and it will appear here." }));
  }
  shelf.ontoggle = () => { if (shelf.open) keepProject().then(showProjects).catch(() => note("Could not read your saved projects.")); };
  setInterval(keepProject, 2000);
  window.saveProject = keepProject;
  document.addEventListener("visibilitychange", () => document.hidden && keepProject());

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
    if (!Array.isArray(saved.list) || saved.list.length > 20 || !saved.assets.every(([, src]) => /^data:(image|video|audio)\//.test(src)) || !/^data:(image|video)\//.test(saved.base))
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
  }).catch(() => {}).then(openAsked);

  // The My projects page sends people here with the project they chose.
  async function openAsked() {
    const [, what, id] = location.hash.match(/^#(open|save|remote)=(.+)$/) ?? [];
    if (!what) return;
    window.history.replaceState(null, "", location.pathname); // "history" here is the editor's undo list
    const mine = (key) => key.startsWith("project:guest:") || (owner && key.startsWith(`project:${owner}:`));
    try {
      let key = decodeURIComponent(id);
      if (what === "remote") {
        const remote = (await askServer("/api/saved")).projects.find((r) => r.id === key);
        if (!remote || !owner) throw new Error("That project is not in your account.");
        key = `project:${owner}:${crypto.randomUUID()}`;
        await download(remote, key);
      }
      if (!mine(key) || !(await store("readonly", (s) => s.get(key)))) throw new Error("That project is not on this device.");
      await openProject(key);
      if (what === "save") { await saveCopy(key); note("Saved to your account."); }
    } catch (e) { note(e.message); }
  }

  for (const type of ["seeked", "loadeddata", "timeupdate"]) video.addEventListener(type, draw);
  video.addEventListener("pause", draw);
  video.addEventListener("play", function tick() { draw(); if (!video.paused && !video.ended) requestAnimationFrame(tick); });
  $("photo").addEventListener("load", () => {
    const { W, H } = size();
    list.forEach((l) => core.tidy(l, W, H));
    refresh();
  });
  video.addEventListener("loadedmetadata", refresh);

  // Puts the selected layer against an edge or the middle, keeping a 4% margin and allowing for rotation.
  function align(to) {
    const l = current();
    if (!l) return false;
    const { W, H } = size(), m = Math.min(W, H) * 0.04;
    // A group is aligned by its outer edges, so no member is pushed off the picture.
    const boxes = [l, ...mates(l).map((i) => i.layer)].map((i) => {
      const a = (i.rotation * Math.PI) / 180, h = height(i);
      const hw = (Math.abs(i.w * Math.cos(a)) + Math.abs(h * Math.sin(a))) / 2, hh = (Math.abs(i.w * Math.sin(a)) + Math.abs(h * Math.cos(a))) / 2;
      return [i.x - hw, i.x + hw, i.y - hh, i.y + hh];
    });
    const [x0, , y0] = [0, 1, 2].map((k) => Math.min(...boxes.map((q) => q[k]))), x1 = Math.max(...boxes.map((q) => q[1])), y1 = Math.max(...boxes.map((q) => q[3]));
    const bw = x1 - x0, bh = y1 - y0;
    const mx = bw > W - 2 * m ? 0 : m; // full-width pieces sit flush
    const cx = { left: mx + bw / 2, centre: W / 2, right: W - mx - bw / 2 }[to], cy = { top: m + bh / 2, middle: H / 2, bottom: H - m - bh / 2 }[to];
    const x = cx === undefined ? l.x : l.x + cx - (x0 + x1) / 2, y = cy === undefined ? l.y : l.y + cy - (y0 + y1) / 2;
    if (l.locked) return false;
    for (const m of mates(l)) shift(m.layer, m.from, x - l.x, y - l.y);
    shift(l, { ...l }, x - l.x, y - l.y);
    commit();
    return true;
  }

  // Swaps the picture of the selected layer, keeping its place, size, timing and animation.
  async function repaint(src, piece, name) {
    const l = current();
    if (!l) return;
    Object.assign(l, { asset: await addAsset(src), piece, name: name === l.name ? name : freeName(name) });
    commit();
  }
  // One-click animations for the selected layer, starting at the current moment of the video.
  function quick(kind) {
    const l = current();
    if (!l || !isVideo()) return false;
    const { W, H } = size(), t = video.currentTime;
    // Each button replaces the animation, starting from where the last one ended up, fully visible.
    const last = l.keys?.at(-1);
    if (last) Object.assign(l, { x: last.x, y: last.y, w: last.w, rotation: last.rotation });
    l.opacity = last?.opacity || l.opacity || 100;
    delete l.keys;
    if (kind === "pop" || kind === "fade") l.keys = animation.animate(`${kind} it in over 0.6s`, l, t, W, H);
    else {
      const set = (keys, at, change) => animation.setKey(keys, at, { ...l, ...change });
      if (kind === "rise") l.keys = set(set(l.keys, t, { y: l.y + H * 0.15, opacity: 0 }), t + 0.6, {});
      else for (let i = 0; i <= 6; i++) l.keys = set(l.keys, t + i * 0.3, i % 2 ? { w: l.w * 1.12 } : {});
    }
    sync(); // show the pose at this moment, so saving does not overwrite the first keyframe
    commit();
    return true;
  }

  // Saves each found area as a black-and-white picture for pipeline.js.
  $("saveMasks").onclick = () => {
    if (maskFile !== file || !masks.size) return note("Select an area first, for example “blur the background”.");
    const { W, H } = size();
    for (const [name, mask] of masks) {
      const c = canvas(W, H);
      c.getContext("2d").drawImage(mask, 0, 0, W, H);
      Object.assign(document.createElement("a"), { href: c.toDataURL("image/png"), download: `mask-${name.replace(/[^a-z0-9]+/gi, "-")}.png` }).click();
    }
  };
  return {
    repaint,
    quick,
    selectedLayer: current,
    add,
    align,
    size,
    command,
    textColour,
    aimAt,
    brand,
    run: runStep,
    moveTo,
    find: (name) => { const l = named(name); return l && !l.area ? l : null; },
    warning: () => caution,
    composite,
    videoWith,
    addVideo,
    addAudio,
    adopt,
    restyle,
    depth: () => past.size,
    stepBack: () => step("undo"),
    title,
    place,
    timeline: {
      layers: () => list,
      source: (l) => assets.get(l.asset)?.img?.src,
      selected: () => selected,
      select(id) { selected = id; refresh(); },
      retype: (words) => restyle({ words }),
      redraw: draw,
      commit() { draw(); commit(); }, // draw first, so poses match the new keyframe times
    },
    context: () => ({ layers: list.map((l) => l.name), selected: current()?.name }),
    found: (target) => maskFile === file && masks.has(target === "background" ? "main subject" : target),
    // A newly chosen file starts a new project.
    reset() { projectKey = null; clearTimeout(saveTimer); for (const a of assets.values()) a.img.pause?.(); list = []; selected = null; touched = false; past.reset(list); $("restore").hidden = true; refresh(); },
    baseChanged() { $("layerBox").hidden = true; touched ||= list.length > 0; save(); },
  };
})();
