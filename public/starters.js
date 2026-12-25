// Ready-made ads: add a photo and price, get a finished picture. Free, drawn on this device.
(() => {
  const $ = (id) => document.getElementById(id);
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const W = 1080;

  const box = (g, color, x, y, w, h, r = 0) => { g.fillStyle = color; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); };
  // One line of text, shrunk until it fits the width.
  function words(g, text, x, y, max, size, color, { family = "Bricolage", weight = 800, align = "center" } = {}) {
    if (!text) return;
    const set = () => (g.font = `${weight} ${size}px ${family}, system-ui, sans-serif`);
    for (set(); g.measureText(text).width > max && size > 18; set()) size -= 2;
    Object.assign(g, { fillStyle: color, textAlign: align, textBaseline: "middle" });
    g.fillText(text, x, y, max);
  }
  // Fill the space with the photo, or show all of it when "whole" is ticked.
  function photo(g, img, x, y, w, h, r, whole) {
    g.save(); g.beginPath(); g.roundRect(x, y, w, h, r); g.clip();
    box(g, "#ffffff", x, y, w, h);
    const k = (whole ? Math.min : Math.max)(w / img.width, h / img.height);
    g.drawImage(img, x + (w - img.width * k) / 2, y + (h - img.height * k) / 2, img.width * k, img.height * k);
    g.restore();
  }

  const LIST = {
    "Food": { head: "Freshly made", cta: "Order today", draw(g, H, t) {
      t.photo(0, 0, W, H - 300);
      box(g, "#8f1d14", 0, H - 300, W, 300);
      g.fillStyle = "#ffc233"; g.beginPath(); g.arc(850, H - 300, 170, 0, 7); g.fill();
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
  if (!$("drop")) return;

  const input = (props) => el("input", props);
  const head = input({ maxLength: 40 }), price = input({ maxLength: 20, placeholder: "₦5,000" }), cta = input({ maxLength: 40 });
  const own = input({ type: "file", accept: "image/jpeg,image/png,image/webp" });
  const size = el("select", {}, el("option", { value: "1080", textContent: "Square post" }), el("option", { value: "1920", textContent: "Status or story" }));
  const whole = input({ type: "checkbox" });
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
    canvas.hidden = save.disabled = edit.disabled = true;
    if (!chosen) return say("");
    const file = own.files[0] || ($("file").files[0]?.type.startsWith("image/") ? $("file").files[0] : null);
    if (!file) return say("Add a photo to see your ad.");
    try {
      const next = await createImageBitmap(file);
      await Promise.all(["800 40px Bricolage", "600 40px Instrument"].map((f) => document.fonts.load(f, head.value + price.value + cta.value + "₦")));
      if (mine !== turn) return;
      img = next;
    } catch { return say("That photo could not be opened. Try a JPG or PNG."); }
    const H = Number(size.value), g = canvas.getContext("2d");
    Object.assign(canvas, { width: W, height: H, hidden: false });
    // Stories keep clear of the top and bottom, where the app puts its own buttons.
    LIST[chosen].draw(g, H, { head: head.value.trim(), price: price.value.trim(), cta: cta.value.trim(),
      photo: (x, y, w, h, r = 0) => photo(g, img, x, y, w, h, r, whole.checked) });
    save.disabled = edit.disabled = false;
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
    if (layers.timeline.layers().length && !confirm("This replaces your current picture and layers. Continue?")) return;
    const list = new DataTransfer();
    list.items.add(new File([await blob()], "my-ad.png", { type: "image/png" }));
    if (!own.files[0]) own.files = $("file").files; // keep the original photo for later changes
    $("file").files = list.files;
    $("file").dispatchEvent(new Event("change"));
    panel.open = false;
  } });

  const form = el("div", { hidden: true }, field("Photo", own), field("Headline", head), field("Price or offer", price),
    field("Call to action or phone number", cta), field("Size", size), el("label", {}, whole, "Show the whole photo"),
    canvas, status, el("div", { className: "row" }, save, edit));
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
