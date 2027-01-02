// Shows "Pay in naira" and "Pay with crypto" beside the card buttons, each only when switched on.
(async () => {
  const ways = [["/api/naira", "naira.html", "Pay in naira"], ["/api/crypto", "crypto.html", "Pay with crypto"]];
  const on = (await Promise.all(ways.map((w) => fetch(w[0]).then((r) => r.json()).then((d) => d.on && w).catch(() => false)))).filter(Boolean);
  if (!on.length) return;
  const add = () => document.querySelectorAll("#packs, #buy, .topup").forEach((box) => {
    if (box.nextElementSibling?.className === "payLinks") return;
    const row = Object.assign(document.createElement("p"), { className: "payLinks" });
    for (const [, href, text] of on) row.append(Object.assign(document.createElement("a"), { href, target: "_blank", textContent: text }), " ");
    box.after(row);
  });
  add();
  new MutationObserver(add).observe(document.body, { childList: true, subtree: true });
})();
