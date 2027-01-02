// The seller's side: "pin the red bag for ₦5,000", then questions and order requests beside the camera.
(() => {
  const $ = (id) => document.getElementById(id);
  const api = async (path, body) => { const r = await fetch(path, body && { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); const out = await r.json().catch(() => ({})); if (!r.ok) throw new Error(out.error || "Sign in and try again."); return out; };
  const set = (id, value) => { const el = $(id); if (el.type === "checkbox") { el.checked = value; el.onchange(); } else { el.value = value; el.oninput(); } };
  for (const k of ["ls_phone", "ls_answers"]) { try { $(k).value = localStorage.getItem(k) ?? ""; } catch {} $(k).onchange = () => { try { localStorage.setItem(k, $(k).value); } catch {} }; }
  const showLink = (url) => {
    $("ls_short").href = $("ls_short").textContent = url;
    // One order link per platform, so each order says where the buyer came from.
    $("ls_places").replaceChildren(...[["yt", "YouTube"], ["tw", "Twitch"], ["fb", "Facebook"], ["ig", "Instagram"], ["tt", "TikTok"], ["wa", "WhatsApp"]].map(([code, name]) => {
      const b = Object.assign(document.createElement("button"), { type: "button", textContent: `Copy ${name} link` });
      b.onclick = async () => {
        try { await navigator.clipboard.writeText(`${url}/${code}`); $("ls_placeNote").textContent = `Copied ${url}/${code}. Put it in your ${name} description or chat.`; }
        catch { $("ls_placeNote").textContent = `${name}: ${url}/${code}`; }
      };
      return b;
    }));
  };
  api("/api/live/link").then(({ url }) => { showLink(url); instagram().catch(() => {}); return stats(); }).catch(() => {});
  $("ls_rename").onclick = async () => {
    try {
      const { url } = await api("/api/live/link", { handle: $("ls_handle").value });
      showLink(url); set("ov_link", url.replace(/^https?:\/\//, ""));
      $("ls_linkNote").textContent = "Changed. Your old link no longer works, so update your bio.";
    } catch (e) { $("ls_linkNote").textContent = e.message; }
  };
  globalThis.livePin = (text) => {
    const m = String(text).trim().replace(/[.!]+$/, "").match(/^pin (?:the )?(.+?) (?:for|at) (\S*\d\S*)$/i);
    if (!m) return false;
    $("ov_note").textContent = "Pinning…";
    api("/api/live/pin", { item: m[1], price: m[2], phone: $("ls_phone").value, answers: $("ls_answers").value }).then(({ view, short }) => {
      showLink(short);
      $("ls_view").href = $("ls_view").textContent = view;
      set("ov_item", m[1]); set("ov_price", m[2]); set("ov_link", short.replace(/^https?:\/\//, "")); set("ov_showItem", false);
      $("ov_say").value = ""; $("ov_note").textContent = "Pinned on the viewer page. Type “show product” to put it on your video.";
      watch();
    }).catch((e) => ($("ov_note").textContent = e.message));
    return true;
  };
  const row = (text, buttons = []) => { const li = document.createElement("li"); li.textContent = text; for (const [label, run] of buttons) { const b = Object.assign(document.createElement("button"), { type: "button", textContent: label, onclick: run }); li.append(" ", b); } return li; };
  let timer, last = "", since = 0, queue = [], showing = false;
  // One announcement at a time, then the title goes back to what it was.
  function announce() {
    if (showing || !queue.length) return;
    showing = true;
    const s = queue.shift(), title = $("ov_title").value, name = $("ov_showName").checked;
    set("ov_title", `${s.announce ? s.first : "Someone"} just paid for ${s.item}`.slice(0, 40)); set("ov_showName", true);
    setTimeout(() => { set("ov_title", title); set("ov_showName", name); showing = false; announce(); }, 6000);
  }
  async function stats() {
    const s = await api("/api/live/stats"), line = (n) => `${n.opened} opened your link, ${n.started} pressed Pay, ${n.paid} paid`;
    $("ls_stats").textContent = `Last 24 hours: ${line(s.day)}. Last 7 days: ${line(s.week)}.`;
  }
  let cardTick = 0;
  async function instagram() {
    const s = await api("/api/instagram");
    $("ig_connect").hidden = !s.on || Boolean(s.username); $("ig_off").hidden = !s.username;
    $("ig_state").textContent = s.username ? `@${s.username}: say “comment BUY” on your live. Links sent in the last 24 hours: ${s.replies}.` : s.on ? "Send the product link to viewers who comment BUY on your Instagram Live." : "";
  }
  $("ig_off").onclick = () => api("/api/instagram/disconnect", {}).then(instagram);
  async function sales() {
    const list = await api("/api/live/sales");
    $("ls_sales").replaceChildren(...list.map((s) => row(`${s.first}: ${s.item}, ${(() => { try { return new Intl.NumberFormat(undefined, { style: "currency", currency: s.currency || "NGN", currencyDisplay: "narrowSymbol" }).format(s.kobo / 100); } catch { return s.kobo / 100; } })()}`)));
    if (since) queue.push(...list.filter((s) => s.made > since).reverse());
    since = Math.max(since || 1, ...list.map((s) => s.made));
    announce();
  }
  async function refresh() {
    try {
      await sales();
      await stats();
      await instagram();
      if (++cardTick % 3 === 1) api("/api/card/refresh").catch(() => {}); // finds card payments whose buyer closed the tab early
      const out = await api("/api/live/inbox"), now = JSON.stringify(out);
      if (now === last) return; // redraw only on change, so buttons stay still
      last = now;
      $("ls_asks").replaceChildren(...out.asks.map((a) => row(`${a.name}: ${a.text}${a.reply ? ` — ${a.reply}` : ""}`, [
        ["Put on screen", () => { set("ov_title", `${a.name}: ${a.text}`.slice(0, 40)); set("ov_showName", true); }],
        ["Reply", () => { const reply = $("ls_reply").value.trim(); if (reply) api("/api/live/reply", { id: a.id, reply }).then(() => { $("ls_reply").value = ""; refresh(); }); }],
      ])));
      $("ls_orders").replaceChildren(...out.orders.map((o) => row(`${o.customer}, ${o.phone}: ${o.item} (${o.currency} ${o.kobo / 100})${o.source ? ` from ${o.source}` : ""}`)));
    } catch {}
  }
  const watch = () => { refresh(); timer ??= setInterval(refresh, 5000); };
  $("ls_open").onclick = watch;
  $("ls_pay").ontoggle = async () => {
    if (!$("ls_pay").open) return;
    cardState();
    try {
      const s = await api("/api/pay/setup");
      $("pay_bank").replaceChildren(...s.banks.map((b) => new Option(b.name, b.code)));
      $("pay_state").textContent = !s.on ? "Payments are not set up on this site yet." : s.account ? `Paying into ${s.account}.` : `Buyers pay straight into your bank through Paystack.${s.fee ? ` Fee: ${s.fee}% plus Paystack's charge.` : " Paystack takes its charge from each payment."}`;
    } catch (e) { $("pay_state").textContent = e.message; }
  };
  // Card payments (Stripe). Setup opens Stripe in a new tab, so this page, and a running live, never leave.
  const cardState = async () => {
    try {
      const s = await api("/api/card/setup");
      if (s.business && !$("pay_business").value) $("pay_business").value = s.business;
      $("card_state").textContent = !s.on ? "Card payments are not set up on this site yet."
        : s.status === "ready" ? "Card payments are on. Buyers of $, £ and € prices can pay by card." + (s.fee ? ` Fee: ${s.fee}% plus Stripe's charge.` : " Stripe takes its charge.")
        : s.status === "pending" ? "Stripe setup is not finished. Press the button to continue." : "Not connected yet.";
      $("card_go").textContent = s.status === "none" ? "Connect card payments" : s.status === "ready" ? "Open Stripe details" : "Finish Stripe setup";
      $("card_go").hidden = !s.on;
    } catch (e) { $("card_state").textContent = e.message; }
  };
  $("card_go").onclick = async () => {
    try {
      const { url } = await api("/api/card/setup", { business: $("pay_business").value });
      $("card_state").replaceChildren("Stripe is ready: ", Object.assign(document.createElement("a"), { href: url, target: "_blank", rel: "noopener", textContent: "open it in a new tab" }), ". Come back here when you finish.");
    } catch (e) { $("card_state").textContent = e.message; }
  };
  $("pay_save").onclick = async () => {
    try { $("pay_state").textContent = `Paying into ${(await api("/api/pay/setup", { business: $("pay_business").value, bank: $("pay_bank").value, account: $("pay_account").value })).account}. Check that is your name.`; }
    catch (e) { $("pay_state").textContent = e.message; }
  };
  $("ls_follow").onclick = async () => {
    try {
      const { orders, asks } = await api("/api/live/followup");
      const items = orders.map((o) => { const li = row(`${o.customer}: ${o.item} (not paid) `); li.append(Object.assign(document.createElement("a"), { href: o.link, target: "_blank", rel: "noopener", textContent: "Message on WhatsApp" })); return li; });
      items.push(...asks.map((a) => row(`${a.name} asked: ${a.text} (no reply, no number)`)));
      $("ls_followup").replaceChildren(...(items.length ? items : [row("No one to follow up from the last two days.")]));
    } catch (e) { $("ls_followup").replaceChildren(row(e.message)); }
  };
})();
