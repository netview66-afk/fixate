// Ready-made ads: add a photo and price, get a finished picture. Free, drawn on this device.
(() => {
  const $ = (id) => document.getElementById(id);
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const W = 1080;

  // The shop's own colours and logo, when switched on. Each template colour has a brand role.
  let brand = null, music = "", track = null;
  const ROLE = {};
  for (const [role, list] of Object.entries({ accent: "8f1d14 4a1d4f 0c1b3a 06504a c81e2c ff5d5d ffd400", bg: "e9e4dc f4b8c8 b8f23d dfe5dc 8fd3ff ffc233", ink: "111111 1f2d22" }))
    for (const hex of list.split(" ")) ROLE[`#${hex}`] = role;
  const paint = (color) => (brand && brand[ROLE[color]]) || color;
  const lum = ([r, g, b]) => [r, g, b].reduce((n, v, i) => n + [0.2126, 0.7152, 0.0722][i] * ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), 0);
  // Keep words readable on whatever colour ends up behind them.
  function legible(g, color, x, y) {
    if (!brand) return color;
    const under = g.getImageData(x, y, 1, 1).data, a = lum(under), b = lum([1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)));
    if ((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= 3) return color;
    return a > 0.179 ? "#000000" : "#ffffff";
  }
  const box = (g, color, x, y, w, h, r = 0) => { g.fillStyle = paint(color); g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); };
  let motion; // set while a video frame is drawn
  // One line of text, shrunk until it fits the width.
  function words(g, text, x, y, max, size, color, { family = "Bricolage", weight = 800, align = "center" } = {}) {
    if (!text) return;
    const set = () => (g.font = `${weight} ${size}px ${family}, system-ui, sans-serif`);
    for (set(); g.measureText(text).width > max && size > 18; set()) size -= 2;
    Object.assign(g, { fillStyle: legible(g, paint(color), align === "left" ? x + 3 : align === "right" ? x - 3 : x, y), textAlign: align, textBaseline: "middle" });
    const show = motion ? motion.show(text) : 1;
    g.save(); g.globalAlpha = show;
    g.fillText(text, x, y + (1 - show) * 50, max);
    g.restore();
  }
  // Fill the space with the photo, or show all of it when "whole" is ticked.
  function photo(g, img, x, y, w, h, r, whole) {
    g.save(); g.beginPath(); g.roundRect(x, y, w, h, r); g.clip();
    box(g, "#ffffff", x, y, w, h);
    const k = (whole ? Math.min : Math.max)(w / img.width, h / img.height) * (motion?.zoom ?? 1);
    g.drawImage(img, x + (w - img.width * k) / 2, y + (h - img.height * k) / 2, img.width * k, img.height * k);
    g.restore();
    if (!brand?.mark) return;
    const m = brand.mark, f = Math.min(200 / m.width, 110 / m.height);
    g.fillStyle = "#ffffff"; g.beginPath(); g.roundRect(x + 20, y + 20, m.width * f + 28, m.height * f + 28, 18); g.fill();
    g.drawImage(m, x + 34, y + 34, m.width * f, m.height * f);
  }

  const LIST = {
    "Food": { head: "Freshly made", cta: "Order today", draw(g, H, t) {
      t.photo(0, 0, W, H - 300);
      box(g, "#8f1d14", 0, H - 300, W, 300);
      g.fillStyle = paint("#ffc233"); g.beginPath(); g.arc(850, H - 300, 170, 0, 7); g.fill();
      words(g, t.price, 850, H - 300, 290, 90, "#3a0b06");
      words(g, t.head, 60, H - 190, 600, 82, "#fff6e5", { align: "left" });
      words(g, t.cta, 60, H - 90, 960, 46, "#ffc233", { align: "left", family: "Instrument", weight: 600 });
    } },
    "Fashion": { head: "New arrivals", cta: "Shop now", draw(g, H, t) {
      box(g, "#e9e4dc", 0, 0, W, H);
      words(g, t.head, W / 2, 110, 980, 150, "#161412", { weight: 300 });
      t.photo(90, 220, 900, H - 450);
      words(g, t.price, 90, H - 140, 460, 76, "#161412", { align: "left" });
      words(g, t.cta, 990, H - 140, 400, 44, "#161412", { align: "right", family: "Instrument", weight: 600 });
    } },
    "Salon": { head: "Book your look", cta: "Book today", draw(g, H, t) {
      box(g, "#4a1d4f", 0, 0, W, H);
      t.photo(150, 60, 780, H - 390, [390, 390, 24, 24]);
      words(g, t.head, W / 2, H - 250, 960, 96, "#fbe7ee", { weight: 500 });
      box(g, "#f4b8c8", 290, H - 180, 500, 110, 55);
      words(g, t.price, W / 2, H - 125, 440, 64, "#35103a");
      words(g, t.cta, W / 2, H - 36, 900, 34, "#fbe7ee", { family: "Instrument", weight: 600 });
    } },
    "Phones": { head: "Now in stock", cta: "Message us", whole: true, draw(g, H, t) {
      box(g, "#0c1b3a", 0, 0, W, H);
      words(g, t.head, 60, 105, 960, 100, "#ffffff", { align: "left" });
      t.photo(60, 200, 960, H - 450, 36);
      words(g, t.price, 60, H - 150, 560, 110, "#6ee7f0", { align: "left" });
      box(g, "#ffffff", 660, H - 205, 360, 110, 16);
      words(g, t.cta, 840, H - 150, 320, 46, "#0c1b3a");
    } },
    "Seasonal sale": { head: "Holiday sale", cta: "While stocks last", draw(g, H, t) {
      box(g, "#c81e2c", 0, 0, W, H);
      words(g, t.head, W / 2, 130, 990, 170, "#ffffff");
      t.photo(70, 250, 940, H - 560, 24);
      g.save(); g.translate(W / 2, H - 200); g.rotate(-0.035);
      box(g, "#ffc233", -600, -80, 1200, 160);
      words(g, t.price, 0, 0, 960, 110, "#4d070d");
      g.restore();
      words(g, t.cta, W / 2, H - 55, 960, 48, "#ffffff", { family: "Instrument", weight: 600 });
    } },
  };

  Object.assign(LIST, {
    "Drinks": { head: "Chilled and fresh", cta: "Order now", draw(g, H, t) {
      box(g, "#06504a", 0, 0, W, H);
      words(g, t.head, W / 2, 110, 980, 100, "#eafff6");
      t.photo(90, 210, 900, H - 470, 450);
      box(g, "#b8f23d", 270, H - 215, 540, 120, 60);
      words(g, t.price, W / 2, H - 155, 480, 72, "#06352f");
      words(g, t.cta, W / 2, H - 45, 940, 40, "#eafff6", { family: "Instrument", weight: 600 });
    } },
    "Flash sale": { head: "FLASH SALE", cta: "Today only", draw(g, H, t) {
      box(g, "#111111", 0, 0, W, H);
      box(g, "#ffd400", 0, 0, W, 250);
      words(g, t.head, W / 2, 128, 1000, 150, "#111111");
      t.photo(50, 290, 980, H - 570, 16);
      words(g, t.price, W / 2, H - 185, 980, 130, "#ffd400");
      words(g, t.cta, W / 2, H - 65, 940, 48, "#ffffff", { family: "Instrument", weight: 600 });
    } },
    "Home items": { head: "For your home", cta: "Message to order", whole: true, draw(g, H, t) {
      box(g, "#dfe5dc", 0, 0, W, H);
      t.photo(60, 60, 960, H - 360, 24);
      words(g, t.head, 60, H - 215, 960, 80, "#1f2d22", { align: "left", weight: 500 });
      words(g, t.price, 60, H - 95, 480, 80, "#1f2d22", { align: "left" });
      box(g, "#1f2d22", 570, H - 150, 450, 105, 52);
      words(g, t.cta, 795, H - 97, 400, 38, "#ffffff", { family: "Instrument", weight: 600 });
    } },
    "Kids": { head: "Little favourites", cta: "Shop today", draw(g, H, t) {
      box(g, "#8fd3ff", 0, 0, W, H);
      words(g, t.head, W / 2, 110, 980, 100, "#12224f");
      box(g, "#ffffff", 55, 195, 970, H - 455, 90);
      t.photo(80, 220, 920, H - 505, 70);
      box(g, "#ff5d5d", 250, H - 225, 580, 130, 65);
      words(g, t.price, W / 2, H - 160, 520, 76, "#ffffff");
      words(g, t.cta, W / 2, H - 45, 940, 44, "#12224f", { family: "Instrument", weight: 600 });
    } },
  });

  // Used by the Sell page too. "qr" is an image of an order code, or nothing.
  globalThis.adMaker = { names: Object.keys(LIST), LIST, draw(canvas, name, img, t, H, whole, qr) {
    Object.assign(canvas, { width: W, height: H });
    const g = canvas.getContext("2d");
    LIST[name].draw(g, H, { ...t, photo: (x, y, w, h, r = 0) => photo(g, img, x, y, w, h, r, whole) });
    if (!qr) return;
    const y = Math.round(H * 0.4);
    box(g, "#ffffff", W - 250, y, 220, 260, 16);
    g.imageSmoothingEnabled = false;
    g.drawImage(qr, W - 240, y + 10, 200, 200);
    g.imageSmoothingEnabled = true;
    words(g, "Scan to order", W - 140, y + 232, 200, 30, "#111111");
  } };
  // A six-second moving version: the photo pushes in while the words arrive one by one.
  // Brightens a dull photo on this device. All three colours move together, to keep product colours close to the original.
  globalThis.adMaker.improve = (img) => {
    const k = Math.min(1, 1600 / Math.max(img.width, img.height));
    const c = el("canvas", { width: Math.round(img.width * k), height: Math.round(img.height * k) }), g = c.getContext("2d");
    g.drawImage(img, 0, 0, c.width, c.height);
    const pixels = g.getImageData(0, 0, c.width, c.height), d = pixels.data, seen = new Array(256).fill(0);
    const light = (i) => Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
    let total = 0, sum = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3]) { const l = light(i); seen[l]++; total++; sum += l; }
    const at = (part) => { let n = 0, v = 0; while (v < 255 && (n += seen[v]) < total * part) v++; return v; };
    const low = Math.min(at(0.005), 30), high = Math.max(at(0.995), 190);
    const mean = Math.min(0.95, Math.max(0.05, (sum / (total || 1) - low) / (high - low)));
    const gamma = Math.min(1.1, Math.max(0.75, Math.log(0.52) / Math.log(mean)));
    const table = Array.from({ length: 256 }, (_, v) => 255 * Math.min(1, Math.max(0, (v - low) / (high - low))) ** gamma);
    for (let i = 0; i < d.length; i += 4) {
      const r = table[d[i]], gr = table[d[i + 1]], b = table[d[i + 2]], grey = 0.299 * r + 0.587 * gr + 0.114 * b;
      d[i] = grey + (r - grey) * 1.08; d[i + 1] = grey + (gr - grey) * 1.08; d[i + 2] = grey + (b - grey) * 1.08;
    }
    g.putImageData(pixels, 0, 0);
    return c;
  };

  // Music made on the spot (so there is nothing to license), or the seller's own file. Six seconds, faded out.
  async function soundtrack() {
    if (!music || (music === "file" && !track)) return null;
    const ctx = new AudioContext(), out = ctx.createMediaStreamDestination(), master = ctx.createGain();
    await ctx.resume();
    const buffer = music === "file" ? await ctx.decodeAudioData(await track.arrayBuffer()).catch(() => { throw new Error("That music file could not be read. Try an MP3."); }) : null;
    master.connect(out);
    return { ctx, stream: out.stream, start() {
      const now = ctx.currentTime;
      master.gain.setValueAtTime(0.8, now); master.gain.setValueAtTime(0.8, now + 5); master.gain.linearRampToValueAtTime(0, now + 6);
      if (buffer) { const src = ctx.createBufferSource(); Object.assign(src, { buffer, loop: true }); src.connect(master); return src.start(); }
      const fast = music === "upbeat", beat = fast ? 0.25 : 0.6;
      const tune = fast ? [262, 330, 392, 523, 392, 330, 440, 392] : [262, 392, 330, 440, 349, 330];
      for (let i = 0; i * beat < 6; i++) {
        const o = ctx.createOscillator(), g = ctx.createGain(), at = now + i * beat;
        o.type = fast ? "triangle" : "sine"; o.frequency.value = tune[i % tune.length];
        g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(0.35, at + 0.02); g.gain.exponentialRampToValueAtTime(0.001, at + beat * (fast ? 0.95 : 1.8));
        o.connect(g).connect(master); o.start(at); o.stop(at + beat * 2);
      }
    } };
  }

  // The two choices shared by the editor and the Sell page.
  globalThis.adMaker.controls = (changed) => {
    const use = el("input", { type: "checkbox" }), note = el("small", { className: "hint" });
    const pick = el("select", {}, ...[["", "No music"], ["upbeat", "Upbeat"], ["calm", "Calm"], ["file", "My own music"]].map(([value, textContent]) => el("option", { value, textContent })));
    const own = el("input", { type: "file", accept: "audio/*", hidden: true, ariaLabel: "Your music file" });
    async function apply() {
      let saved = false;
      try { saved = !!localStorage.getItem("brandKit"); localStorage.setItem("useBrand", use.checked ? "1" : "0"); } catch {}
      brand = null;
      note.replaceChildren();
      if (use.checked && !saved) note.append("No brand kit yet. ", el("a", { href: "brand.html", textContent: "Set one up" }), ".");
      else if (use.checked) {
        const kit = brandKit.load(), mark = new Image();
        if (kit.logo) { mark.src = kit.logo; await mark.decode().catch(() => {}); }
        if (use.checked) brand = { ...kit, mark: mark.naturalWidth ? mark : null };
      }
      changed?.();
    }
    use.onchange = apply;
    pick.onchange = () => { music = pick.value; own.hidden = music !== "file"; };
    own.onchange = () => (track = own.files[0] ?? null);
    globalThis.brandKit?.ready.then(() => { try { use.checked = localStorage.getItem("useBrand") === "1"; } catch {} if (use.checked) apply(); });
    return el("div", {}, el("label", {}, use, " Use my brand colours and logo"), note, el("label", {}, "Music for videos (only use music you have the right to)", pick), own);
  };

  globalThis.adMaker.video = async (name, img, t, H, whole, qr) => {
    if (!window.MediaRecorder) throw new Error("This browser cannot record video. Try Chrome.");
    const c = el("canvas");
    const frame = (s) => {
      const starts = new Map([[t.head, 0.3], [t.price, 1.1], [t.cta, 1.9]]);
      motion = { zoom: 1 + s * 0.015, show: (text) => Math.min(1, Math.max(0, (s - (starts.get(text) ?? 0)) / 0.5)) };
      try { adMaker.draw(c, name, img, t, H, whole, qr); } finally { motion = undefined; }
    };
    frame(0);
    const type = ["video/webm", "video/mp4"].find((m) => MediaRecorder.isTypeSupported(m));
    const sound = await soundtrack(), picture = c.captureStream(30);
    const rec = new MediaRecorder(sound ? new MediaStream([...picture.getVideoTracks(), ...sound.stream.getAudioTracks()]) : picture, { mimeType: type, videoBitsPerSecond: 6e6 }), chunks = [];
    rec.ondataavailable = (e) => chunks.push(e.data);
    const stopped = new Promise((done) => (rec.onstop = done));
    rec.start();
    sound?.start();
    const from = performance.now();
    await new Promise((done) => (function tick() {
      const s = (performance.now() - from) / 1000;
      frame(Math.min(s, 6));
      s < 6 ? requestAnimationFrame(tick) : done();
    })());
    rec.stop();
    await stopped;
    sound?.ctx.close();
    let out = new Blob(chunks, { type });
    if (type === "video/webm") { // WhatsApp wants MP4, which the server makes
      const r = await fetch("/api/video/mp4", { method: "POST", headers: { "Content-Type": "video/webm" }, body: out });
      if (!r.ok) throw new Error(r.status === 401 ? "Sign in to make videos." : (await r.json().catch(() => ({}))).error ?? "Could not make the video.");
      out = await r.blob();
    }
    return new File([out], "my-ad.mp4", { type: "video/mp4" });
  };
  if (!$("drop")) return;

  const input = (props) => el("input", props);
  const head = input({ maxLength: 40 }), price = input({ maxLength: 20, placeholder: "$10" }), cta = input({ maxLength: 40 });
  const own = input({ type: "file", accept: "image/jpeg,image/png,image/webp" });
  const size = el("select", {}, el("option", { value: "1080", textContent: "Square post" }), el("option", { value: "1920", textContent: "Status or story" }));
  const whole = input({ type: "checkbox" }), better = input({ type: "checkbox" });
  const field = (text, control) => el("label", {}, text, control);
  const canvas = el("canvas", { hidden: true });
  canvas.style.cssText = "display:block;max-width:100%;max-height:60vh;margin:12px auto";
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", "Preview of your ad");
  const status = el("p", { className: "hint" });
  status.setAttribute("role", "status");
  const say = (text) => (status.textContent = text);
  let chosen, img, turn = 0;

  async function render() {
    const mine = ++turn;
    canvas.hidden = save.disabled = edit.disabled = movie.disabled = true;
    if (!chosen) return say("");
    const file = own.files[0] || ($("file").files[0]?.type.startsWith("image/") ? $("file").files[0] : null);
    if (!file) return say("Add a photo to see your ad.");
    try {
      const next = await createImageBitmap(file);
      await Promise.all(["800 40px Bricolage", "600 40px Instrument"].map((f) => document.fonts.load(f, head.value + price.value + cta.value + "₦")));
      if (mine !== turn) return;
      img = better.checked ? adMaker.improve(next) : next;
    } catch { return say("That photo could not be opened. Try a JPG or PNG."); }
    const H = Number(size.value), g = canvas.getContext("2d");
    Object.assign(canvas, { width: W, height: H, hidden: false });
    // Stories keep clear of the top and bottom, where the app puts its own buttons.
    LIST[chosen].draw(g, H, { head: head.value.trim(), price: price.value.trim(), cta: cta.value.trim(),
      photo: (x, y, w, h, r = 0) => photo(g, img, x, y, w, h, r, whole.checked) });
    save.disabled = edit.disabled = movie.disabled = false;
    say(price.value.trim() ? "" : "Type your price.");
  }

  const blob = () => new Promise((done) => canvas.toBlob(done, "image/png"));
  const save = el("button", { type: "button", className: "primary", textContent: "Download ad", onclick: async () => {
    const url = URL.createObjectURL(await blob());
    el("a", { href: url, download: "my-ad.png" }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  } });
  const edit = el("button", { type: "button", textContent: "Edit further", onclick: async () => {
    if ($("file").disabled) return say("Wait for the current step to finish.");
    if (layers.timeline.layers().length && !(await askUser("Replace your current work?", { text: "This replaces your current picture and layers.", ok: "Replace and edit" }))) return;
    if ($("file").disabled) return say("Wait for the current step to finish.");
    const list = new DataTransfer();
    list.items.add(new File([await blob()], "my-ad.png", { type: "image/png" }));
    if (!own.files[0]) own.files = $("file").files; // keep the original photo for later changes
    $("file").files = list.files;
    $("file").dispatchEvent(new Event("change"));
    panel.open = false;
  } });

  const movie = el("button", { type: "button", textContent: "Download video", onclick: async () => {
    movie.disabled = true;
    say("Making your video. Keep this tab open.");
    try {
      const file = await adMaker.video(chosen, img, { head: head.value.trim(), price: price.value.trim(), cta: cta.value.trim() }, Number(size.value), whole.checked);
      const url = URL.createObjectURL(file);
      el("a", { href: url, download: file.name }).click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      say("Video ready.");
    } catch (e) { say(e.message); }
    movie.disabled = false;
  } });
  const form = el("div", { hidden: true }, field("Photo", own), field("Headline", head), field("Price or offer", price),
    field("Call to action or phone number", cta), field("Size", size), adMaker.controls(() => render()), el("label", {}, whole, "Show the whole photo"), el("label", {}, better, "Improve lighting and colour"),
    canvas, status, el("div", { className: "row" }, save, movie, edit));
  const picks = el("div", { className: "row" }, ...Object.keys(LIST).map((name) => el("button", { type: "button", textContent: name, onclick: (e) => {
    chosen = name;
    for (const b of picks.children) b.setAttribute("aria-pressed", String(b === e.target));
    head.value = LIST[name].head; cta.value = LIST[name].cta; whole.checked = !!LIST[name].whole; form.hidden = false;
    render();
  } })));
  form.addEventListener("input", render);

  const panel = el("details", { className: "card", id: "adTemplates" }, el("summary", { textContent: "Ad templates" }), picks, form);
  $("drop").before(panel);
})();
