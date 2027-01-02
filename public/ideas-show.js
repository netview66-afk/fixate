// Ad ideas: every one on ideas.html, the three newest on the landing page.
(async () => {
  const box = document.getElementById("ideas"), filters = document.getElementById("filters");
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const all = await fetch("/api/ideas").then((r) => (r.ok ? r.json() : Promise.reject())).catch(() => null);
  if (!all?.length) { if (filters) box.replaceChildren(el("p", { textContent: all ? "No ideas yet. Come back soon." : "Ideas could not load. Reload the page to try again." })); return; }
  // Videos load and play only while on screen.
  const seen = new IntersectionObserver((list) => list.forEach(({ target, isIntersecting }) => (isIntersecting ? target.play().catch(() => {}) : target.pause())));
  function card(i) {
    const src = `/api/ideas/${i.id}/media`;
    let media;
    if (i.file.endsWith(".jpg")) media = el("img", { src, alt: i.title, loading: "lazy" });
    else {
      media = el("video", { src, muted: true, loop: true, playsInline: true, controls: true, preload: "none", ariaLabel: i.title });
      if (!matchMedia("(prefers-reduced-motion: reduce)").matches) seen.observe(media);
    }
    const use = el("a", { className: "button primary", href: "editor.html", textContent: "Use this idea", onclick: () => {
      try { localStorage.setItem("tryPrompt", i.prompt); } catch {}
      fetch("/api/count", { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"step":"try"}', keepalive: true }).catch(() => {});
    } });
    return el("article", { className: "idea" }, media, el("small", { textContent: i.kind }), el("h3", { textContent: i.title }), el("p", { textContent: i.why }), use);
  }
  const show = (kind) => box.replaceChildren(...all.filter((i) => !kind || i.kind === kind).map(card));
  if (filters) {
    filters.append(...["All", ...new Set(all.map((i) => i.kind))].map((k) => el("button", { type: "button", textContent: k, ariaPressed: String(k === "All"), onclick: (e) => {
      for (const b of filters.children) b.setAttribute("aria-pressed", String(b === e.target));
      show(k === "All" ? "" : k);
    } })));
    show("");
  } else {
    box.replaceChildren(...all.slice(0, 3).map(card));
    box.closest("section").hidden = false;
  }
})();
