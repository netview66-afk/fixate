// "Make one like this": study a reference ad, let the owner check the notes, then hand them to the ad maker.
(() => {
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const LINK = /https:\/\/\S+/i, WORDS = /\b(reference|sample|like (this|that|the)|same (style|way|concept)|similar)\b/i;
  const wants = (prompt) => (LINK.test(prompt) && /\b(ad|ads|advert|video|like|reference)\b/i.test(prompt)) || (WORDS.test(prompt) && /\b(ad|ads|advert|video|reference|sample)\b/i.test(prompt));
  const base64 = (blob) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.split(",")[1]); r.onerror = no; r.readAsDataURL(blob); });

  // One still from the owner's product video stands for the product.
  async function still(file) {
    const v = el("video", { muted: true, src: URL.createObjectURL(file) });
    await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = () => no(new Error("That product video could not be opened.")); });
    v.currentTime = Math.min(1, v.duration / 2 || 0);
    await new Promise((ok) => (v.onseeked = ok));
    const c = el("canvas", { width: v.videoWidth, height: v.videoHeight });
    c.getContext("2d").drawImage(v, 0, 0);
    URL.revokeObjectURL(v.src);
    return new File([await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.92))], "product.jpg", { type: "image/jpeg" });
  }

  // Sorts what was attached into the reference, the product and any scene photos.
  async function sort(prompt, images, videos) {
    const link = prompt.match(LINK)?.[0].replace(/[).,!?]+$/, "");
    const productIsVideo = /\bproduct video\b/i.test(prompt);
    images = [...images];
    videos = [...videos];
    let reference;
    if (!link) {
      if (videos.length > (productIsVideo ? 1 : 0)) reference = videos.pop();
      else if (images.length > 1) reference = images.pop();
      else throw new Error("Attach the ad you like with + Attach, or paste its link.");
    }
    const product = images.shift() ?? (videos[0] ? await still(videos[0]) : null);
    if (!product) throw new Error("Attach a photo or video of your own product too.");
    return { link, reference, product, scenes: /\b(scenes?|backgrounds?)\b/i.test(prompt) ? images.slice(0, 6) : [] };
  }

  async function study({ link, reference }, after, say) {
    say("Studying the reference ad…");
    const r = await fetch("/api/studio/reference", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(reference ? { mime: reference.type, media: await base64(reference) } : { url: link }) });
    const out = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(out.error || "The reference could not be studied.");
    const notes = el("textarea", { value: out.brief, rows: 14, maxLength: 3000, ariaLabel: "Notes on the reference ad" });
    notes.style.width = "100%";
    document.getElementById("referenceCard")?.remove();
    return new Promise((done) => {
      const answer = (value) => { card.remove(); done(value); };
      const card = el("section", { id: "referenceCard", className: "card" }, el("h3", { textContent: "What I saw in your reference" }),
        el("p", { textContent: "Change anything you want done differently. Your ad follows the style, with your product and new words." }), notes,
        el("button", { type: "button", className: "primary", textContent: "Make my ad like this", onclick: () => answer(notes.value) }), " ",
        el("button", { type: "button", textContent: "Cancel", onclick: () => answer(null) }));
      after.after(card);
      say("Check the notes below.");
    });
  }

  // Scene photos cropped to the shape of the ad.
  const places = (files, shape) => Promise.all(files.map(async (f) => {
    const img = await createImageBitmap(f), c = el("canvas", { width: shape.width, height: shape.height }), k = Math.max(c.width / img.width, c.height / img.height);
    c.getContext("2d").drawImage(img, (c.width - img.width * k) / 2, (c.height - img.height * k) / 2, img.width * k, img.height * k);
    return base64(await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.88)));
  }));

  window.adReference = { wants, sort, study, places };
})();
