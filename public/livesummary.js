// After the live: numbers, what sold, and who to message. The server does the counting; this only draws it.
(() => {
  const $ = (id) => document.getElementById(id);
  const el = (tag, text, attrs = {}) => Object.assign(document.createElement(tag), { textContent: text, ...attrs });
  const li = (text, link, label) => { const item = el("li", text); if (link) item.append(" ", el("a", label, { href: link, target: "_blank", rel: "noopener" })); return item; };

  globalThis.drawLiveSummary = (s) => {
    const out = document.createDocumentFragment();
    out.append(el("p", `Link opened ${s.opened} times · ${s.asks.total} questions (${s.asks.waiting.length} waiting) · ${s.orders.total} orders · ${s.orders.paid} paid, ${s.revenue}`, { className: "hint" }));
    if (s.sold.length) out.append(el("h4", "What sold"), el("ul", "", {}));
    if (s.sold.length) out.lastChild.append(...s.sold.map((p) => li(`${p.item}: ${p.orders} ordered, ${p.paid} paid`)));
    if (s.places.length) {
      out.append(el("h4", "Where orders came from"), el("ul"));
      out.lastChild.append(...s.places.map((p) => li(`${p.place}: ${p.orders} ordered, ${p.paid} paid`)));
    }
    const unpaid = s.next.filter((n) => n.kind === "unpaid"), paid = s.next.filter((n) => n.kind === "paid");
    if (unpaid.length) {
      out.append(el("h4", "Not paid yet: message them"), el("ul"));
      out.lastChild.append(...unpaid.map((n) => li(`${n.name}: ${n.item} (${n.amount})`, n.link, "Message on WhatsApp")));
    }
    if (s.asks.waiting.length) {
      out.append(el("h4", "Questions nobody answered"), el("ul"));
      out.lastChild.append(...s.asks.waiting.map((a) => li(`${a.name}: ${a.text}`)));
    }
    if (paid.length) {
      out.append(el("h4", "Paid: thank them and arrange delivery"), el("ul"));
      out.lastChild.append(...paid.map((n) => li(`${n.name}: ${n.item} (${n.amount})`, n.link, "Message on WhatsApp")));
    }
    if (!s.orders.total && !s.asks.total) out.append(el("p", "Nothing yet in this period: no questions and no orders."));
    out.append(el("p", "“Not paid yet” means Paystack has not confirmed a payment. Someone who paid you another way will still be listed."));
    return out;
  };

  if (!$("ls_sum")) return;
  let text = "";
  $("ls_sum").onclick = async () => {
    try {
      const res = await fetch(`/api/live/summary?hours=${encodeURIComponent($("ls_period").value)}`);
      const s = await res.json();
      if (!res.ok) throw new Error(s.error || "Sign in and try again.");
      text = s.text;
      $("ls_summary").replaceChildren(globalThis.drawLiveSummary(s));
      $("ls_copy").hidden = false;
    } catch (e) { $("ls_summary").replaceChildren(el("p", e.message)); }
  };
  $("ls_copy").onclick = async () => {
    try { await navigator.clipboard.writeText(text); $("ls_copy").textContent = "Copied"; } catch { $("ls_copy").textContent = "Could not copy"; }
    setTimeout(() => ($("ls_copy").textContent = "Copy summary"), 2000);
  };
})();
