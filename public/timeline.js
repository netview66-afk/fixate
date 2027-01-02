// Timeline: drag a bar to move a layer in time, pull its ends to trim it, drag a diamond to retime a keyframe.
(() => {
  const r = (v) => Math.round(v * 100) / 100;
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  // Returns the new timing for one drag. `from` is the layer as the drag began, so nothing drifts.
  function retime(from, part, delta, length) {
    const keys = from.keys ?? [], end = Math.min(from.end, length);
    // A video layer can't show more footage than it has. Trimming its front also starts later in that footage.
    const skip = from.skip ?? 0, speed = from.speed || 1, media = (from.video || from.audio) && !from.freeze;
    // Backwards footage runs from the far end: trimming the end of the bar is what moves through it.
    if (media && from.reverse && part === "start") return { start: r(clamp(from.start + delta, from.clip ? Math.max(0, end - (from.clip - skip) / speed) : 0, end - 0.1)) };
    if (media && from.reverse && part === "end") {
      const to = r(clamp(end + delta, from.start + 0.1, Math.min(length, end + skip / speed)));
      return { end: to, skip: r(Math.max(0, skip - (to - end) * speed)) };
    }
    if (part === "start") {
      const start = r(clamp(from.start + delta, media ? Math.max(0, from.start - skip / speed) : 0, end - 0.1));
      return { start, ...(media && { skip: r(Math.max(0, skip + (start - from.start) * speed)) }) };
    }
    if (part === "end") return { end: r(clamp(end + delta, from.start + 0.1, media && from.clip ? Math.min(length, from.start + (from.clip - skip) / speed) : length)) };
    if (part === "bar") { // the keyframes travel with the bar
      const d = clamp(delta, -Math.min(from.start, keys[0]?.t ?? from.start), length - Math.max(end, keys.at(-1)?.t ?? end));
      return { start: r(from.start + d), end: r(end + d), ...(keys.length && { keys: keys.map((k) => ({ ...k, t: r(k.t + d) })) }) };
    }
    // One keyframe stays between its neighbours, so they never swap places.
    const i = part, lo = i ? keys[i - 1].t + 0.05 : 0, hi = i < keys.length - 1 ? keys[i + 1].t - 0.05 : length;
    return { keys: keys.map((k, n) => (n === i ? { ...k, t: r(clamp(k.t + delta, lo, hi)) } : k)) };
  }
  // A dragged edge sticks to the playhead, the ends of the video and other layers' edges when it comes close.
  function snap(edges, delta, marks, reach) {
    let best = reach, moved = delta;
    for (const edge of edges) for (const mark of marks) {
      const gap = Math.abs(edge + delta - mark);
      if (gap < best) { best = gap; moved = mark - edge; }
    }
    return moved;
  }
  globalThis.timelineMath = { retime, snap };
  if (!globalThis.document) return;

  const video = $("video"), box = $("timeline"), seek = $("tseek"), rows = $("rows");
  const length = () => Math.min(14400, video.duration || 14400);
  const percent = (t) => `${(clamp(t, 0, length()) / length()) * 100}%`;
  const el = (tag, props) => Object.assign(document.createElement(tag), props);
  let dragging = false, renaming = false;

  // Several layers at once. `several` holds their ids; it includes the one whose settings are showing.
  const several = new Set();
  let picking = false; // touch screens have no Ctrl key, so the menu starts a mode where each tap adds or removes
  const chosen = () => layers.timeline.layers().filter((l) => several.has(l.id));
  const clear = () => { several.clear(); picking = false; };
  function pick(layer, e) {
    if (globalThis.longPressed) return; // lifting the finger after a long press is not a tap
    const current = layers.timeline.selected(), list = layers.timeline.layers();
    if (!e.ctrlKey && !e.metaKey && !e.shiftKey && !picking) { clear(); return layers.timeline.select(layer.id); }
    if (!several.size && current) several.add(current);
    let next = layer.id;
    if (e.shiftKey) {
      const [a, b] = [list.findIndex((l) => l.id === current), list.indexOf(layer)].sort((x, y) => x - y);
      for (const l of list.slice(Math.max(0, a), b + 1)) several.add(l.id);
    } else if (several.has(layer.id) && several.size > 1) {
      several.delete(layer.id);
      next = [...several].at(-1);
    } else several.add(layer.id);
    layers.timeline.select(next);
  }
  // One change to all of them, undone with one press.
  function together(action) {
    const list = layers.timeline.layers(), open = chosen().filter((l) => !l.locked);
    if (action === "hide") { const show = chosen().every((l) => !l.visible); for (const l of chosen()) l.visible = show; }
    if (action === "lock") { const lock = !chosen().every((l) => l.locked); for (const l of chosen()) l.locked = lock; }
    if (action === "delete") for (const l of open) { list.splice(list.indexOf(l), 1); several.delete(l.id); }
    if (action === "duplicate") {
      const copies = chosen().map((l) => ({ ...structuredClone(l), id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`, locked: false }));
      list.push(...copies);
      several.clear();
      for (const c of copies) several.add(c.id);
    }
    const next = [...several].at(-1) ?? list.at(-1)?.id ?? null;
    if (several.size < 2) clear();
    layers.timeline.select(next);
    layers.timeline.commit();
    globalThis.drawTimeline();
  }
  globalThis.layerGroup = {
    size: () => several.size,
    chosen,
    together,
    start() { picking = true; several.add(layers.timeline.selected()); globalThis.drawTimeline(); },
    clear() { clear(); globalThis.drawTimeline(); },
  };
  addEventListener("keydown", (e) => {
    if (several.size < 2 || e.target.closest?.("input, textarea, select, [contenteditable]")) return;
    if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); e.stopImmediatePropagation(); together("delete"); }
    else if (e.key === "Escape") globalThis.layerGroup.clear();
  }, true);

  // Type a new name right in the row. Enter or clicking away keeps it, Escape drops it.
  function rename(id) {
    const layer = layers.timeline.layers().find((l) => String(l.id) === String(id));
    const name = rows.querySelector(`.line[data-id="${CSS.escape(String(id))}"] .who button:not(.layerIcon)`);
    if (!layer || !name || layer.locked || renaming) return;
    renaming = true;
    const field = el("input", { className: "rename", value: layer.name, maxLength: 40, ariaLabel: `New name for ${layer.name}` });
    const done = (save) => {
      if (!renaming) return;
      renaming = false;
      const text = field.value.trim();
      if (save && text && text !== layer.name) { layer.name = text; layers.timeline.commit(); }
      layers.timeline.select(layer.id);
      globalThis.drawTimeline();
    };
    field.onkeydown = (e) => {
      e.stopPropagation();
      if (e.key === "Enter" || e.key === "Escape") { e.preventDefault(); done(e.key === "Enter"); }
    };
    field.onblur = () => done(true);
    name.replaceWith(field);
    field.focus();
    field.select();
  }
  globalThis.renameLayer = rename;
  // The first click redraws the row, so a dblclick event never arrives. The click count still says it was the second.
  rows.addEventListener("click", (e) => {
    const who = e.target.closest(".who");
    if (e.detail === 2 && who && !e.target.closest(".layerIcon")) rename(who.parentElement.dataset.id);
  });

  const head = () => {
    seek.max = length();
    seek.value = video.currentTime;
    $("clock").textContent = `${video.currentTime.toFixed(1)} s`;
    for (const h of rows.querySelectorAll(".head")) h.style.left = percent(video.currentTime);
  };

  function row(layer) {
    const name = el("button", { type: "button", textContent: layer.name, onclick: (e) => pick(layer, e) });
    name.setAttribute("aria-pressed", layers.timeline.selected() === layer.id || several.has(layer.id));
    const track = el("div", { className: "track" });
    const part = (className, id, label) => {
      const b = el("button", { type: "button", className, ariaLabel: `${label}, ${layer.name}` });
      b.dataset.part = id;
      return b;
    };
    const bar = part("bar", "bar", "Move"), from = part("edge", "start", "Start"), to = part("edge", "end", "End");
    const dots = (layer.keys ?? []).map((k, i) => part("dot", i, `Keyframe ${i + 1}`));
    bar.textContent = layer.name;
    track.append(bar, from, to, ...dots, el("i", { className: "head" }));

    const place = () => {
      const end = Math.min(layer.end, length());
      bar.style.left = from.style.left = percent(layer.start);
      to.style.left = percent(end);
      bar.style.width = percent(end - layer.start);
      dots.forEach((d, i) => (d.style.left = percent(layer.keys[i].t)));
    };
    const change = (before, id, delta) => {
      const edges = { bar: [before.start, before.end], start: [before.start], end: [before.end] }[id];
      if (edges) delta = snap(edges, delta, [0, length(), video.currentTime, ...layers.timeline.layers().filter((o) => o.id !== layer.id).flatMap((o) => [o.start, o.end])], (6 / track.clientWidth) * length());
      Object.assign(layer, retime(before, id === "bar" || id === "start" || id === "end" ? id : Number(id), delta, length()));
      place();
      layers.timeline.redraw();
    };
    track.onpointerdown = (e) => {
      const id = e.target.dataset.part;
      if (id === undefined || e.button > 0) return; // the right button opens the menu instead
      const before = { ...layer }, x = e.clientX, per = length() / track.clientWidth;
      // Dragging the bar of one selected layer moves all of them, keeping the gaps between them.
      const group = id === "bar" && several.has(layer.id) ? chosen().filter((l) => !l.locked).map((l) => [l, { ...l }]) : null;
      dragging = true;
      track.setPointerCapture(e.pointerId);
      track.onpointermove = (m) => {
        const delta = Math.round((m.clientX - x) * per * 10) / 10;
        if (!group) return change(before, id, delta);
        const first = Math.min(...group.map(([, was]) => Math.min(was.start, was.keys?.[0]?.t ?? was.start)));
        const last = Math.max(...group.map(([, was]) => Math.max(Math.min(was.end, length()), was.keys?.at(-1)?.t ?? 0)));
        const d = clamp(delta, -first, length() - last);
        for (const [l, was] of group) {
          Object.assign(l, retime(was, "bar", d, length()));
          const bar = rows.querySelector(`.line[data-id="${CSS.escape(String(l.id))}"] .bar`);
          if (bar) bar.style.left = percent(l.start);
        }
        place();
        layers.timeline.redraw();
      };
      track.onpointerup = track.onpointercancel = () => {
        track.onpointermove = track.onpointerup = track.onpointercancel = null;
        dragging = false;
        layers.timeline.commit();
      };
    };
    track.onkeydown = (e) => {
      const id = e.target.dataset.part, step = { ArrowLeft: -0.1, ArrowRight: 0.1 }[e.key];
      if (id === undefined || !step) return;
      e.preventDefault();
      change({ ...layer }, id, step);
      layers.timeline.commit();
      rows.querySelector(`[aria-label="${CSS.escape(e.target.ariaLabel)}"]`)?.focus();
    };
    place();
    const line = el("div", { className: "line" });
    line.dataset.id = layer.id;
    // Picture, name, show or hide and lock sit beside each timing bar. Drag the picture or name to reorder.
    const source = !layer.words && layers.timeline.source(layer);
    const thumb = el("span", { className: "thumb", textContent: layer.words ? "T" : source ? "" : "◧" });
    if (source) thumb.style.backgroundImage = `url("${source}")`;
    name.dataset.kind = layer.words ? "Text" : layer.audio ? "Sound" : layer.video ? "Video" : layer.area ? "Selection" : "Picture";
    const toggle = (icon, verb, active, flip) => {
      const b = el("button", { type: "button", className: "layerIcon", title: verb, ariaLabel: `${verb} ${layer.name}`,
        onclick: () => { flip(); layers.timeline.commit(); } });
      b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg>`;
      b.classList.toggle("active", active);
      return b;
    };
    const open = '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>';
    const shackle = layer.locked ? "M8 11V8a4 4 0 0 1 8 0v3" : "M8 11V8a4 4 0 0 1 7.5-2";
    // Dragging to reorder is for a mouse. On a touch screen a long press opens the menu, which has the same moves.
    const label = el("div", { className: "who", draggable: matchMedia("(pointer: fine)").matches });
    label.append(thumb, name,
      toggle(layer.visible ? open : `${open}<path d="M4 4l16 16"/>`, layer.visible ? "Hide" : "Show", !layer.visible, () => (layer.visible = !layer.visible)),
      toggle(`<rect x="5" y="11" width="14" height="10" rx="2"/><path d="${shackle}"/>`, layer.locked ? "Unlock" : "Lock", Boolean(layer.locked), () => (layer.locked = !layer.locked)));
    line.classList.toggle("on", layers.timeline.selected() === layer.id || several.has(layer.id));
    line.classList.toggle("off", !layer.visible);
    label.ondragstart = (e) => e.dataTransfer.setData("text/layer", String(layer.id));
    line.ondragover = (e) => { if (e.dataTransfer.types.includes("text/layer")) { e.preventDefault(); line.classList.add("drop"); } };
    line.ondragleave = () => line.classList.remove("drop");
    line.ondrop = (e) => {
      e.preventDefault();
      line.classList.remove("drop");
      const list = layers.timeline.layers();
      const from = list.findIndex((l) => String(l.id) === e.dataTransfer.getData("text/layer")), to = list.indexOf(layer);
      if (from < 0 || from === to) return;
      list.splice(to, 0, ...list.splice(from, 1));
      layers.timeline.commit();
    };
    line.append(label, track);
    return line;
  }

  // Time marks above the rows. Press or drag on them to move the playhead.
  function ruler() {
    const all = length(), step = [0.5, 1, 2, 5, 10, 30, 60, 300, 900].find((s) => all / s <= 10 * Number($("tzoom").value)) ?? 1800;
    const track = el("div", { className: "track" });
    for (let t = 0; t < all - step / 4; t += step) {
      const mark = el("span", { textContent: t < 60 ? `${t}s` : `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}` });
      mark.style.left = percent(t);
      track.append(mark);
    }
    track.append(el("i", { className: "head" }));
    const go = (e) => {
      const box = track.getBoundingClientRect();
      video.pause();
      video.currentTime = clamp((e.clientX - box.left) / box.width, 0, 1) * length();
    };
    track.onpointerdown = (e) => { track.setPointerCapture(e.pointerId); go(e); track.onpointermove = go; };
    track.onpointerup = track.onpointercancel = () => (track.onpointermove = null);
    const line = el("div", { className: "line ruler" });
    line.append(el("div", { className: "who" }), track);
    return line;
  }

  // The action buttons show as icons. Their words, which change (Lock, Unlock), become the hover label.
  const actions = document.querySelector("#props .actions");
  const label = () => {
    for (const b of actions.children) if (b.title !== b.textContent) { b.title = b.textContent; b.ariaLabel = b.textContent; }
  };
  new MutationObserver(label).observe(actions, { childList: true, subtree: true, characterData: true });
  label();
  actions.classList.add("icons");

  let focused;
  // When the selection changes, bring its row and its settings into view.
  function reveal() {
    const id = layers.timeline.selected(), row = rows.querySelector("[aria-pressed=true]")?.closest(".line"), dock = box.parentElement;
    if (id === focused) return;
    focused = id;
    document.querySelector(".inspector").scrollTop = 0;
    if (!row) return;
    const a = row.getBoundingClientRect(), b = dock.getBoundingClientRect();
    if (a.top < b.top + 12) dock.scrollTop -= b.top + 12 - a.top;
    else if (a.bottom > b.bottom) dock.scrollTop += a.bottom - b.bottom;
  }

  $("tzoom").oninput = () => { rows.style.setProperty("--zoom", $("tzoom").value); globalThis.drawTimeline(); };

  globalThis.drawTimeline = () => {
    if (dragging || renaming) return;
    const list = layers.timeline.layers();
    box.classList.toggle("still", !isVideo()); // photos list their layers without time bars
    box.hidden = !list.length;
    // Picking a layer some other way, such as on the picture, ends the group.
    for (const id of [...several]) if (!list.some((l) => l.id === id)) several.delete(id);
    if (several.size && !several.has(layers.timeline.selected())) clear();
    let note = [];
    if (picking || several.size > 1) {
      const bar = el("div", { className: "groupBar" });
      bar.setAttribute("role", "status");
      bar.append(`${several.size} selected. ${picking ? "Tap more names, long-press one for actions." : "Right-click one for actions."}`,
        el("button", { type: "button", textContent: "Done", onclick: () => globalThis.layerGroup.clear() }));
      note = [bar];
    }
    rows.replaceChildren(...note, ...(isVideo() && list.length ? [ruler()] : []), ...[...list].reverse().map(row)); // top layer first
    head();
    reveal();
  };
  seek.oninput = () => { video.pause(); video.currentTime = Number(seek.value); };
  video.addEventListener("loadedmetadata", () => globalThis.drawTimeline());
  for (const name of ["timeupdate", "seeked"]) video.addEventListener(name, () => { head(); if (!dragging) layers.timeline.redraw(); });
  for (const name of ["loadedmetadata", "durationchange"]) video.addEventListener(name, drawTimeline);
  video.addEventListener("play", function tick() { head(); if (!video.paused) requestAnimationFrame(tick); });
})();
