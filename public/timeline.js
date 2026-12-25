// Timeline: drag a bar to move a layer in time, pull its ends to trim it, drag a diamond to retime a keyframe.
(() => {
  const r = (v) => Math.round(v * 100) / 100;
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  // Returns the new timing for one drag. `from` is the layer as the drag began, so nothing drifts.
  function retime(from, part, delta, length) {
    const keys = from.keys ?? [], end = Math.min(from.end, length);
    if (part === "start") return { start: r(clamp(from.start + delta, 0, end - 0.1)) };
    if (part === "end") return { end: r(clamp(end + delta, from.start + 0.1, length)) };
    if (part === "bar") { // the keyframes travel with the bar
      const d = clamp(delta, -Math.min(from.start, keys[0]?.t ?? from.start), length - Math.max(end, keys.at(-1)?.t ?? end));
      return { start: r(from.start + d), end: r(end + d), ...(keys.length && { keys: keys.map((k) => ({ ...k, t: r(k.t + d) })) }) };
    }
    // One keyframe stays between its neighbours, so they never swap places.
    const i = part, lo = i ? keys[i - 1].t + 0.05 : 0, hi = i < keys.length - 1 ? keys[i + 1].t - 0.05 : length;
    return { keys: keys.map((k, n) => (n === i ? { ...k, t: r(clamp(k.t + delta, lo, hi)) } : k)) };
  }
  globalThis.timelineMath = { retime };
  if (!globalThis.document) return;

  const video = $("video"), box = $("timeline"), seek = $("tseek"), rows = $("rows");
  const length = () => Math.min(14400, video.duration || 14400);
  const percent = (t) => `${(clamp(t, 0, length()) / length()) * 100}%`;
  const el = (tag, props) => Object.assign(document.createElement(tag), props);
  let dragging = false;

  const head = () => {
    seek.max = length();
    seek.value = video.currentTime;
    $("clock").textContent = `${video.currentTime.toFixed(1)} s`;
    for (const h of rows.querySelectorAll(".head")) h.style.left = percent(video.currentTime);
  };

  function row(layer) {
    const name = el("button", { type: "button", textContent: layer.name, onclick: () => layers.timeline.select(layer.id) });
    name.setAttribute("aria-pressed", layers.timeline.selected() === layer.id);
    const track = el("div", { className: "track" });
    const part = (className, id, label) => {
      const b = el("button", { type: "button", className, ariaLabel: `${label}, ${layer.name}` });
      b.dataset.part = id;
      return b;
    };
    const bar = part("bar", "bar", "Move"), from = part("edge", "start", "Start"), to = part("edge", "end", "End");
    const dots = (layer.keys ?? []).map((k, i) => part("dot", i, `Keyframe ${i + 1}`));
    track.append(bar, from, to, ...dots, el("i", { className: "head" }));

    const place = () => {
      const end = Math.min(layer.end, length());
      bar.style.left = from.style.left = percent(layer.start);
      to.style.left = percent(end);
      bar.style.width = percent(end - layer.start);
      dots.forEach((d, i) => (d.style.left = percent(layer.keys[i].t)));
    };
    const change = (before, id, delta) => {
      Object.assign(layer, retime(before, id === "bar" || id === "start" || id === "end" ? id : Number(id), delta, length()));
      place();
      layers.timeline.redraw();
    };
    track.onpointerdown = (e) => {
      const id = e.target.dataset.part;
      if (id === undefined) return;
      const before = { ...layer }, x = e.clientX, per = length() / track.clientWidth;
      dragging = true;
      track.setPointerCapture(e.pointerId);
      track.onpointermove = (m) => change(before, id, Math.round((m.clientX - x) * per * 10) / 10);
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
    line.append(name, track);
    return line;
  }

  globalThis.drawTimeline = () => {
    if (dragging) return;
    const list = isVideo() ? layers.timeline.layers() : [];
    box.hidden = !list.length;
    rows.replaceChildren(...[...list].reverse().map(row)); // top layer first
    head();
  };
  seek.oninput = () => { video.pause(); video.currentTime = Number(seek.value); };
  for (const name of ["timeupdate", "seeked"]) video.addEventListener(name, () => { head(); if (!dragging) layers.timeline.redraw(); });
  for (const name of ["loadedmetadata", "durationchange"]) video.addEventListener(name, drawTimeline);
  video.addEventListener("play", function tick() { head(); if (!video.paused) requestAnimationFrame(tick); });
})();
