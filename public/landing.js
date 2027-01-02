// Live prices from the server, signed-in links and the phone menu.
(() => {
  const menu = document.getElementById("menu"), head = menu.closest("header");
  const open = (yes) => { head.classList.toggle("shown", yes); menu.setAttribute("aria-expanded", String(yes)); };
  menu.onclick = () => open(!head.classList.contains("shown"));
  document.getElementById("nav").onclick = () => open(false);
  const row = (name, value) => {
    const tr = document.createElement("tr");
    for (const text of [name, value]) tr.append(Object.assign(document.createElement("td"), { textContent: text }));
    return tr;
  };
  const credits = (n) => (n ? `${n.toLocaleString("en")} ${n === 1 ? "credit" : "credits"}` : "Free");
  fetch("/api/pricing").then((r) => r.json()).then((p) => {
    document.getElementById("actions").replaceChildren(
      row("AI edit of a photo or one frame", credits(p.actions.photo)),
      row("AI edit of a video clip", credits(p.actions.video)),
      row("Exact edit: trim, crop, colour, text", credits(p.actions.exact)),
      row("Captions for a video", credits(p.actions.captions)),
      row("Find an object to place something on it", credits(p.actions.locate)),
      row("Export a country version", credits(p.actions.adExport)),
    );
    document.getElementById("packs").replaceChildren(...p.packs.map((n) => {
      const card = Object.assign(document.createElement("div"), { className: "pack" });
      const about = Math.floor(n / p.actions.photo);
      card.append(Object.assign(document.createElement("strong"), { textContent: `$${(n * p.usdPerCredit).toFixed(2)}` }), Object.assign(document.createElement("span"), { textContent: credits(n) }),
        ...(Number.isFinite(about) ? [Object.assign(document.createElement("em"), { textContent: `About ${about.toLocaleString("en")} AI photo edits` })] : []));
      return card;
    }));
    if (p.plan) {
      const link = document.querySelector("#planLine a");
      link.textContent = `Monthly plan: $${p.plan.price.toFixed(2)} for 30 days, ${credits(p.plan.credits)}`;
    }
  }).catch(() => {
    document.getElementById("actions").replaceChildren(row("Prices could not be loaded.", ""));
    document.getElementById("packs").replaceChildren("Prices could not be loaded.");
  });
  fetch("/api/me").then((r) => {
    if (!r.ok) return;
    document.getElementById("signin").hidden = true;
    document.getElementById("signin2").remove();
    Object.assign(document.getElementById("cta"), { href: "editor.html", textContent: "Open editor" });
    for (const a of document.querySelectorAll('a[href^="signin.html"]')) a.href = "editor.html";
  }).catch(() => {});
})();

// The first screen shows an instruction being typed, then the sample picture changing.
(() => {
  const line = document.getElementById("heroType"), frame = document.querySelector(".frameIt"), split = document.getElementById("split");
  if (!line || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const words = line.textContent;
  let touched = false, n = 0;
  split.addEventListener("input", () => (touched = true)); // never fight the person's own slider
  const show = (at) => { if (!touched) { split.value = at; frame.style.setProperty("--at", `${at}%`); } };
  line.textContent = "";
  show(4);
  const sweep = (at) => { show(at); if (at < 84 && !touched) setTimeout(() => sweep(at + 4), 30); };
  const type = () => {
    line.textContent = words.slice(0, ++n);
    if (n < words.length) setTimeout(type, 45);
    else setTimeout(() => sweep(4), 350);
  };
  setTimeout(type, 500);
})();
