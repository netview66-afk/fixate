// Landing page: the latest before, prompt and result, then past weeks. Hidden until something is published.
(async () => {
  const items = await fetch("/api/week").then((r) => (r.ok ? r.json() : [])).catch(() => []);
  if (!items.length) return;
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const picture = (w, which, alt) => el("img", { src: `/api/week/${w.id}/${which}`, alt, loading: "lazy" });
  const tryIt = (w) => el("a", { className: "button primary", href: "signin.html?new=1&next=editor.html", textContent: "Try this prompt",
    onclick: () => { try { localStorage.setItem("tryPrompt", w.prompt); } catch {} } });
  const [now, ...past] = items;
  const section = document.getElementById("week");
  section.append(el("h2", { textContent: "Ad of the week" }),
    el("div", { className: "weekPair" },
      el("figure", {}, picture(now, "before", "The photo before the edit"), el("figcaption", { textContent: "Before" })),
      el("figure", {}, picture(now, "after", `Result of: ${now.prompt}`), el("figcaption", { textContent: "After" }))),
    el("p", { className: "weekPrompt", textContent: now.prompt }), tryIt(now),
    ...(past.length ? [el("h3", { textContent: "Past weeks" }), el("div", { className: "weekPast" },
      ...past.map((w) => el("figure", {}, picture(w, "after", w.prompt), el("figcaption", { textContent: w.prompt }), tryIt(w))))] : []));
  section.hidden = false;
})();
