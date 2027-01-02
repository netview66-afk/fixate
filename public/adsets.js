// "Make 50 ads": free layout variations of the open picture, shown in a right-hand grid. Words come only from what the person types.
(() => {
  const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
  const SIZES = { Square: [1080, 1080], Portrait: [1080, 1350], Story: [1080, 1920] };
  const COLOURS = [["#e0162b", "#ffffff"], ["#ffe600", "#111111"], ["#1560ff", "#ffffff"], ["#111111", "#ffffff"], ["#139c4a", "#ffffff"], ["#ff2d75", "#ffffff"]];
  const BUTTONS = ["Shop now", "Order today", "Message us", "Get yours"];
  let ads = [], source, buttons = BUTTONS;
  const places = el("textarea", { rows: 3, ariaLabel: "AI backgrounds, one per line", value: "a bright kitchen table\nan outdoor market stall\na clean studio backdrop" });
  const back = el("button", { type: "button", textContent: "Add AI backgrounds" });
  const clips = el("button", { type: "button", textContent: "Download ticked as video" });
  const links = el("button", { type: "button", textContent: "Order links for ticked" });
  const results = el("button", { type: "button", textContent: "Which ads got messages?" });
  const report = el("ul");
  async function codes(body) {
    const r = await fetch("/api/adcodes", body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const out = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(out.error ?? "Could not reach the server.");
    return out;
  }
  async function list() {
    const { ads: rows, number } = await codes();
    report.replaceChildren(...rows.map((a) => el("li", {}, `${a.label}: ${a.people} ${a.people === 1 ? "person" : "people"} messaged, ${a.sold} sold `,
      ...[["Sold +1", 1], ["Undo sale", -1]].map(([text, by]) => el("button", { type: "button", textContent: text, onclick: async () => {
        try {
          const r = await fetch("/api/adcodes/sold", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: a.code, by }) });
          if (!r.ok) throw new Error("Could not save the sale.");
          await list();
        } catch (e) { say.textContent = e.message; }
      } })),
      el("button", { type: "button", textContent: "Copy link", onclick: () => navigator.clipboard.writeText(`https://wa.me/${number}?text=${encodeURIComponent(`Hello, I saw your ad (${a.code})`)}`).then(() => (say.textContent = "Link copied. Use it when you post that ad.")) }))));
    if (!rows.length) say.textContent = "No order links yet.";
  }
  results.onclick = () => list().catch((e) => (say.textContent = e.message));
  links.onclick = async () => {
    const picked = ads.filter((a) => a.tick.checked && !a.code);
    if (!picked.length) return (say.textContent = "Tick ads that don’t have a link yet.");
    links.disabled = true;
    try {
      const out = await codes({ labels: picked.map((a) => `Ad ${ads.indexOf(a) + 1}, ${a.size}, ${a.colour[0]}, “${a.head}”, ${a.button}`) });
      picked.forEach((a, i) => { a.code = out.codes[i]; a.card.append(el("small", {}, ` ${a.code}`)); });
      await list();
    } catch (e) { say.textContent = e.message; }
    links.disabled = false;
  };

  // One wording piece as its own picture, so it can become an editable layer.
  function chip(text, fill, ink, width, round) {
    const c = el("canvas", { width: 1000, height: 180 }), x = c.getContext("2d");
    if (fill) { x.fillStyle = fill; x.beginPath(); x.roundRect(0, 0, 1000, 180, round); x.fill(); }
    Object.assign(x, { fillStyle: ink, textAlign: "center", textBaseline: "middle", font: "bold 100px system-ui, sans-serif", shadowColor: fill ? "transparent" : "#000a", shadowBlur: 14 });
    x.fillText(text, 500, 94, 930);
    return { art: c, w: width, h: width * 0.18, name: text };
  }
  function pieces(a) {
    const [W, H] = SIZES[a.size], [fill, ink] = a.colour, top = a.layout % 2 === 0, left = a.layout > 1;
    const at = (p, y, w = p.w) => ({ ...p, x: left ? W * 0.05 + w / 2 : W / 2, y: H * y });
    const out = [at(chip(a.head, null, "#ffffff", W * (left ? 0.75 : 0.92)), top ? 0.09 : 0.7)];
    if (a.price) out.push(at(chip(a.price, fill, ink, W * 0.42, 24), top ? 0.19 : 0.8));
    out.push(at(chip(a.button, fill, ink, W * 0.5, 90), 0.92));
    return out;
  }
  // Fills the ad with a picture or video frame, cropping what does not fit.
  function cover(x, pic, W, H) {
    const w = pic.videoWidth || pic.width, h = pic.videoHeight || pic.height, k = Math.max(W / w, H / h);
    x.drawImage(pic, (W - w * k) / 2, (H - h * k) / 2, w * k, h * k);
  }
  function render(a, scale) {
    const [W, H] = SIZES[a.size], c = el("canvas", { width: W * scale, height: H * scale }), x = c.getContext("2d");
    x.scale(scale, scale);
    cover(x, a.src ?? source, W, H);
    for (const p of pieces(a)) x.drawImage(p.art, p.x - p.w / 2, p.y - p.h / 2, p.w, p.h);
    return c;
  }

  const say = el("p", { role: "status" }), grid = el("div", { className: "adGrid" });
  const field = (placeholder) => el("input", { placeholder, maxLength: 40, ariaLabel: placeholder });
  const name = field("Product or business name"), price = field("Price (optional)"), offer = field("Offer (optional)");
  const count = el("input", { type: "number", min: 1, max: 50, value: 50, ariaLabel: "How many" });
  const sizes = el("select", { ariaLabel: "Show size" }, ...["All sizes", ...Object.keys(SIZES)].map((s) => el("option", { textContent: s })));
  const make = el("button", { type: "button", textContent: "Make ads (free)" });
  const get = el("button", { type: "button", textContent: "Download ticked" });
  const panel = el("aside", { className: "adPanel", hidden: true },
    el("button", { type: "button", textContent: "Close", onclick: () => show(false) }), el("h2", { textContent: "Ad variations" }), name, price, offer, count, make, sizes, get, clips, links, results, say, places, back, report, grid);
  document.body.append(panel, el("style", { textContent: ".adPanel{position:fixed;top:56px;right:0;bottom:0;width:min(340px,100%);overflow:auto;z-index:30;padding:12px;background:var(--surface,#fff);border-left:1px solid var(--line,#ddd)}.adPanel[hidden]{display:none}.adPanel textarea,.adPanel input:not([type=checkbox]),.adPanel select{width:100%;margin:0 0 6px}.adGrid{display:grid;grid-template-columns:1fr 1fr;gap:8px}.adGrid canvas{width:100%;height:auto}" }));
  const show = (yes) => (panel.hidden = !yes);

  make.onclick = async () => {
    const picture = isVideo() ? video : document.getElementById("photo");
    if (!file || !(picture.videoWidth || picture.naturalWidth)) return (say.textContent = "Open a photo or video first.");
    if (!name.value.trim()) return (say.textContent = "Type the product or business name.");
    source = snapshot(picture);
    const n = Math.min(50, Math.max(1, Math.floor(count.value) || 50)), p = name.value.trim(), o = offer.value.trim();
    // The director writes the words; plain ones are used if it cannot.
    make.disabled = true;
    say.textContent = "Writing headlines…";
    const written = await fetch("/api/studio/story/copy", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ about: `${p}. ${price.value.trim() && `Price: ${price.value.trim()}.`} ${o && `Offer: ${o}.`}` }), signal: AbortSignal.timeout(20_000) })
      .then((r) => (r.ok ? r.json() : null)).catch(() => null);
    make.disabled = false;
    const own = written?.headlines?.length > 0;
    const heads = [p, ...(o ? [o] : []), ...(own ? written.headlines : [`Meet ${p}`, `${p} is here`])];
    buttons = written?.buttons?.length ? written.buttons : BUTTONS;
    const names = Object.keys(SIZES);
    // Each index steps through the choices at different speeds, so no two of the 50 match.
    ads = Array.from({ length: n }, (_, i) => ({ size: names[i % 3], colour: COLOURS[(i + Math.floor(i / 6)) % 6], layout: Math.floor(i / 3) % 4, head: heads[Math.floor(i / 2) % heads.length], button: buttons[Math.floor(i / 5) % buttons.length], price: price.value.trim() }));
    grid.replaceChildren();
    for (const [i, a] of ads.entries()) {
      addCard(a, i);
      if (i % 10 === 9) await new Promise(requestAnimationFrame); // keep the page responsive
    }
    sizes.onchange();
    say.textContent = `${n} ads made${isVideo() ? " as still pictures from this frame" : ""}. No credits used. ${own ? "Read the headlines before you post." : "Plain headlines were used, as the writer was unavailable."}`;
  };
  function addCard(a, i) {
    a.tick = el("input", { type: "checkbox", ariaLabel: `Pick ad ${i + 1}` });
    const edit = el("button", { type: "button", textContent: "Edit", onclick: () => editAd(a) });
    const more = el("button", { type: "button", textContent: "More like this", onclick: () => moreLike(a) });
    a.card = el("div", {}, render(a, 0.14), a.tick, " ", edit, more);
    grid.append(a.card);
  }
  // Same headline and colour; new sizes, placements and button words.
  function moreLike(a) {
    const have = new Set(ads.map((x) => [x.size, x.layout, x.button, x.head, x.colour[0]].join()));
    let added = 0;
    for (const size of Object.keys(SIZES)) for (let layout = 0; layout < 4; layout++) for (const button of buttons) {
      const next = { size, layout, button, head: a.head, colour: a.colour, price: a.price, src: a.src };
      if (added >= 12 || ads.length >= 100 || have.has([size, layout, button, a.head, a.colour[0]].join())) continue;
      addCard(next, ads.push(next) - 1);
      added++;
    }
    sizes.onchange();
    say.textContent = added ? `Added ${added} like it at the end. Free.` : "There are no more new ones like that.";
  }
  sizes.onchange = () => { for (const a of ads) a.card.hidden = sizes.value !== "All sizes" && sizes.value !== a.size; };
  get.onclick = async () => {
    const picked = ads.filter((a) => a.tick.checked);
    if (!picked.length) return (say.textContent = "Tick the ads you want first.");
    for (const [i, a] of picked.entries()) {
      el("a", { href: render(a, 1).toDataURL("image/jpeg", 0.92), download: `ad-${ads.indexOf(a) + 1}${a.code ? `-${a.code}` : ""}-${a.size.toLowerCase()}.jpg` }).click();
      await new Promise((r) => setTimeout(r, 400));
    }
  };
  // Each typed line is one AI photo edit. The total is shown and confirmed before anything is charged.
  back.onclick = async () => {
    const wanted = places.value.split("\n").map((t) => t.trim()).filter(Boolean).slice(0, 5);
    if (!ads.length || !wanted.length) return (say.textContent = "Make ads first, then type a background on each line.");
    if (busy || !(await askUser(`Make ${wanted.length} AI background${wanted.length > 1 ? "s" : ""}?`, { text: `This costs ${wanted.length * info.photo} credits.`, ok: `Spend ${wanted.length * info.photo} credits` }))) return;
    if (busy) return;
    busy = back.disabled = true;
    update();
    const made = [];
    try {
      for (const place of wanted) {
        say.textContent = `Making background ${made.length + 1} of ${wanted.length}…`;
        const out = await api("/api/studio/edit", { kind: "photo", mime: "image/jpeg", data: source.toDataURL("image/jpeg", 0.92).split(",")[1], prompt: `Replace only the background with ${place}. Keep the product exactly as it is.` });
        made.push(await load(`data:${out.mime};base64,${out.data}`));
      }
      say.textContent = `${made.length} backgrounds added and shared across your ads. Check each one before you post it.`;
    } catch (e) { say.textContent = `${e.message} ${made.length} of ${wanted.length} backgrounds were made and are in use.`; }
    if (made.length) for (const [i, a] of ads.entries()) {
      a.src = made[i % made.length];
      a.card.firstChild.replaceWith(render(a, 0.14));
    }
    busy = back.disabled = false;
    update();
  };
  // Records the clip with the ad's words over it, on this device. It takes as long as the clip.
  async function record(a) {
    const [W, H] = SIZES[a.size], c = el("canvas", { width: W, height: H }), x = c.getContext("2d");
    const clip = el("video", { src: video.src, playsInline: true });
    await new Promise((done, fail) => { clip.onloadeddata = done; clip.onerror = () => fail(new Error("Could not read the video.")); });
    await clip.play();
    const stream = c.captureStream(30);
    for (const t of clip.captureStream?.().getAudioTracks() ?? []) stream.addTrack(t);
    const type = MediaRecorder.isTypeSupported("video/mp4") ? "video/mp4" : "video/webm";
    const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 6e6 }), parts = [];
    rec.ondataavailable = (e) => parts.push(e.data);
    const stopped = new Promise((done) => (rec.onstop = done)), words = pieces(a);
    const frame = () => {
      cover(x, clip, W, H);
      for (const p of words) x.drawImage(p.art, p.x - p.w / 2, p.y - p.h / 2, p.w, p.h);
      if (!clip.ended) requestAnimationFrame(frame); else rec.stop();
    };
    rec.start();
    frame();
    await stopped;
    return { blob: new Blob(parts, { type }), ext: type.split("/")[1] };
  }
  clips.onclick = async () => {
    const picked = ads.filter((a) => a.tick.checked);
    if (!isVideo() || video.duration > 60) return (say.textContent = "Open a video of 60 seconds or less first.");
    if (!picked.length) return (say.textContent = "Tick the ads you want first.");
    clips.disabled = true;
    try {
      for (const [i, a] of picked.entries()) {
        say.textContent = `Recording ${i + 1} of ${picked.length}. Keep this tab open and visible.`;
        const { blob, ext } = await record(a);
        el("a", { href: URL.createObjectURL(blob), download: `ad-${ads.indexOf(a) + 1}${a.code ? `-${a.code}` : ""}.${ext}` }).click();
      }
      say.textContent = `${picked.length} video ads downloaded. No credits used.`;
    } catch (e) { say.textContent = e.message; }
    clips.disabled = false;
  };
  // Opens one ad as a clean background with its words as separate layers.
  async function editAd(a) {
    if (busy || !(await askUser("Open this ad in the editor?", { text: "Layers now on the picture will be replaced.", ok: "Open ad" }))) return;
    if (busy) return;
    const bg = render({ ...a, head: "", price: "", button: "" }, 1), x = bg.getContext("2d"), [W, H] = SIZES[a.size];
    cover(x, a.src ?? source, W, H); // covers the empty chips
    const blob = await new Promise((r) => bg.toBlob(r, "image/png"));
    const img = document.getElementById("photo"), ready = new Promise((r) => img.addEventListener("load", r, { once: true }));
    layers.reset();
    open(new File([blob], "ad.png", { type: "image/png" }));
    await ready;
    for (const p of pieces(a)) await layers.add(p.art.toDataURL(), p.name, { x: p.x, y: p.y, width: p.w });
    show(false);
  }

  // Typed requests such as "make 50 ads" open this panel instead of going to the planner. Nothing is charged.
  document.addEventListener("click", (e) => {
    if (!e.target.closest?.("#askGo")) return;
    const m = document.getElementById("ask").value.match(/\b(\d{1,3})\s+(?:\w+\s+){0,2}?(variations?|versions?|ads)\b/i);
    if (!m) return;
    e.stopImmediatePropagation();
    count.value = Math.min(50, Number(m[1]));
    show(true);
    say.textContent = `${Number(m[1]) > 50 ? "I can make up to 50 at a time. " : ""}Add your details, then press Make ads. It’s free.`;
    name.focus();
  }, true);
})();
