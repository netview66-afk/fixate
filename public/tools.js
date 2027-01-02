// The manual tools, as steps. Each one selects the layer and uses the same control a person would,
// so locks, limits and undo behave exactly as they do by hand.
(() => {
  const TOOLS = {
    split: { press: "split", time: true, says: (v) => `Split at ${v}s` },
    freeze: { press: "freeze", time: true, says: (v) => `Freeze the frame at ${v}s` },
    reverse: { tick: "p_reverse", says: (v) => (v ? "Play backwards" : "Play forwards") },
    fill: { tick: "p_fill", says: (v) => (v ? "Fill the screen" : "Stop filling the screen") },
    speed: { set: "p_speed", range: [0.25, 4], says: (v) => `Speed ${v}×` },
    volume: { set: "p_volume", range: [0, 200], says: (v) => `Volume ${v}%` },
    fadeIn: { set: "p_fadeIn", range: [0, 30], says: (v) => `Fade in over ${v}s` },
    fadeOut: { set: "p_fadeOut", range: [0, 30], says: (v) => `Fade out over ${v}s` },
    start: { set: "p_start", range: [0, 14400], says: (v) => `Appear at ${v}s` },
    end: { set: "p_end", range: [0, 14400], says: (v) => `Leave at ${v}s` },
    cropLeft: { set: "p_cropL", range: [0, 90], says: (v) => `Crop ${v}% off the left` },
    cropRight: { set: "p_cropR", range: [0, 90], says: (v) => `Crop ${v}% off the right` },
    cropTop: { set: "p_cropT", range: [0, 90], says: (v) => `Crop ${v}% off the top` },
    cropBottom: { set: "p_cropB", range: [0, 90], says: (v) => `Crop ${v}% off the bottom` },
    transition: { set: "p_trans", one: ["none", "fade", "left", "up", "zoom"], says: (v) => `Transition: ${v}` },
    filter: { set: "p_look", one: ["normal", "vivid", "soft", "mono"], says: (v) => `Filter: ${v}` },
    blend: { set: "blend", one: ["source-over", "multiply", "screen", "overlay", "soft-light", "darken", "lighten"], says: (v) => `Blend: ${v}` },
  };

  // The value made safe, or null when this is not something the tool can do.
  function check(tool, value) {
    const t = TOOLS[tool];
    if (!t) return null;
    if (t.tick) return value !== false && value !== "off";
    if (t.one) return t.one.includes(value) ? value : null;
    const n = Number(value), [low, high] = t.range ?? [0, 14400];
    return value === "" || value == null || !Number.isFinite(n) ? null : Math.min(high, Math.max(low, n));
  }

  async function run(step) {
    const t = TOOLS[step.tool], value = check(step.tool, step.value);
    const note = (text) => { document.getElementById("note").textContent = text; return false; };
    const wanted = step.name.toLowerCase(), all = layers.timeline.layers();
    const layer = wanted === "it" ? layers.selectedLayer() && all.find((l) => l.id === layers.timeline.selected()) : all.find((l) => l.name.toLowerCase() === wanted);
    if (!t || value === null || !layer) return note(`There is no layer called “${step.name}” to do that to.`);
    layers.timeline.select(layer.id);
    if (t.time) {
      const video = document.getElementById("video");
      video.pause();
      if (Math.abs(video.currentTime - value) > 0.01) await new Promise((done) => { video.addEventListener("seeked", done, { once: true }); video.currentTime = value; });
    }
    const control = document.getElementById(t.press ?? t.tick ?? t.set);
    if (!control || control.disabled) return note(`${t.says(value)} is not possible on “${layer.name}”.`);
    if (t.press) control.click();
    else {
      if (t.tick) control.checked = value;
      else control.value = t.set === "p_trans" && value === "none" ? "" : value;
      control.onchange?.();
    }
    return true;
  }

  globalThis.tools = { TOOLS, check, run, says: (s) => `${TOOLS[s.tool].says(s.value)} — ${s.name}` };
})();
