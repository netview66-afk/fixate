// Storyboard approval for 15 and 30 second ads, shown under the prompt box.
(() => {
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  // The storyboard gets its own window with its own scrolling: the editor around it has a fixed height in both views.
  let box, reopen;
  function mount(card) {
    if (!box) {
      const close = el("button", { type: "button", textContent: "Close", onclick: () => box.close() });
      box = el("dialog", { id: "storyBox" }, el("header", {}, el("strong", { textContent: "Scene plan" }), close), el("div"));
      box.setAttribute("aria-label", "Scene plan");
      reopen = el("button", { type: "button", id: "storyOpen", textContent: "Open scene plan", onclick: () => box.showModal() });
      box.addEventListener("close", () => (reopen.hidden = !box.lastChild.firstChild));
      document.body.append(box);
      document.querySelector(".topbar").append(reopen);
      // It belongs to the file it was planned for.
      document.getElementById("file").addEventListener("change", () => { box.lastChild.replaceChildren(); box.close(); reopen.hidden = true; });
    }
    box.lastChild.replaceChildren(card);
    reopen.hidden = true;
    if (!box.open) box.showModal();
    box.lastChild.scrollTop = 0;
  }

  async function api(path, body) {
    const r = await fetch(`/api/studio/story${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const out = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(out.error || "That did not work. Press Continue.");
    return out;
  }

  // First three concepts to choose from, made from the product photo. Nothing is charged here.
  async function start(job) {
    const { about, product, shape, say } = job;
    say("Looking at your product…");
    const photo = await adPrompt.place(product, shape);
    if (job.reference) return board(job, { photo }); // the reference is the idea
    const sales = await fetch("/api/adcodes").then((r) => (r.ok ? r.json() : null)).catch(() => null);
    const winners = (sales?.ads ?? []).filter((a) => a.sold > 0).map((a) => a.label);
    const buyer = el("input", { maxLength: 100, placeholder: "Who buys it? (optional)", ariaLabel: "Who buys it" });
    const platform = el("select", { ariaLabel: "Where you will post it" }, ...["Instagram", "TikTok", "WhatsApp status", "Facebook", "YouTube"].map((p) => el("option", { textContent: p })));
    const list = el("div"), again = el("button", { type: "button", textContent: "Three other ideas" });
    const card = el("section", { id: "storyCard", className: "card" }, el("p", { textContent: "Pick the idea you like. Planning is free." }), buyer, platform, list, again);
    mount(card);
    const extra = () => ({ photo, winners, buyer: buyer.value, platform: platform.value });
    async function ideas() {
      again.disabled = true;
      try {
        const out = await api("/ideas", { about, ...extra() });
        list.replaceChildren(...out.ideas.map((i) => el("button", { type: "button", className: "idea", style: "display:block;width:100%;text-align:left;white-space:normal;height:auto;margin:6px 0",
          onclick: async () => {
            for (const b of card.querySelectorAll("button")) b.disabled = true;
            try { await board(job, { ...extra(), concept: `${i.title}: ${i.idea}` }); }
            catch (e) { say(e.message); for (const b of card.querySelectorAll("button")) b.disabled = false; }
          } }, el("strong", { textContent: i.title }), el("br"), i.idea)));
        say("Choose an idea.");
      } catch (e) { say(e.message); }
      again.disabled = false;
    }
    again.onclick = ideas;
    await ideas();
  }

  async function board({ about, seconds, product, shape, done, say, person, reference, places }, chosen) {
    say("Planning your ad…");
    const story = await api("/plan", { about, seconds, reference, ...chosen });
    const { costs } = story, count = story.scenes.length;
    const speaks = (s) => s.line && s.speaker !== "Narrator" && s.speaker;
    const voices = story.scenes.filter((s) => s.line && !speaks(s)).length;
    const early = voices * costs.voice + story.scenes.reduce((n, s) => n + costs.picture * (s.people.length ? 2 : 1), 0);
    const cast = story.cast.map((c) => ({ name: c.name, look: el("textarea", { value: c.look, rows: 2, maxLength: 160 }) }));
    const card = el("section", { id: "storyCard", className: "card" }), status = el("p", { role: "status" }), area = el("div");
    mount(card);
    let id, busy = false;

    // A button that runs a step, and offers to carry on if it stops part-way.
    const step = (label, work) => {
      const b = el("button", { type: "button", className: "primary", textContent: label, onclick: async () => {
        if (busy) return;
        busy = b.disabled = true;
        try { await work(); b.remove(); }
        catch (e) { status.textContent = e.message; b.textContent = "Continue"; b.disabled = false; }
        busy = false;
      } });
      return b;
    };
    const fields = story.scenes.map((s, i) => {
      const line = el("textarea", { value: s.line, rows: 2, maxLength: 90 }), scene = el("textarea", { value: s.scene, rows: 3, maxLength: 220 });
      const label = !s.line ? "Spoken words (none)" : speaks(s) ? `${s.speaker} says` : "Narrator says";
      return { line, scene, box: el("fieldset", {}, el("legend", { textContent: `Scene ${i + 1} (5 seconds)` }), el("label", {}, label, line), el("label", {}, "What we see", scene)) };
    });
    const music = el("select", {}, ...[["upbeat", "Upbeat"], ["calm", "Calm"], ["premium", "Premium"], ["none", "No music"]].map(([value, textContent]) => el("option", { value, textContent })));
    const price = el("input", { value: story.price, maxLength: 24 }), action = el("input", { value: story.action, maxLength: 22 });
    const edit = el("div", {}, ...cast.map((c, i) => el("label", {}, i === 0 && person ? `${c.name} (your photo)` : `Character: ${c.name}`, c.look)), ...fields.map((f) => f.box),
      el("label", {}, "Price on the last scene", price), el("label", {}, "Last words on screen", action));

    const overlays = () => Promise.all(fields.map((f, i) => adPrompt.words({
      headline: f.line.value, price: i === count - 1 ? price.value : "",
      action: i === count - 1 ? action.value : story.scenes[i].people.length ? "Made with AI" : "" }, shape)));

    async function clips() {
      const notes = [];
      for (let n = 0; n < count; n++) {
        status.textContent = `Making clip ${n + 1} of ${count}. This takes a few minutes; keep this tab open.`;
        notes[n] = await clip(n);
      }
      await finish(notes);
    }

    // The first request may start a paid clip; the ones that follow only wait for it.
    async function clip(n, redo) {
      let out = await api(`/${id}/make`, { kind: "video", n, redo });
      while (out.pending) {
        await new Promise((r) => setTimeout(r, 5000));
        out = await api(`/${id}/make`, { kind: "video", n });
      }
      return out;
    }

    // Joining is free, so a finished ad can be given different music.
    let made;
    music.onchange = async () => {
      if (!made || busy) return;
      busy = true;
      try { await finish(made); } catch (e) { status.textContent = e.message; }
      busy = false;
    };

    async function finish(notes) {
      status.textContent = "Joining the scenes…";
      done(await api(`/${id}/join`, { overlays: await overlays(), music: music.value }));
      made = notes;
      status.textContent = "Your video ad is ready. Open Results to watch and download it, and check the product.";
      area.replaceChildren(...notes.map((note, n) => el("div", {},
        el("p", { textContent: note.replaced ? `Scene ${n + 1}: the AI clip strayed (${note.faults.join("; ")}), so your approved picture is used with a slow zoom.` : note.faults?.length ? `Scene ${n + 1}: check this clip before you use it (${note.faults.join("; ")}).` : `Scene ${n + 1}: AI clip used.` }),
        el("button", { type: "button", textContent: `Try the motion again (${costs.video} credits)`, onclick: async () => {
          if (busy) return;
          busy = true;
          try {
            status.textContent = `Making scene ${n + 1} again. Keep this tab open.`;
            notes[n] = await clip(n, true);
            await finish(notes);
          } catch (e) { status.textContent = e.message; }
          busy = false;
        } }))));
    }

    async function pictures() {
      for (let n = 0; n < count; n++) {
        if (!fields[n].line.value || speaks(story.scenes[n])) continue;
        status.textContent = `Voice for scene ${n + 1}…`;
        await api(`/${id}/make`, { kind: "voice", n });
      }
      const shots = fields.map(() => el("div"));
      area.replaceChildren(...shots);
      const draw = async (n, redo) => {
        status.textContent = `Picture ${n + 1} of ${count}…`;
        const out = await api(`/${id}/make`, { kind: "picture", n, redo });
        const img = el("img", { src: `data:${out.mime};base64,${out.data}`, alt: `Scene ${n + 1}` });
        img.style.cssText = "max-width:160px;width:100%;display:block";
        const again = el("button", { type: "button", textContent: `Redo picture (${costs.picture * (story.scenes[n].people.length ? 2 : 1)} credits)`, onclick: async () => {
          if (busy) return;
          busy = true;
          try { await draw(n, true); status.textContent = "Check the new picture."; } catch (e) { status.textContent = e.message; }
          busy = false;
        } });
        shots[n].replaceChildren(el("p", { textContent: `Scene ${n + 1}: ${fields[n].line.value}` }), img, again);
        if (out.faults?.length) shots[n].append(el("p", { textContent: `Please check: ${out.faults.join("; ")}` }));
      };
      for (let n = 0; n < count; n++) await draw(n);
      status.textContent = "Check each picture against your real product before making the clips.";
      area.append(step(`Approve pictures and make the video (${costs.video * count} credits)`, async () => {
        for (const b of area.querySelectorAll("button:not(.primary)")) b.remove();
        await clips();
      }));
    }

    card.append(el("h3", { textContent: `Your ${count * 5} second ad` }),
      el("p", { textContent: `Edit anything now. Nothing has been charged. About ${early} credits for voices and pictures first, then ${count * costs.video} for the clips if you approve.` }),
      edit, el("label", {}, "Music", music), status, area,
      step(`Approve scene plan (about ${early} credits)`, async () => {
        if (!id) {
          const edited = { cast: cast.map((c) => ({ name: c.name, look: c.look.value })), headline: story.headline, price: price.value, action: action.value, scenes: story.scenes.map((s, i) => ({ ...s, line: fields[i].line.value, scene: fields[i].scene.value })) };
          const shown = person && await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok({ mime: person.type, data: r.result.split(",")[1] }); r.onerror = no; r.readAsDataURL(person); });
          ({ id } = await api("", { places, person: shown, agreed: !!person, story: edited, data: await adPrompt.place(product, shape), aspect: shape.aspect }));
          for (const f of fields) f.line.readOnly = f.scene.readOnly = true;
        }
        await pictures();
      }));
    say("Check your scene plan. Nothing is charged until you approve it.");
  }
  globalThis.storyAd = { start };
})();
