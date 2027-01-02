// Who ordered, what they bought and whether they have paid.
(() => {
  const $ = (id) => document.getElementById(id);
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const naira = (kobo, currency) => money.format(kobo, currency);

  async function send(path, body) {
    const r = await fetch(path, body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (r.status === 401) throw new Error("Sign in to keep an order list.");
    const d = await r.json();
    if (!r.ok) throw new Error(d.error);
    return d;
  }
  async function run(path, body) {
    try { show(await send(path, body)); return true; }
    catch (e) { $("oNote").textContent = e.message; return false; }
  }
  function show(list) {
    // Different currencies are never added together.
    const owed = {};
    for (const o of list) if (!o.paid) owed[o.currency] = (owed[o.currency] ?? 0) + o.kobo;
    const totals = Object.entries(owed).map(([c, sum]) => naira(sum, c)).join(" and ") || naira(0);
    $("oNote").textContent = list.length ? `Still to be paid: ${totals}.` : "No orders yet.";
    $("oList").replaceChildren(...list.map((o) => {
      const remind = `Hello ${o.customer}, a reminder that ${naira(o.kobo, o.currency)} is due for ${o.item}. Thank you.`;
      return el("li", {},
        el("span", { textContent: `${o.customer}: ${o.item}, ${naira(o.kobo, o.currency)}, ${new Date(o.made).toLocaleDateString()} (${o.paid ? "paid" : "not paid"})${o.source ? `, from ${o.source}` : ""}` }),
        el("button", { type: "button", textContent: o.paid ? "Mark not paid" : "Mark paid", onclick: () => run(`/api/orders/${o.id}`, { paid: !o.paid }) }),
        ...(o.phone && !o.paid ? [el("a", { href: `https://wa.me/${o.phone}?text=${encodeURIComponent(remind)}`, target: "_blank", rel: "noopener", textContent: "Send reminder" })] : []),
        el("button", { type: "button", textContent: "Delete", onclick: async () => (await askUser("Delete this order?", { text: `${o.customer}: ${o.item}`, ok: "Delete order", danger: true })) && run(`/api/orders/${o.id}`, { remove: true }) }));
    }));
  }
  $("oAdd").onclick = async () => {
    const body = { customer: $("oCustomer").value, item: $("oItem").value, amount: $("oAmount").value, phone: $("oPhone").value, currency: money.code };
    $("oAdd").disabled = true;
    if (await run("/api/orders", body)) for (const id of ["oCustomer", "oItem", "oAmount", "oPhone"]) $(id).value = "";
    $("oAdd").disabled = false;
  };
  run("/api/orders");
})();
