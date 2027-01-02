// Buy credits without leaving the editor. Paying happens in a new tab, so the file and request stay put.
(() => {
  const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
  const json = (url, options) => fetch(url, options).then(async (r) => ({ ok: r.ok, ...(await r.json().catch(() => ({}))) })).catch(() => ({ ok: false }));
  let prices, onBalance, seen;

  async function box(need) {
    prices ??= await json("/api/pricing");
    const say = el("p", { className: "topupSay" });
    say.setAttribute("role", "status");
    const card = el("div", { className: "topup" }, el("p", {}, need > 0 ? `You need ${need} more credits.` : "Add credits"));
    if (!prices.packs?.length) { prices = undefined; card.append(el("p", {}, "Prices could not be loaded. Try again shortly.")); return card; }
    const fits = prices.packs.find((n) => n >= need) ?? prices.packs.at(-1);
    for (const n of prices.packs) card.append(el("button", { type: "button", className: n === fits && need > 0 ? "fits" : "",
      textContent: `${n.toLocaleString()} credits · $${(n * prices.usdPerCredit).toFixed(2)}${n === fits && need > 0 ? (n >= need ? " (covers this)" : " (largest)") : ""}`,
      onclick: async () => {
        const tab = window.openTab("", "_blank"); // opened at once, or the browser blocks it
        if (tab) tab.opener = null;
        say.textContent = "Opening payment…";
        const out = await json("/api/buy", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ credits: n, tab: Boolean(tab) }) });
        if (!out.url) { tab?.close(); say.textContent = out.error ?? "Could not start the payment. Nothing was charged."; return; }
        say.textContent = "Pay in the new tab, then come back here.";
        if (tab) tab.location.href = out.url;
        else say.replaceChildren(el("a", { href: out.url, target: "_blank", rel: "noopener", textContent: "Open the payment page" }), ", then come back here.");
      } }));
    card.append(say);
    return card;
  }

  // Coming back from paying: read the balance again. Nothing runs or is charged by itself.
  async function refresh() {
    if (document.hidden) return;
    const me = await json("/api/me");
    if (!me.ok || !Number.isFinite(me.credits)) return;
    const link = document.querySelector('.appbar .me a[href="studio.html#wallet"]');
    if (link && !me.unlimited) link.textContent = `${me.credits.toLocaleString()} credits`;
    onBalance?.(me.credits);
    // The offer under an "out of credits" message has done its job once credits arrive.
    if (me.credits > (seen ?? me.credits)) document.querySelector(".thread > .topup")?.remove();
    seen = me.credits;
  }
  addEventListener("focus", refresh);
  document.addEventListener("visibilitychange", refresh);

  // Other AI buttons report "Not enough credits" on the status line: offer the packs in the chat.
  const note = document.getElementById("note");
  new MutationObserver(async () => {
    if (!/Not enough credits/.test(note.textContent)) return;
    seen = (await json("/api/me")).credits;
    const card = await box(0), thread = document.querySelector(".thread");
    thread.querySelector(":scope > .topup")?.remove();
    thread.append(card);
    card.scrollIntoView({ block: "nearest" });
  }).observe(note, { childList: true, characterData: true, subtree: true });

  globalThis.topUp = { box, watch: (run) => (onBalance = run) };
})();
