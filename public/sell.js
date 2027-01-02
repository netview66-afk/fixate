(() => {
  const $ = (id) => document.getElementById(id);
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const say = (t) => ($("note").textContent = t);
  const api = async (path, body) => {
    const r = await fetch(path, body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error);
    return d;
  };
  let products = [], plan;

  // Products stay on this device, so the weekly ads can use them next time.
  const store = (mode, run) => new Promise((done, fail) => {
    const open = indexedDB.open("sell", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("kv");
    open.onerror = () => fail(open.error);
    open.onsuccess = () => {
      const req = run(open.result.transaction("kv", mode).objectStore("kv"));
      req.onsuccess = () => done(req.result);
      req.onerror = () => fail(req.error);
    };
  });
  const keep = () => store("readwrite", (s) => s.put(products, "products")).catch(() => {});

  function list() {
    $("products").replaceChildren(...products.map((p) => el("div", { className: "row" },
      el("span", { textContent: p.file.name }),
      el("input", { value: p.name, placeholder: "Product name", ariaLabel: "Product name", maxLength: 40, oninput: (e) => { p.name = e.target.value; keep(); } }),
      el("input", { value: p.price, placeholder: "25", ariaLabel: "Price", maxLength: 20, oninput: (e) => { p.price = e.target.value; keep(); } }),
      el("button", { type: "button", textContent: "Improve photo", onclick: () => improve(p) }),
      el("button", { type: "button", textContent: "Clean photo (AI)", onclick: (e) => clean(p, e.target) }),
      ...(p.original ? [el("button", { type: "button", textContent: "Undo photo changes", onclick: () => { p.file = p.original; delete p.original; keep(); list(); week(); } })] : []),
      el("button", { type: "button", textContent: "Remove", onclick: () => { products = products.filter((x) => x !== p); keep(); list(); week(); } }))));
  }

  // A smaller JPEG of a product photo, as base64.
  async function small(file, max) {
    const img = await createImageBitmap(file), k = Math.min(1, max / Math.max(img.width, img.height));
    const c = el("canvas", { width: Math.round(img.width * k), height: Math.round(img.height * k) }), g = c.getContext("2d");
    g.fillStyle = "#ffffff"; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.82).split(",")[1];
  }

  async function improve(p) {
    try {
      // Always worked from the first version, so pressing twice does not overdo it.
      const c = adMaker.improve(await createImageBitmap(p.original ?? p.file));
      const blob = await new Promise((done) => c.toBlob(done, "image/jpeg", 0.92));
      p.original ??= p.file;
      p.file = new File([blob], p.original.name, { type: "image/jpeg" });
      keep(); list(); week();
      say("Photo improved. Use “Undo photo changes” if you prefer the original.");
    } catch { say("Could not improve that photo."); }
  }

  async function clean(p, button) {
    if (!(await askUser("Clean this photo with AI?", { text: "It uses photo edit credits. Check the result, because AI can change details.", ok: "Clean photo" }))) return;
    button.disabled = true;
    say("Cleaning the photo. This can take a minute.");
    try {
      let out = await api("/api/studio/edit", { kind: "photo", mime: "image/jpeg", data: await small(p.file, 1600),
        prompt: "Replace only the background with a plain, clean, light studio backdrop with a soft shadow. Keep the product exactly as it is." });
      // Long edits answer with a job to check on.
      for (const job = out.job; job && (out.job || out.pending);) {
        await new Promise((r) => setTimeout(r, 3000));
        const r = await fetch(`/api/studio/job/${job}`);
        out = r.status === 202 ? { pending: true } : await r.json();
        if (r.status >= 400) throw new Error(out.error);
      }
      const bytes = Uint8Array.from(atob(out.data), (c) => c.charCodeAt(0));
      p.original ??= p.file;
      p.file = new File([bytes], p.original.name, { type: out.mime });
      keep(); list(); week();
      say("Photo cleaned. Compare it with the real product before using it.");
    } catch (e) { say(e.message); button.disabled = false; }
  }

  const ready = () => products.length && products.every((p) => p.name.trim() && p.price.trim());

  $("publish").onclick = async () => {
    if (!ready()) return ($("shopNote").textContent = "Add products with a name and price first.");
    $("publish").disabled = true;
    try {
      const items = [];
      for (const p of products) items.push({ name: p.name, price: p.price, photo: await small(p.file, 600) });
      const { url } = await api("/api/shop", { name: $("shopName").value, phone: $("phone").value, items });
      $("shopNote").replaceChildren("Your shop is live: ", el("a", { href: url, textContent: url }));
      taps();
    } catch (e) { $("shopNote").textContent = e.message; }
    $("publish").disabled = false;
  };
  $("unpublish").onclick = async () => {
    try { await api("/api/shop", { items: [] }); $("shopNote").textContent = "Your shop page is off."; }
    catch (e) { $("shopNote").textContent = e.message; }
  };

  $("priceList").onclick = async () => {
    if (!ready()) return ($("shopNote").textContent = "Add products with a name and price first.");
    await document.fonts.load("700 40px Bricolage", "₦" + products.map((p) => p.name + p.price).join(""));
    const c = el("canvas", { width: 1080, height: 220 + products.length * 150 }), g = c.getContext("2d");
    g.fillStyle = "#ffffff"; g.fillRect(0, 0, c.width, c.height);
    g.textBaseline = "middle";
    const text = (t, x, y, max, size, align = "left") => {
      Object.assign(g, { fillStyle: "#151826", textAlign: align, font: `700 ${size}px Bricolage, system-ui, sans-serif` });
      g.fillText(t, x, y, max);
    };
    text($("shopName").value.trim() || "Price list", 540, 90, 980, 80, "center");
    for (const [i, p] of products.entries()) {
      const y = 180 + i * 150, img = await createImageBitmap(p.file), k = Math.min(130 / img.width, 130 / img.height);
      g.drawImage(img, 60 + (130 - img.width * k) / 2, y + (130 - img.height * k) / 2, img.width * k, img.height * k);
      text(p.name, 220, y + 65, 520, 44);
      text(p.price, 1020, y + 65, 260, 48, "right");
    }
    if ($("phone").value.trim()) text(`WhatsApp: ${$("phone").value.trim()}`, 540, c.height - 30, 980, 34, "center");
    c.toBlob((b) => el("a", { href: URL.createObjectURL(b), download: "price-list.png" }).click());
  };

  async function ad(p, design, head, H, link) {
    const img = await createImageBitmap(p.file);
    let qr;
    if (link) { qr = new Image(); qr.src = link.qr; await qr.decode(); }
    await Promise.all(["800 40px Bricolage", "600 40px Instrument"].map((f) => document.fonts.load(f, head + p.price + "₦")));
    const c = el("canvas");
    adMaker.draw(c, design, img, { head, price: p.price, cta: adMaker.LIST[design].cta }, H, !!adMaker.LIST[design].whole, qr);
    const blob = await new Promise((done) => c.toBlob(done, "image/jpeg", 0.92));
    const file = new File([blob], `${(p.name || "ad").replace(/[^\p{L}\p{N}]+/gu, "-")}.jpg`, { type: "image/jpeg" });
    file.product = p;
    file.video = () => adMaker.video(design, img, { head, price: p.price, cta: adMaker.LIST[design].cta }, H, !!adMaker.LIST[design].whole, qr);
    return file;
  }

  // Ready-to-post words, written on this device from the name, price and order link.
  const CAPTIONS = [
    (n, p) => `${n} is available now for ${p}. Send us a message to order.`,
    (n, p) => `Looking for ${n}? Get yours for ${p}. Order today.`,
    (n, p) => `New on our status: ${n}, ${p}. Reply to reserve yours.`,
  ];

  function card(file, link) {
    const url = URL.createObjectURL(file);
    let which = 0;
    const words = el("textarea", { rows: 4, ariaLabel: "Caption" });
    const write = () => (words.value = CAPTIONS[which % CAPTIONS.length](file.product?.name || "This item", file.product?.price || "a good price") + (link ? `\nOrder here: ${link.url}` : ""));
    write();
    const copy = el("button", { type: "button", textContent: "Copy caption", onclick: async () => {
      try { await navigator.clipboard.writeText(words.value); copy.textContent = "Copied"; }
      catch { words.select(); say("Copy the selected caption."); }
    } });
    const other = el("button", { type: "button", textContent: "Another caption", onclick: () => { which++; write(); copy.textContent = "Copy caption"; } });
    const share = el("button", { type: "button", textContent: "Approve and share", onclick: async () => {
      if (navigator.canShare?.({ files: [file] })) return navigator.share({ files: [file], text: words.value }).catch(() => {});
      el("a", { href: url, download: file.name }).click();
    } });
    const img = file.type === "video/mp4" ? el("video", { src: url, controls: true, playsInline: true }) : el("img", { src: url, alt: file.name });
    const movie = el("button", { type: "button", textContent: "Make video", onclick: async () => {
      movie.disabled = true;
      movie.textContent = "Making video…";
      try { movie.closest("div").parentElement.append(card(Object.assign(await file.video(), { product: file.product }), link)); movie.textContent = "Video added below"; }
      catch (e) { say(e.message); movie.textContent = "Make video"; movie.disabled = false; }
    } });
    img.style.cssText = "max-width:220px;width:100%";
    return el("div", {}, img, el("div", { className: "row" }, el("a", { href: url, download: file.name, textContent: "Download" }), share, ...(file.video ? [movie] : [])),
      words, el("div", { className: "row" }, copy, other));
  }

  $("photos").onchange = () => {
    const room = 20 - products.length, files = [...$("photos").files];
    products.push(...files.slice(0, room).map((file) => ({ file, name: "", price: "" })));
    say(files.length > room ? "Only 20 products fit. Remove some to add more." : "");
    $("photos").value = "";
    keep(); list(); week();
  };

  $("make").onclick = async () => {
    if (!products.length) return say("Add product photos first.");
    if (products.some((p) => !p.name.trim() || !p.price.trim())) return say("Give every product a name and price.");
    if (plan && !plan.active && products.length > 1) return say("Making many ads at once is part of the monthly plan, below.");
    $("make").disabled = true;
    $("ads").replaceChildren();
    try {
      const phone = $("phone").value.trim();
      for (const [i, p] of products.entries()) {
        say(`Making ad ${i + 1} of ${products.length}…`);
        // One link for each product and number, so taps add up instead of splitting.
        const key = `${p.name}|${phone}`;
        if (phone && p.linkKey !== key) { p.link = await api("/api/links", { name: p.name, phone }); p.linkKey = key; keep(); }
        const link = phone ? p.link : null;
        $("ads").append(card(await ad(p, $("design").value, p.name, Number($("size").value), link), link));
      }
      say("Your ads are ready.");
      taps();
    } catch (e) { say(e.message); }
    $("make").disabled = false;
  };

  // Fixed-date days, plus the ones worked out from Easter and November. Eid moves with the moon, so it is not listed.
  function holidays(y) {
    const a = y % 19, b = Math.floor(y / 100), c = y % 100;
    const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
    const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    const n = h + l - 7 * m + 114, easter = [Math.floor(n / 31) - 1, (n % 31) + 1];
    const friday = 1 + ((5 - new Date(y, 10, 1).getDay() + 7) % 7) + 21;
    return [["New Year", 0, 1], ["Valentine’s Day", 1, 14], ["Mother’s Day", easter[0], easter[1] - 21], ["Easter", ...easter],
      ["Children’s Day", 4, 27], ["Independence Day", 9, 1], ["Black Friday", 10, friday], ["Christmas", 11, 25]]
      .map(([name, mo, d]) => ({ name, date: new Date(y, mo, d) }));
  }

  let turn = 0;
  async function week() {
    const mine = ++turn, today = new Date();
    today.setHours(0, 0, 0, 0);
    const next = [...holidays(today.getFullYear()), ...holidays(today.getFullYear() + 1)]
      .filter((h) => h.date >= today).sort((a, b) => a.date - b.date)[0];
    const soon = next.date - today <= 21 * 86_400_000;
    $("weekWhy").textContent = products.length
      ? (soon ? `${next.name} is coming, on ${next.date.toDateString()}.` : "No listed holiday in the next three weeks.")
      : "Add products below and three suggested ads appear here each week.";
    $("week").replaceChildren();
    const start = Math.floor(Date.now() / (7 * 86_400_000)) * 3;
    for (let i = 0; i < Math.min(3, products.length); i++) {
      const p = products[(start + i) % products.length];
      const file = await ad(p, soon ? "Seasonal sale" : $("design").value, soon ? `${next.name} offer` : p.name || "In stock", 1080, p.link);
      if (mine !== turn) return;
      $("week").append(card(file, p.link));
    }
  }

  async function taps() {
    try {
      const links = await api("/api/links");
      links.sort((a, b) => b.taps - a.taps);
      const best = links[0]?.taps ? [el("li", {}, el("strong", { textContent: `Most tapped: ${links[0].name}. Consider posting it again.` }))] : [];
      $("links").replaceChildren(...best, ...links.map((l) => el("li", {}, el("span", { textContent: l.name }), el("a", { href: l.url, textContent: l.url }), el("strong", { textContent: `${l.taps} taps` }))));
    } catch {}
  }

  // The shop name and number stay on this device too.
  for (const id of ["shopName", "phone"]) {
    try { $(id).value = localStorage.getItem(`sell-${id}`) ?? ""; } catch {}
    $(id).oninput = () => { try { localStorage.setItem(`sell-${id}`, $(id).value); } catch {} };
  }
  $("design").closest("label").after(adMaker.controls());
  $("design").append(...adMaker.names.map((n) => el("option", { textContent: n })));
  $("buy").onclick = async () => { try { location.href = (await api("/api/plan", {})).url; } catch (e) { $("planText").textContent = e.message; } };
  api("/api/plan").then((p) => {
    plan = p;
    $("buy").hidden = !p.offered;
    $("planText").textContent = !p.offered ? "Not on sale yet. Making many ads is free for now."
      : `${p.currency} ${p.price.toLocaleString()} for 30 days: ${p.credits} AI edit credits and bulk ads. It does not renew by itself.${p.until > Date.now() ? ` Paid until ${new Date(p.until).toDateString()}.` : ""}`;
  }).catch(() => {});
  taps();
  store("readonly", (s) => s.get("products")).then((saved) => { products = saved ?? []; list(); week(); }).catch(() => week());
})();
