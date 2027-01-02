(() => {
  const $ = (id) => document.getElementById(id);
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const call = async (url, body) => {
    const r = await fetch(url, body && { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error);
    return data;
  };
  const when = (t) => new Date(t).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const WORDS = { booked: "Booked", live: "In session", done: "Finished", cancelled: "Cancelled, refunded", noshow: "Missed", failed: "We could not start it, refunded" };
  let tiers = [];

  const slots = () => {
    const step = 1_800_000, first = Math.ceil((Date.now() + 35 * 60_000) / step) * step, chosen = $("start").value;
    $("start").replaceChildren(...Array.from({ length: 14 * 48 - 2 }, (_, i) => new Option(when(first + i * step), first + i * step)));
    if ([...$("start").options].some((o) => o.value === chosen)) $("start").value = chosen;
  };
  const price = () => {
    const t = tiers.find((x) => x.id === $("tier").value);
    if (t) $("pay").textContent = `Book for ${(t.price * ($("minutes").value / 30)).toLocaleString()} credits`;
  };

  async function load() {
    let data;
    try { data = await call("/api/bookings"); } catch (e) { $("mine").textContent = e.message; return; }
    if (!data.on) {
      $("note").textContent = "Booking is not open yet, so there are no times to choose.";
      $("mine").textContent = "Nothing booked yet.";
      return;
    }
    if (!tiers.length) { tiers = data.tiers; $("tier").replaceChildren(...tiers.map((t) => new Option(t.label, t.id))); slots(); price(); }
    $("form").hidden = false;
    $("mine").replaceChildren(...(data.mine.length ? data.mine.map(row) : ["Nothing booked yet."]));
  }
  function row(b) {
    const open = b.status === "booked" || b.status === "live";
    const state = open && b.ready ? "Your session is ready" : open && b.preparing ? "Getting your session ready" : WORDS[b.status];
    const actions = el("span");
    // Choosing a look and recording a voice can be done early. Nothing connects until Go live at the booked time.
    if (open && Date.now() < b.start) actions.append(el("a", { className: "button", href: `studio.html?booking=${encodeURIComponent(b.id)}`, textContent: "Set up early" }), " ");
    if (open && b.ready && Date.now() >= b.start) actions.append(el("a", { className: "button primary", href: `studio.html?booking=${encodeURIComponent(b.id)}`, textContent: "Join now" }));
    if (b.cancellable) actions.append(el("button", { type: "button", textContent: "Cancel booking", onclick: async () => {
      try { await call(`/api/bookings/${b.id}/cancel`, {}); $("note").textContent = "Cancelled. Your credits are back."; } catch (e) { $("note").textContent = e.message; }
      load();
    } }));
    return el("p", {}, el("strong", { textContent: when(b.start) }), ` to ${new Date(b.finish).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}. ${state}.${b.back && open ? ` ${b.back} credits returned.` : ""} `, actions);
  }

  $("showPacks").onclick = async () => {
    try {
      const prices = await call("/api/pricing");
      if (!prices.packs?.length) throw new Error("Credits cannot be bought right now.");
      $("buy").replaceChildren(...prices.packs.map((n) => el("button", { type: "button", textContent: `${n.toLocaleString()} credits · $${(n * prices.usdPerCredit).toFixed(2)}`, onclick: async () => {
        const tab = window.open("", "_blank"); // opened at once, or the browser blocks it
        if (tab) tab.opener = null;
        try {
          const { url } = await call("/api/buy", { credits: n, tab: Boolean(tab) });
          if (tab) tab.location.href = url; else location.href = url;
          $("note").textContent = "Pay in the new tab, then come back here and book.";
        } catch (e) { tab?.close(); $("note").textContent = e.message; }
      } })));
    } catch (e) { $("note").textContent = e.message; }
  };
  $("tier").onchange = $("minutes").onchange = price;
  $("pay").onclick = async () => {
    $("pay").disabled = true;
    try {
      await call("/api/bookings", { tier: $("tier").value, minutes: Number($("minutes").value), start: Number($("start").value) });
      $("note").textContent = "Booked. Come back to this page at your time and press Join now.";
    } catch (e) {
      $("note").textContent = e.message;
      if (/credits/i.test(e.message)) $("showPacks")?.click();
    }
    $("pay").disabled = false;
    load();
  };
  load();
  setInterval(load, 20_000);
  setInterval(slots, 300_000);
})();
