(() => {
  const el = (id) => document.getElementById(id);
  const note = (t) => (el("note").textContent = t);

  // "make a 15 second square sale ad" fills in the choices; the rest is typed in the boxes.
  function read(sentence) {
    const t = sentence.toLowerCase();
    if (!/^(please )?(make|create|build)\b.*\bad\b/.test(t)) return false;
    const secs = t.match(/(\d+)[ -]?s(ec(ond)?s?)?\b/)?.[1], format = t.match(/\b(story|square|landscape)\b/)?.[1], style = /\b(our brand|brand (style|kit))\b/.test(t) ? "brand" : t.match(/\b(sale|elegant|sunset|clean)\b/)?.[1];
    // Words in quotes fill the headline, offer and button line, in that order.
    const quoted = [...sentence.matchAll(/["“]([^"”]+)["”]/g)].map((m) => m[1]);
    ["adHead", "adOffer", "adCta"].forEach((id, i) => { if (quoted[i]) el(id).value = quoted[i].slice(0, el(id).maxLength); });
    if (secs) el("adSecs").value = Math.min(30, Math.max(5, Number(secs)));
    if (format) el("adFormat").value = format;
    if (style) el("adStyle").value = style;
    el("adBox").parentElement.open = true;
    el("adBox").open = true;
    el("adBox").scrollIntoView();
    note("Add your photos and words below, then “Build my ad”.");
    return true;
  }

  const shrink = async (f) => {
    const img = await createImageBitmap(f), k = Math.min(1, 1600 / Math.max(img.width, img.height));
    const c = Object.assign(document.createElement("canvas"), { width: Math.round(img.width * k), height: Math.round(img.height * k) });
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.88).split(",")[1];
  };

  el("buildAd").onclick = async () => {
    const files = [...el("adPhotos").files];
    if (!files.length || files.length > 6) return note("Choose 1 to 6 photos.");
    if (busy) return;
    if (layers.timeline.layers().length && !confirm("Building a new ad removes your current layers. Continue?")) return;
    const seconds = Number(el("adSecs").value), branded = el("adStyle").value === "brand", kit = brandKit.load();
    const style = branded ? { font: kit.font === "system-ui" ? "System" : kit.font, color: brandKit.readable(kit.accent), outline: 14, outlineColor: kit.accent }
      : textStyle.PRESETS[el("adStyle").value];
    const words = [["adHead", 0.16, 0.85, 0.3], ["adOffer", 0.72, 0.6, seconds * 0.35], ["adCta", 0.87, 0.5, seconds * 0.65]]
      .map(([id, y, width, at]) => ({ text: el(id).value.trim(), y, width, at })).filter((w) => w.text);
    busy = true;
    update();
    note("Building your ad…");
    try {
      const out = await api("/api/studio/slideshow", { photos: await Promise.all(files.map(shrink)), format: el("adFormat").value, seconds });
      const blob = await (await fetch(source(out))).blob();
      if (file) history.push(file);
      layers.reset();
      open(new File([blob], "ad.mp4", { type: out.mime }));
      for (let i = 0; i < 100 && !(video.readyState >= 2 && video.videoWidth); i++) await new Promise((r) => setTimeout(r, 100));
      if (branded) await brandKit.font(kit);
      for (const w of words) await layers.title({ ...w, look: style });
      busy = false;
      if (branded && kit.logo) await layers.run({ type: "brand", command: "add our logo" });
      note("Your ad is ready. Drag any words to move them, press play, then export.");
    } catch (e) { note(e.message); }
    busy = false;
    update();
  };
  globalThis.adTemplate = { read };
})();
