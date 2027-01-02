(async () => {
  const $ = (id) => document.getElementById(id);
  const data = await fetch("/api/naira").then((r) => r.json()).catch(() => ({}));
  if (location.hash === "#paid") $("note").textContent = "Payment received. Your credits are added.";
  if (location.hash === "#waiting") $("note").textContent = "Payment not confirmed yet. If you paid, wait a minute and check your credits. Please do not pay twice.";
  if (!data.on) return void ($("packs").textContent = "Naira payments are not available.");
  $("packs").replaceChildren(...data.packs.map((p) => {
    const b = Object.assign(document.createElement("button"), { type: "button", textContent: `${p.credits.toLocaleString()} credits · ₦${p.naira.toLocaleString()}` });
    b.onclick = async () => {
      b.disabled = true;
      const r = await fetch("/api/naira/buy", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ credits: p.credits }) }).catch(() => null);
      const out = await r?.json().catch(() => null);
      if (out?.url) location.href = out.url;
      else { $("note").textContent = out?.error ?? "Could not reach the server."; b.disabled = false; }
    };
    return b;
  }));
})();
