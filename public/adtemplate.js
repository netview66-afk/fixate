(() => {
  const el = (id) => document.getElementById(id);
  const note = (t) => (el("note").textContent = t);

  // "make a 15 second square sale ad" fills in the choices; the rest is typed in the boxes.
  function read(sentence) {
    const t = sentence.toLowerCase();
    // "ad for my bakery" drafts the lines with AI.
    const about = !/["“]/.test(sentence) && sentence.match(/^(?:please )?(?:(?:make|create|write|build) )?(?:me )?(?:an? )?(?:\w+ )?ad (?:for|about) (.{3,})$/i)?.[1];
    if (about) {
      el("adAbout").value = about;
      el("adBox").parentElement.open = el("adBox").open = true;
      el("adBox").scrollIntoView();
      el("adWrite").click();
      return true;
    }
    if (!/^(please )?(make|create|build)\b.*\bad\b/.test(t)) return false;
    const secs = t.match(/(\d+)[ -]?s(ec(ond)?s?)?\b/)?.[1], format = t.match(/\b(story|square|landscape)\b/)?.[1], style = /\b(our brand|brand (style|kit))\b/.test(t) ? "brand" : t.match(/\b(sale|elegant|sunset|clean)\b/)?.[1];
    // Words in quotes fill the headline, offer and button line, in that order.
    const quoted = [...sentence.matchAll(/["“]([^"”]+)["”]/g)].map((m) => m[1]);
    (quoted.length > 3 ? ["adHead", "adProblem", "adSolution", "adCta"] : ["adHead", "adOffer", "adCta"]).forEach((id, i) => { if (quoted[i]) el(id).value = quoted[i].slice(0, el(id).maxLength); });
    if (secs) el("adSecs").value = Math.min(30, Math.max(5, Number(secs)));
    if (format) el("adFormat").value = format;
    if (style) el("adStyle").value = style;
    el("adBox").parentElement.open = true;
    el("adBox").open = true;
    el("adBox").scrollIntoView();
    note("Add your photos and words below, then “Build my ad”.");
    return true;
  }

  // Starting words to edit. They make no price or quality claims the owner has not made.
  const examples = {
    food: ["Hungry right now?", "No time to cook?", "Fresh meals, ready for you", "Order today"],
    salon: ["Need a fresh look?", "Tired of long waits?", "Book your own time with us", "Book today"],
    shop: ["Looking for something new?", "Hard to find what you want?", "See what we have in store", "Visit us today"],
  };
  el("adFill").onclick = () => ["adHead", "adProblem", "adSolution", "adCta"].forEach((id, i) => { if (!el(id).value.trim()) el(id).value = examples[el("adBiz").value][i]; });
  el("adWrite").onclick = async () => {
    const about = el("adAbout").value.trim();
    if (!about) return note("Say what you sell first.");
    el("adWrite").disabled = true;
    note("Writing your lines…");
    try {
      const { lines } = await api("/api/studio/adlines", { about });
      ["adHead", "adProblem", "adSolution", "adCta"].forEach((id, i) => (el(id).value = lines[i].slice(0, el(id).maxLength)));
      note("Check the four lines, change anything that isn’t true, add your photos, then “Build my ad”.");
    } catch (e) { note(e.message); }
    el("adWrite").disabled = false;
  };
  // What the owner saved once is ready next time.
  const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  if (get("adBiz")) el("adBiz").value = get("adBiz");
  el("adBiz").onchange = () => { try { localStorage.setItem("adBiz", el("adBiz").value); } catch {} };
  if (get("brandKit")) {
    el("adStyle").value = "brand";
    el("adCta").value ||= brandKit.load().contact.slice(0, el("adCta").maxLength);
  }

  // Long lines are split so the letters stay readable on a phone.
  const wrap = (text) => text.split(/\s+/).reduce((lines, word) => {
    if (lines.length && `${lines.at(-1)} ${word}`.length <= 18) lines[lines.length - 1] += ` ${word}`;
    else lines.push(word);
    return lines;
  }, []);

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
    if (layers.timeline.layers().length && !(await askUser("Replace your layers?", { text: "Building a new ad removes your current layers.", ok: "Build new ad" }))) return;
    if (busy) return;
    const seconds = Number(el("adSecs").value), branded = el("adStyle").value === "brand", kit = brandKit.load();
    const style = branded ? { font: kit.font === "system-ui" ? "System" : kit.font, color: brandKit.readable(kit.accent), outline: 14, outlineColor: kit.accent }
      : textStyle.PRESETS[el("adStyle").value];
    const lines = ["adHead", "adProblem", "adSolution", "adOffer", "adCta"].map((id) => el(id).value.trim()).filter(Boolean);
    const each = seconds / (lines.length || 1), tall = el("adFormat").value === "story";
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
      // One idea on screen at a time. Tall ads keep the words clear of the app buttons.
      for (const [i, line] of lines.entries()) {
        let y = tall ? 0.4 : 0.66;
        for (const text of wrap(line)) y += await layers.title({ text, look: style, y, width: 0.76, at: i * each, until: (i + 1) * each });
      }
      busy = false;
      if (branded && kit.logo) await layers.run({ type: "brand", command: "add our logo" });
      note("Your ad is ready. Drag any words to move them, press play, then export.");
    } catch (e) { note(e.message); }
    busy = false;
    update();
  };
  globalThis.adTemplate = { read };
})();
