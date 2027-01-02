// Versions for other countries: the design you have open, with each country's headline and price.
(() => {
  const MARKETS = [["en-US|USD", "United States"], ["en-GB|GBP", "United Kingdom"], ["en-NG|NGN", "Nigeria"], ["fr-FR|EUR", "France"],
    ["de-DE|EUR", "Germany"], ["es-MX|MXN", "Mexico"], ["pt-BR|BRL", "Brazil"]];
  const note = (t) => ($("note").textContent = t);
  const name = (m) => MARKETS.find(([id]) => id === m)[1];
  let texts = {}, account;
  try { texts = JSON.parse(localStorage.getItem("ad-texts")) ?? {}; } catch {}
  const keep = () => { try { localStorage.setItem("ad-texts", JSON.stringify(texts)); } catch {} };
  const chosen = () => [...$("locCountries").querySelectorAll("input:checked")].map((c) => c.value);

  $("locCountries").append(...MARKETS.map(([id, label]) => {
    const l = document.createElement("label");
    l.append(Object.assign(document.createElement("input"), { type: "checkbox", value: id }), ` ${label} `);
    return l;
  }));

  function rows() {
    $("locRows").replaceChildren(...chosen().map((m) => {
      const t = texts[m] ?? {}, li = document.createElement("li"), info = document.createElement("small");
      const field = (key, props) => Object.assign(document.createElement("input"), { value: t[key] ?? "", ariaLabel: `${key}, ${name(m)}`, ...props });
      const headline = field("headline", { maxLength: 80, placeholder: "Headline" }), price = field("price", { type: "number", min: 0, step: "0.01", placeholder: "Price" });
      const show = () => { const v = texts[m] ?? {}; info.textContent = [v.back && `Means: ${v.back}`, v.warn?.length && `⚠ ${v.warn.join("; ")}`].filter(Boolean).join(" "); };
      // Rewriting a translated headline replaces what the translator said about it.
      headline.oninput = () => { texts[m] = { price: price.value, headline: headline.value }; keep(); show(); };
      price.oninput = () => { texts[m] = { ...texts[m], headline: headline.value, price: price.value }; keep(); };
      const preview = Object.assign(document.createElement("button"), { type: "button", textContent: "Preview", onclick: () => previewOf(m) });
      show();
      li.append(Object.assign(document.createElement("b"), { textContent: name(m) }), " ", headline, " ", price, " ", preview, " ", info);
      return li;
    }));
  }
  $("locCountries").onchange = rows;

  // A see-through picture the size of the file, holding only the text bar.
  function bar(m, W, H) {
    const c = Object.assign(document.createElement("canvas"), { width: W, height: H }), x = c.getContext("2d");
    const [locale, currency] = m.split("|"), t = texts[m] ?? {};
    const price = t.price ? new Intl.NumberFormat(locale, { style: "currency", currency }).format(t.price) : "";
    const lines = [t.headline?.trim(), price].filter(Boolean), size = Math.round(W / 18);
    if (!lines.length) return c;
    const high = lines.length * size * 1.3 + size * 0.6, y = $("locPos").value === "top" ? 0 : H - high;
    x.fillStyle = "rgba(0,0,0,.65)";
    x.fillRect(0, y, W, high);
    Object.assign(x, { fillStyle: "#fff", font: `bold ${size}px system-ui, sans-serif`, textAlign: "center", textBaseline: "top" });
    lines.forEach((line, i) => x.fillText(line, W / 2, y + size * 0.4 + i * size * 1.3, W * 0.94));
    return c;
  }
  const picture = (m) => {
    const c = layers.composite();
    if (c) c.getContext("2d").drawImage(bar(m, c.width, c.height), 0, 0);
    return c;
  };
  function previewOf(m) {
    const c = picture(m);
    if (!c) return note("Open a photo or video first.");
    c.style.maxWidth = "100%";
    c.style.maxHeight = "60vh";
    $("result").replaceChildren(c);
    note(`Preview for ${name(m)}. Nothing is charged.`);
    c.scrollIntoView({ block: "nearest" });
  }
  $("locPos").onchange = () => chosen()[0] && layers.composite() && previewOf(chosen()[0]);

  // Prices and abilities are looked up when the panel is first opened.
  $("locBox").addEventListener("toggle", async () => {
    if (account || !$("locBox").open) return;
    try {
      account = await api("/api/ads/info");
      $("locGo").textContent = account.price ? `Export ticked countries (${account.price} credits each)` : "Export ticked countries (free)";
      $("locTranslate").hidden = !account.translate;
      if (account.translatePrice) $("locTranslate").append(` (${account.translatePrice} credit per country)`);
      $("locPhoto").hidden = !account.edit;
      if (account.editPrice) $("locEditGo").textContent = `Apply edit (${account.editPrice} credits)`;
    } catch { note("Sign in first, then reload this page."); }
  });

  async function work(job) {
    if (busy) return;
    busy = true;
    update();
    try { await job(); } catch (e) { note(e.message); }
    busy = false;
    update();
  }

  $("locTranslate").onclick = () => work(async () => {
    const text = $("locSource").value.trim(), list = chosen();
    if (!text || !list.length) return note("Type the original headline and tick at least one country.");
    for (const m of list) {
      note(`Translating for ${name(m)}…`);
      const r = await api("/api/ads/translate", { text, locale: m.split("|")[0], keep: $("locKeep").value });
      texts[m] = { price: "", ...texts[m], headline: r.text, back: r.back, warn: r.warnings };
      keep();
      rows();
    }
    note("Now add prices and check each version before exporting.");
  });

  $("locGo").onclick = () => work(async () => {
    const list = chosen(), from = file;
    if (!from) return note("Open a photo or video first.");
    if (!list.length) return note("Tick at least one country.");
    const flagged = list.filter((m) => texts[m]?.warn?.length), empty = list.filter((m) => !texts[m]?.headline && !texts[m]?.price);
    if (flagged.length) return note(`Fix the warnings first: ${flagged.map(name).join(", ")}.`);
    if (empty.length) return note(`Add text or a price for: ${empty.map(name).join(", ")}.`);
    if (!account) return note("Sign in first, then reload this page.");
    const links = document.createElement("ul");
    $("result").replaceChildren(links);
    let made = 0;
    try {
      for (const m of list) {
        note(`Making file ${made + 1} of ${list.length}. Keep this tab open.`);
        if (file !== from) throw new Error("The file was changed.");
        let blob;
        if (isVideo()) {
          const got = await fetch(source(await layers.videoWith(bar(m, video.videoWidth, video.videoHeight))));
          if (!got.ok) throw new Error("The finished video could not be fetched.");
          blob = await got.blob();
        } else blob = await new Promise((done) => picture(m).toBlob(done, "image/png"));
        await api("/api/ads/export", {}); // charged only once the file is ready
        const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `ad-${m.split("|")[0]}.${isVideo() ? "mp4" : "png"}`, textContent: `Download ${name(m)}` });
        const li = document.createElement("li");
        li.append(a);
        links.append(li);
        a.click();
        made++;
      }
      note(`Done: ${made} file(s).`);
    } catch (e) { note(`Stopped after ${made} file(s). ${e.message}`); }
  });

  // Menu photo edits by the self-hosted model, when the server has one.
  $("locEditGo").onclick = () => work(async () => {
    if (!file || isVideo()) return note("Choose a photo first.");
    const from = $("photo"), k = Math.min(1, 1280 / Math.max(from.naturalWidth, from.naturalHeight));
    const c = Object.assign(document.createElement("canvas"), { width: Math.round(from.naturalWidth * k), height: Math.round(from.naturalHeight * k) });
    c.getContext("2d").drawImage(from, 0, 0, c.width, c.height);
    note("Editing. This can take a minute or more.");
    const r = await api("/api/ads/edit", { image: c.toDataURL("image/jpeg", 0.92).split(",")[1], edit: $("locEdit").value });
    show({ mime: "image/png", data: r.image }, "photo", from.src);
    note("Check the product and logo, then keep it to carry on editing.");
  });
  if (location.hash === "#countries") { $("locBox").open = true; $("locBox").scrollIntoView(); }
})();
