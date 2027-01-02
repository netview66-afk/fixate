(async () => {
  const $ = (id) => document.getElementById(id);
  const data = await fetch("/api/crypto").then((r) => r.json()).catch(() => ({}));
  if (location.hash === "#sent") $("note").textContent = "Thank you. Credits appear after the network confirms your payment. Please do not pay twice.";
  if (!data.on) return void ($("packs").textContent = "Crypto payments are not available.");
  $("packs").replaceChildren(...data.packs.map((n) => {
    const b = Object.assign(document.createElement("button"), { type: "button", textContent: `${n.toLocaleString()} credits · $${(n * data.usdPerCredit).toFixed(2)}` });
    b.onclick = async () => {
      b.disabled = true;
      const r = await fetch("/api/crypto/buy", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ credits: n }) }).catch(() => null);
      const out = await r?.json().catch(() => null);
      if (out?.url) location.href = out.url;
      else { $("note").textContent = out?.error ?? "Could not reach the server."; b.disabled = false; }
    };
    return b;
  }));
})();
