(() => {
  const $ = (id) => document.getElementById(id), W = 720, H = 1280;
  // Words are drawn here, so the price is exactly what was typed, in any currency sign.
  function words(lines) {
    const c = Object.assign(document.createElement("canvas"), { width: W, height: H }), g = c.getContext("2d");
    g.textAlign = "center"; g.textBaseline = "middle";
    for (const [text, y, size, color] of lines) {
      if (!text) continue;
      let s = size;
      do g.font = `800 ${s}px Montserrat, system-ui, sans-serif`; while (g.measureText(text).width > W - 120 && (s -= 4) > 24);
      const w = g.measureText(text).width + 56;
      g.shadowColor = "rgba(0,0,0,.85)"; g.shadowBlur = 18; g.shadowOffsetY = 3;
      g.fillStyle = color || "#fff"; g.fillText(text, W / 2, y); g.fillText(text, W / 2, y);
    }
    return c.toDataURL("image/png").split(",")[1];
  }
  async function jpeg(file) {
    const img = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(img.width, img.height));
    const c = Object.assign(document.createElement("canvas"), { width: Math.round(img.width * k), height: Math.round(img.height * k) }), g = c.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.92).split(",")[1];
  }
  const read = (file) => new Promise((done, fail) => {
    const r = Object.assign(new FileReader(), { onload: () => done(r.result.split(",")[1]), onerror: () => fail(new Error(`Could not read ${file.name}.`)) });
    r.readAsDataURL(file);
  });
  const TIPS = { food: "Best: a close-up of it, someone eating or serving it, and the full pack.", fashion: "Best: someone wearing it, a close-up of the fabric, and the whole item.", beauty: "Best: it being applied, a close-up of the texture, and the bottle facing you.", gadget: "Best: it in use, close-ups of the details, and the whole item.", home: "Best: it in a room, a close-up of the material, and the whole item." };
  $("kind").onchange = () => ($("tips").textContent = TIPS[$("kind").value] || "");
  let url;
  $("go").onclick = async () => {
    const files = [...$("photo").files].slice(0, 12), price = $("price").value.trim(), shop = $("shop").value.trim();
    if (!files.length || !price) return ($("note").textContent = "Add your photos or videos and the price.");
    if (files.reduce((n, f) => n + (f.type.startsWith("video/") ? f.size : 0), 0) > 35e6) return ($("note").textContent = "Your videos are too big together. Use shorter ones, up to 35 MB in total.");
    $("go").disabled = true; $("note").textContent = "Making your ad…";
    try {
      await document.fonts.load("800 64px Montserrat").catch(() => {});
      const body = { research: $("research").checked, category: $("kind").value, photos: await Promise.all(files.map((f) => (f.type.startsWith("video/") ? read(f) : jpeg(f)))), words: [
        words([[$("headline").value.trim() || "Take a look", 210, 80], [price, 1090, 80, "#ffd84d"]]), words([[$("info").value.trim() || "Get yours today", 1090, 56]]), words([]),
        words([["Price", 210, 56], [price, 1090, 128, "#ffd84d"]]), words([["Order now", 210, 96, "#ffd84d"], [shop, 1090, 60]])] };
      const r = await fetch("/api/quick", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const out = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(r.status === 401 ? "Please sign in first, then try again." : out.error || "Could not make the ad.");
      URL.revokeObjectURL(url);
      url = URL.createObjectURL(new Blob([Uint8Array.from(atob(out.video), (c) => c.charCodeAt(0))], { type: "video/mp4" }));
      $("out").src = $("save").href = url; $("out").hidden = $("save").hidden = false;
      $("note").textContent = out.missed ? "Your ad is ready. Research did not work, so our playbook was used." : `Your ad is ready. ${out.researched ? "Researched playbook" : `Our ${out.category} playbook`} used.`;
      $("found").replaceChildren(...(out.researched ? [out.researched.tips, ...out.researched.sources.map((s) => Object.assign(document.createElement("a"), { href: s.url, textContent: s.title, target: "_blank", rel: "noopener" }))] : []).map((x) => { const p = document.createElement("p"); p.append(x); return p; }));;
    } catch (e) { $("note").textContent = e.message; }
    $("go").disabled = false;
  };
})();
