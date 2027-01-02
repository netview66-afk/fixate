// One box for everything: attach files, pin a spot, and say what to do with them.
(() => {
  const $ = (id) => document.getElementById(id);
  const video = $("video"), input = $("ask"), go = $("askGo"), note = $("note"), view = document.querySelector(".view");
  let files = [], opened = null, pin = null, watching = null, last = null, asked = null;
  // The planner asks for the tapped spot, so AI steps can use it too.
  // A spot is used once, so it cannot quietly steer a later request.
  window.takeSpot = () => { const taken = pin && { ...pin }; pin = null; draw(); return taken; };

  // "Move the cup here": the tapped spot is the destination, and nothing is left to the AI to guess.
  const LEAD = /^(?:(?:please|can you|could you|now|ok(?:ay)?)[, ]+)*/i;
  const HERE = /\s*\b(?:(?:over |right )?(?:here|there)|(?:to|on|at|in|into|onto) (?:this|that|the|my) (?:tapped |marked )?(?:spot|place|position|point|location)|(?:to )?where i (?:tapped|clicked|marked|tap|click))(?: please)?[.!]?$/i;
  function moveHere(sentence) {
    const m = sentence.replace(LEAD, "").match(/^(move|shift|drag|bring|put|place)\s+(.+)$/i);
    if (!m || files.length || /["“]|,|\band\b|\bthen\b/i.test(sentence)) return false;
    const gentle = /^(put|place)$/i.test(m[1]), destination = HERE.test(m[2]);
    let what = m[2].replace(HERE, "").replace(/(?: please)?[.!]?$/i, "").replace(/\s+(to|over)$/i, "").trim();
    // "Move the cup" alone uses the tapped spot too. Directions and named places are left to the planner.
    if (!destination && (gentle || /^(this|that|it)$/i.test(what) || /\b(left|right|up|down|top|bottom|middle|cent(?:er|re)|higher|lower|by|to|on|onto|in|into|above|below|next|beside|behind|near)\b/i.test(what))) return false;
    const pointed = /^(it|this|that|this one|that one)?$/i.test(what);
    const layer = layers.find(pointed ? "it" : what);
    // "Put a hat here" is a new thing, not a move.
    if (gentle && !layer && !pointed) return false;
    const at = pin ?? (!$("areaBox").hidden && area.point ? { ...area.point, t: isVideo() ? video.currentTime : null } : null);
    if (!at) {
      if (!destination) return false;
      note.textContent = "Press “Tap a spot”, tap where it should go, then send that again.";
      return true;
    }
    const used = () => { pin = null; area.clear(); input.value = ""; draw(); };
    if (layer) { if (layers.moveTo(layer.name, at)) used(); return true; }
    if (!loaded()) return false;
    window.movePicture(pointed ? "" : what.replace(/^(the|my|our|a|an|this|that)\s+/i, ""), at, used);
    return true;
  }
  // What the last message added, so one Undo takes all of it back. It lapses once anything else changes.
  const state = () => JSON.stringify(layers.timeline.layers());
  window.undoMessage = () => {
    const mine = last && last.file === file && last.state === state();
    if (mine) {
      if (last.sound) $("undo").click();
      for (let i = 0; i < last.layers; i++) $("undoLayer").click();
      note.textContent = "Undone.";
    }
    last = null;
    return mine;
  };
  const el = (tag, props) => Object.assign(document.createElement(tag), props);
  const kind = (f) => f.type.split("/")[0];
  const isVideo = () => Boolean(video.src) && !video.hidden;
  const loaded = () => Boolean($("file").files.length);

  const chips = el("div", { className: "attached" }), bar = el("div", { className: "composer" });
  const question = el("div", { className: "attached" });
  const picker = el("input", { type: "file", multiple: true, hidden: true, accept: "image/png,image/jpeg,image/webp,video/mp4,video/webm,video/quicktime,audio/*" });
  const attach = el("button", { type: "button", textContent: "＋ Attach", className: "plus" });
  attach.setAttribute("aria-expanded", "false");
  const spot = el("button", { type: "button", textContent: "Tap a spot", className: "spotPick", title: "Tap a spot" });
  attach.title = "Attach";
  // The frame-marking buttons sit above the prompt box, so the box itself stays slim.
  const marking = $("markBox");
  if (marking) input.closest(".ask").before(marking);
  input.parentElement.before(chips, question);
  go.before(bar);
  bar.append(attach, spot, go, picker);

  // Attach opens one list of everything that can be added, as in chat apps.
  const menu = el("div", { className: "plusMenu", hidden: true });
  const every = picker.accept;
  let asks = "";
  const choose = (accept, sentence) => { picker.accept = accept; asks = sentence; picker.click(); };
  // Each choice writes the start of the sentence; an example under the box shows what goes in the blank.
  const example = el("p", { className: "fillHint", hidden: true });
  input.after(example);
  const hint = (text) => { example.textContent = text; example.hidden = !text; };
  const write = (before, fill = "", after = "", help = "") => {
    input.value = before + fill + after;
    input.focus();
    input.setSelectionRange(before.length, before.length + fill.length);
    hint(help);
  };
  input.addEventListener("input", () => { if (!input.value.trim()) hint(""); });
  go.addEventListener("click", () => hint(""), true);
  const press = (selector) => document.querySelector(selector)?.click();
  const captions = () => [...document.querySelectorAll(".rail button")].find((b) => b.textContent.trim() === "Captions" && b.getAttribute("aria-selected") !== "true")?.click();
  const icons = {
    file: "M4 17v3h16v-3M12 4v12M7 9l5-5 5 5", text: "M5 6h14M12 6v13M9 19h6", music: "M9 18V5l11-2v12M9 18a3 3 0 1 1-3-3 3 3 0 0 1 3 3zM20 15a3 3 0 1 1-3-3 3 3 0 0 1 3 3z",
    captions: "M3 5h18v14H3zM7 11h5M15 11h2M7 15h2M12 15h5", trim: "M6 9a3 3 0 1 1 0-6 3 3 0 0 1 0 6zM6 21a3 3 0 1 1 0-6 3 3 0 0 1 0 6zM8.5 7.5 20 18M8.5 16.5 20 6",
    scene: "M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6", ad: "M3 10v4l11 5V5zM17 9a4 4 0 0 1 0 6", tools: "M4 7h16M4 12h16M4 17h16",
  };
  // [group, icon, label, what it does, needs a video, needs the AI]
  const items = [
    ["Add", "file", () => "Upload files", () => choose(every, "")],
    ["Add", "text", () => "Text", () => write('add "', "", '"', "For example: 30% OFF today")],
    ["Add", "music", () => "Music", () => choose("audio/*", "add this music"), true],
    ["Add", "captions", () => "Captions", () => (info?.ready ? write("add captions") : captions()), true],
    ["Change", "trim", () => "Trim the start", () => write("cut the first ", "2", " seconds", "Change the number of seconds"), true, true],
    ["Change", "scene", () => "New background", () => write("change the background to ", "", "", "For example: a clean modern kitchen"), false, true],
    ["Create", "ad", () => "Write my ad", () => (info?.ready ? write("ad for ", "", "", "For example: my food shop, we deliver jollof rice") : press(".guidedStart"))],
    ["", "tools", () => (document.querySelector(".studio").classList.contains("simple") ? "All editing tools" : "Fewer tools"), () => press(".simpleToggle")],
  ].map(([group, icon, label, run, video_, ai]) => {
    const button = el("button", { type: "button", onclick: () => { open(false); hint(""); run(); } }), name = el("span", {});
    button.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[icon]}"/></svg>`;
    button.append(name);
    return { group, label, video_, ai, button, name };
  });
  const groups = ["Add", "Change", "Create", ""].map((g) => ({ head: el(g ? "strong" : "hr", { textContent: g }), items: items.filter((i) => i.group === g) }));
  for (const g of groups) menu.append(g.head, ...g.items.map((i) => i.button));
  document.body.append(menu);
  function open(yes) {
    menu.hidden = !yes;
    attach.setAttribute("aria-expanded", yes);
    if (!yes) return;
    // Only what will work right now is offered.
    for (const i of items) {
      i.name.textContent = i.label();
      i.button.hidden = (i.video_ && !isVideo()) || (i.ai && !info?.ready);
    }
    for (const g of groups) g.head.hidden = g.items.every((i) => i.button.hidden);
    const r = attach.getBoundingClientRect(), h = menu.offsetHeight;
    // Above the button where there is room, and always fully on screen.
    Object.assign(menu.style, { left: `${r.left}px`, top: `${Math.max(8, Math.min(innerHeight - h - 8, r.top - h - 6))}px` });
  }
  attach.onclick = () => open(menu.hidden);
  addEventListener("click", (e) => { if (e.target !== attach && !menu.contains(e.target)) open(false); });
  addEventListener("keydown", (e) => { if (e.key === "Escape") open(false); });

  // Each upload shows as a card inside the box, with a picture of it and a way to take it out.
  const previews = new Map();
  function card(f, label, remove) {
    const box = el("div", { className: "fileCard" });
    if (f) {
      if (!previews.has(f)) previews.set(f, URL.createObjectURL(f));
      if (kind(f) === "image") box.append(el("img", { src: previews.get(f), alt: "" }));
      else if (kind(f) === "video") box.append(el("video", { src: `${previews.get(f)}#t=0.1`, muted: true, preload: "metadata" }));
      else box.append(el("span", { textContent: "♪" }));
    }
    const x = el("button", { type: "button", textContent: "✕", onclick: () => { remove(); draw(); } });
    x.setAttribute("aria-label", `Remove ${label}`);
    box.append(el("small", { textContent: label, title: label }), x);
    return box;
  }
  function draw() {
    const cards = files.map((f) => card(f, f.name, () => files.splice(files.indexOf(f), 1)));
    if (opened) cards.unshift(card(opened, opened.name, () => {
      opened = null;
      [...document.querySelectorAll("button")].find((b) => b.textContent.includes("Remove file"))?.click();
    }));
    if (pin) cards.push(card(null, `Spot${pin.t === null ? "" : ` at ${pin.t.toFixed(1)} s`}`, () => (pin = null)));
    chips.replaceChildren(...cards);
  }
  // Once something is sent, or another file is chosen, the "opened" card has done its job.
  go.addEventListener("click", () => { if (opened) { opened = null; draw(); } }, true);
  $("file").addEventListener("change", () => { if (opened && $("file").files[0]?.name !== opened.name) { opened = null; draw(); } });

  // The photo an ad is built around: one attached beside the open file, or else the open photo.
  window.adProduct = () => files.find((f) => kind(f) === "image") ?? (file && !isVideo() ? file : null);
  window.adVideos = () => [...files.filter((f) => kind(f) === "video"), ...(file && isVideo() ? [file] : [])];
  window.adImages = () => [...(file && !isVideo() ? [file] : []), ...files.filter((f) => kind(f) === "image" && f !== file)];
  window.adPeople = () => files.filter((f) => kind(f) === "image");
  window.dropProduct = (f) => { files = files.filter((x) => x !== f); draw(); };

  function take(list) {
    for (const f of list) {
      // The main photo or video is checked by the editor itself, against the server's limit.
      const main = !loaded() && ["image", "video"].includes(kind(f)), max = kind(f) === "audio" ? 20e6 : main ? 200e6 : 30e6;
      if (!main && f.size > max) { note.textContent = `${f.name} is over ${max / 1e6} MB.`; continue; }
      // The first photo or video becomes the thing being edited.
      if (main) {
        const dt = new DataTransfer();
        dt.items.add(f);
        $("file").files = dt.files;
        $("file").dispatchEvent(new Event("change"));
        opened = f;
      } else files.push(f);
    }
    draw();
  }
  picker.onchange = () => {
    take([...picker.files]);
    // Music or a voiceover: the sentence is written ready, to send or add to.
    if (picker.files.length && asks && !input.value.trim()) input.value = asks;
    picker.value = "";
    asks = "";
  };

  // Files can also be dragged onto the prompt box, or pasted into it.
  const box = input.closest(".ask") ?? input.parentElement;
  const receive = (e, list) => {
    if (!list?.length) return;
    e.preventDefault();
    e.stopPropagation();
    const fits = [...list].filter((f) => every.split(",").some((type) => (type.endsWith("/*") ? f.type.startsWith(type.slice(0, -1)) : f.type === type)));
    take(fits);
    if (fits.length < list.length) note.textContent = "Only photos (PNG, JPEG, WebP), videos (MP4, WebM, MOV) and audio can be attached.";
  };
  box.addEventListener("dragover", (e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); e.stopPropagation(); } });
  box.addEventListener("drop", (e) => receive(e, e.dataTransfer.files));
  input.addEventListener("paste", (e) => receive(e, e.clipboardData.files));

  // While pinning, a cover over the picture catches one tap without moving any layer.
  spot.onclick = () => {
    const media = [$("stage"), video, $("pick"), $("photo")].find((m) => m.offsetHeight > 0);
    if (!media) return (note.textContent = "Open a photo or video first.");
    video.pause();
    const cover = el("div", { className: "pinCover", title: "Tap where you want it" });
    view.append(cover);
    cover.onclick = (e) => {
      let r = media.getBoundingClientRect();
      // A video keeps its shape inside its box, so there can be empty bars to leave out.
      if (media === video && video.videoWidth) {
        const k = Math.min(r.width / video.videoWidth, r.height / video.videoHeight), width = video.videoWidth * k, height = video.videoHeight * k;
        r = { left: r.left + (r.width - width) / 2, top: r.top + (r.height - height) / 2, width, height };
      }
      const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      cover.remove();
      if (x < 0 || x > 1 || y < 0 || y > 1) return (note.textContent = "Tap on the picture itself.");
      pin = { x, y, t: isVideo() ? video.currentTime : null };
      draw();
      input.focus();
    };
  };

  const read = (f) => new Promise((done) => { const r = new FileReader(); r.onload = () => done(r.result); r.readAsDataURL(f); });
  const give = (id, f) => { const dt = new DataTransfer(); dt.items.add(f); $(id).files = dt.files; $(id).dispatchEvent(new Event("change")); };

  let joined = false;
  async function place(words, sentence) {
    const t = sentence.toLowerCase(), at = pin ?? { x: 0.5, y: 0.5, t: null };
    const from = /\bfrom (here|this (point|moment|frame))\b/.test(t) ? at.t : null;
    const done = [];
    let y = at.y;
    // With no spot tapped, new items go to clear space instead of on top of earlier words.
    if (!pin) {
      const H = $("stage").height, taken = (v) => layers.timeline.layers().some((l) => !l.area && l.visible && Math.abs(l.y / H - v) < 0.12);
      y = [0.5, 0.68, 0.32, 0.82, 0.18].find((v) => !taken(v)) ?? y;
    }
    for (const f of files.filter((f) => kind(f) === "image")) {
      const layer = await layers.place({ src: await read(f), name: f.name, x: at.x, y, start: from });
      y = layer.bottom + 0.07;
      done.push(f.name);
    }
    for (const [i, text] of words.entries()) {
      const layer = await layers.place({ text, x: at.x, y: /\babove\b/.test(t) && done.length ? at.y - 0.2 - i * 0.1 : y, start: from });
      y = layer.bottom + 0.05;
      done.push(`“${text}”`);
    }
    for (const f of files.filter((f) => kind(f) === "video")) {
      if (!isVideo()) throw new Error("A video can only be added to a video. Remove the photo first.");
      note.textContent = `Adding ${f.name}…`;
      const data = async (x) => (await read(x)).split(",")[1];
      // On top of the video while it plays, unless the words ask for it to come after.
      const after = /\b(join|append|at the end|to the end|after (the|this|my) (video|clip))\b/.test(t);
      const number = (re) => (re.test(t) ? Number(t.match(re)[1]) : undefined);
      const begin = number(/\b(?:at|from|after) (\d+(?:\.\d+)?) ?s/) ?? from ?? 0, end = number(/\b(?:to|until) (\d+(?:\.\d+)?) ?s/);
      const full = /\bfull[ -]?screen\b|\bcover\b/.test(t);
      const top = { start: begin, length: number(/\bfor (\d+(?:\.\d+)?) ?s/) ?? (end > begin ? end - begin : undefined), full,
        width: /\bsmall\b/.test(t) ? 0.25 : /\b(big|large)\b/.test(t) ? 0.6 : 0.4, mute: /\b(mute|no sound|without (the |its )?sound)\b/.test(t),
        x: pin?.x ?? (/\bleft\b/.test(t) ? 0.24 : /\b(middle|cent(er|re))\b/.test(t) ? 0.5 : 0.76),
        y: pin?.y ?? (/\bbottom\b/.test(t) ? 0.78 : /\b(middle|cent(er|re))\b/.test(t) ? 0.5 : 0.22) };
      if (after) {
        show(await api("/api/studio/append", { video: await data(file), clip: await data(f) }), "video");
        const keep = [...$("result").querySelectorAll("button")].find((b) => b.textContent === "Keep and continue editing");
        await keep?.onclick();
        joined = true;
      } else await layers.addVideo({ src: await read(f), name: f.name, ...top, fill: full, width: full ? 1 : top.width, x: full ? 0.5 : top.x, y: full ? 0.5 : top.y });
      done.push(`${f.name} ${after ? "at the end" : "on top of your video"}`);
    }
    const sound = files.find((f) => kind(f) === "audio");
    if (sound) {
      if (!isVideo()) throw new Error("Sound needs a video.");
      const voice = /\bvoice ?over|\bnarration\b|\bmy voice\b/.test(t);
      const quiet = /\b(quiet|quietly|soft|softly|low)\b/.test(t);
      await layers.addAudio({ src: await read(sound), name: sound.name, start: voice ? at.t ?? 0 : 0, volume: voice ? 100 : quiet ? 15 : 35, fadeOut: voice ? 0 : 1 });
      done.push(`${sound.name} as ${voice ? "voiceover" : "music"}`);
    }
    return done;
  }

  // Runs before the planner. Files and quoted words are placed exactly, without AI and for free.
  go.addEventListener("click", async (e) => {
    let sentence = input.value.trim();
    if (moveHere(sentence)) return e.stopImmediatePropagation();
    if (window.logoSwap?.(sentence, files, pin, () => { files.length = 0; pin = null; chips.replaceChildren(); input.value = ""; })) return e.stopImmediatePropagation();
    // Sent with nothing between the quotes: ask for the words and leave the cursor there.
    if (/^add ["“]\s*["”]$/i.test(sentence)) {
      e.stopImmediatePropagation();
      note.textContent = "Type your words between the quotes, then press Do it.";
      input.focus();
      input.setSelectionRange(5, 5);
      return;
    }
    // An ad around the attached photo goes to the planner, which keeps the photo for the product.
    if (window.adReference?.wants(sentence) || window.adPrompt?.read(sentence) || (window.adPrompt?.people(sentence) && files.some((f) => kind(f) === "image"))) return;
    const answer = asked !== null && /^(as )?(background )?(music|voice ?over)$/i.test(sentence);
    if (answer) sentence = `${asked} ${sentence}`.trim();
    asked = null;
    question.replaceChildren();
    if (/^undo( that| it| the last (thing|change|step))?$/i.test(sentence) && window.undoMessage()) {
      input.value = "";
      return e.stopImmediatePropagation();
    }
    const words = [...sentence.matchAll(/["“]([^"”]{1,80})["”]/g)].map((m) => m[1]);
    // Without the AI planner, a plain “add "words"” is still carried out here.
    const offline = !info?.ready && /^(please )?(add|put|write)\b/i.test(sentence);
    // Words alone, as the menu writes them, never need the AI.
    const plain = /^add ["“][^"“”]+["”]$/i.test(sentence);
    const direct = files.length || (words.length && (pin || offline || plain));
    if (!direct) {
      // Anything else goes to the planner; a new layer it makes is moved to the pinned spot.
      if (pin && sentence) watching = { at: pin, had: new Set(layers.timeline.layers().map((l) => l.id)) };
      return;
    }
    e.stopImmediatePropagation();
    const unquoted = sentence.replace(/["“][^"”]*["”]/g, "");
    if (files.some((f) => kind(f) === "audio") && !/music|song|track|jingle|background|quiet|soft|voice|narrat/i.test(unquoted)) {
      asked = sentence;
      input.value = "";
      question.replaceChildren(...["Music", "Voiceover"].map((label) => el("button", { type: "button", textContent: label, onclick: () => { input.value = label.toLowerCase(); go.click(); } })));
      note.textContent = "Is that sound music or a voiceover?";
      return;
    }
    // Parts that change the picture itself go on to the planner once the files are placed.
    const change = /\b(remove|erase|replace|crop|trim|square|vertical|captions?|brighter|darker|speed|mute)\b/i;
    // "mute" said about an added video means that video, not the main one.
    const others = files.some((f) => kind(f) === "video") ? sentence.replace(/\b(mute|no sound|without (the |its )?sound)\b[^,.]*/gi, "") : sentence;
    const rest = others.split(/(?:,|;|\.\s|\band\b|\bthen\b)(?=(?:[^"“”]*["“][^"“”]*["”])*[^"“”]*$)/i).map((p) => p.trim()).filter((p) => change.test(p.replace(/["“][^"”]*["”]/g, ""))).join(", then ");
    // An instruction that doesn't ask to add the files is not guessed at: pasting them on top could be wrong.
    const adds = /\b(add|put|place|insert|include|overlay|overlap|on top|cover|full ?screen|picture in picture|play|join|append|music|song|track|jingle|voice ?over|narration|voice)\b/i;
    if (files.length && unquoted.trim() && !words.length && !pin && !adds.test(unquoted)) {
      question.replaceChildren(el("button", { type: "button", textContent: "Add to my project", onclick: () => { input.value = ""; go.click(); } }));
      note.textContent = "I can't do that with attached files yet. I can add them to your project.";
      return;
    }
    note.textContent = "Adding…";
    try {
      if (!loaded()) throw new Error("Attach a photo or video first.");
      const before = layers.timeline.layers().length, sound = files.some((f) => (kind(f) === "video" && /\b(join|append|at the end|to the end|after (the|this|my) (video|clip))\b/i.test(unquoted)));
      const done = await place(words, unquoted);
      last = { file, state: state(), sound, layers: layers.timeline.layers().length - before };
      note.textContent = `Done: added ${done.join(", ")}.`;
      files = [];
      pin = null;
      input.value = "";
      if (rest) setTimeout(() => { input.value = rest; go.click(); });
    } catch (err) { note.textContent = err.message; }
    draw();
  }, true);

  new MutationObserver(() => {
    if (!watching || !note.textContent.startsWith("Done")) return;
    const fresh = layers.timeline.layers().filter((l) => !watching.had.has(l.id) && !l.area);
    for (const l of fresh) Object.assign(l, { x: watching.at.x * $("stage").width, y: watching.at.y * $("stage").height });
    if (fresh.length) { layers.timeline.commit(); pin = null; draw(); }
    watching = null;
  }).observe(note, { childList: true, characterData: true, subtree: true });
})();
