// The drawing in the hero, and live prices from the server.
(() => {
  const art = document.getElementById("art");
  const classes = { tag: "tag", logo: "logo-on", tall: "tall", warm: "warm" };
  for (const b of document.querySelectorAll("[data-do]")) {
    art.classList.toggle(classes[b.dataset.do], b.getAttribute("aria-pressed") === "true");
    b.onclick = () => b.setAttribute("aria-pressed", art.classList.toggle(classes[b.dataset.do]));
  }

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
    document.getElementById("packs").replaceChildren(...p.packs.map((n) => row(credits(n), `$${(n * p.usdPerCredit).toFixed(2)}`)));
  }).catch(() => {
    for (const id of ["actions", "packs"]) document.getElementById(id).replaceChildren(row("Prices could not be loaded.", ""));
  });
  fetch("/api/me").then((r) => {
    if (!r.ok) return;
    document.getElementById("signin").hidden = true;
    Object.assign(document.getElementById("cta"), { href: "editor.html", textContent: "Open editor" });
    for (const a of document.querySelectorAll('a[href^="signin.html"]')) a.href = "editor.html";
  }).catch(() => {});
})();
