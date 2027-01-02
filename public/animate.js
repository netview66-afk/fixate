// Keyframes: each holds a layer's whole pose at one moment; `ease` shapes the move towards it.
(() => {
  const PROPS = ["x", "y", "w", "rotation", "opacity"];
  const EASE = { linear: (k) => k, smooth: (k) => k * k * (3 - 2 * k), inout: (k) => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2), in: (k) => k * k, out: (k) => k * (2 - k),
    overshoot: (k) => 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2,
    bounce: (k) => {
      const [a, b] = k < 1 / 2.75 ? [0, 0] : k < 2 / 2.75 ? [1.5, 0.75] : k < 2.5 / 2.75 ? [2.25, 0.9375] : [2.625, 0.984375];
      return 7.5625 * (k - a / 2.75) ** 2 + b;
    } };
  const r = (v) => Math.round(v * 100) / 100;
  const pose = (l) => Object.fromEntries(PROPS.map((p) => [p, l[p]]));

  function sample(l, t) {
    const keys = l.keys;
    if (!keys?.length) return pose(l);
    const i = keys.findIndex((k) => k.t >= t);
    if (i === 0) return pose(keys[0]);
    if (i < 0) return pose(keys.at(-1));
    const a = keys[i - 1], b = keys[i], n = (EASE[b.ease] ?? EASE.smooth)((t - a.t) / (b.t - a.t));
    const out = Object.fromEntries(PROPS.map((p) => [p, r(a[p] + (b[p] - a[p]) * n)]));
    // Overshoot goes past the target, so keep these two inside what can be drawn.
    out.opacity = Math.min(100, Math.max(0, out.opacity));
    out.w = Math.max(1, out.w);
    return out;
  }

  // Returns a new list with the pose added at t, replacing any keyframe within a frame of it.
  function setKey(keys = [], t, values, ease = "smooth") {
    return [...keys.filter((k) => Math.abs(k.t - t) > 0.04), { t: r(t), ...pose(values), ease }].sort((a, b) => a.t - b.t);
  }

  const SPOT = { left: 0.15, right: 0.85, top: 0.15, bottom: 0.85 };
  // One step such as "slide it to the top left over 2s". Returns the pose changes, or null.
  function step(text, now, W, H) {
    let m;
    if ((m = text.match(/^fade(?: .+?)? (in|out)$/))) return m[1] === "in" ? { from: { opacity: 0 }, to: { opacity: now.opacity || 100 } } : { to: { opacity: 0 } };
    if ((m = text.match(/^(?:slide|glide|move)(?: .+?)? to(?: the)? (?:(top|bottom) ?)?(left|right|top|bottom|cent(?:er|re)|middle)?(?: ?corner| side)?$/)) && (m[1] || m[2])) {
      const to = {};
      for (const word of [m[1], m[2]]) {
        if (word === "left" || word === "right") to.x = SPOT[word] * W;
        else if (word === "top" || word === "bottom") to.y = SPOT[word] * H;
        else if (word) Object.assign(to, { x: W / 2, y: H / 2 });
      }
      return { to };
    }
    if (/^pop(?: .+?)? in$/.test(text)) return { from: { opacity: 0, w: now.w * 0.6 }, to: { opacity: now.opacity || 100, w: now.w }, ease: "overshoot" };
    if (/^(?:grow|zoom(?: .+?)? in)\b/.test(text)) return { to: { w: now.w * 1.5 } };
    if (/^(?:shrink|zoom(?: .+?)? out)\b/.test(text)) return { to: { w: now.w / 1.5 } };
    if (/^(?:spin|rotate)(?: it| .+?)?(?: once)?$/.test(text) && !/\d/.test(text)) return { to: { rotation: now.rotation >= 0 ? now.rotation - 360 : now.rotation + 360 } };
    return null;
  }

  // "fade the logo in, then slide it to the top right over 2s": steps run one after another.
  function animate(sentence, layer, at, W, H, limit = 14400) {
    const steps = String(sentence).toLowerCase().trim().replace(/[.!]+$/, "").split(/\s*,?\s*(?:and )?\bthen\b\s*/);
    let keys = layer.keys ?? [], t = at, now = sample(layer, at);
    for (let text of steps) {
      let secs = 1, ease;
      text = text.replace(/\s+with (?:a |an )?(bounce|overshoot)\b/, (_, e) => ((ease = e), ""));
      text = text.replace(/\s+(?:over|for|in) (\d+(?:\.\d+)?) ?s(?:ec(?:ond)?s?)?$/, (_, n) => ((secs = Number(n)), ""));
      const s = step(text, now, W, H), end = Math.min(limit, t + secs);
      if (!s || end <= t) return null;
      keys = setKey(keys, t, { ...now, ...s.from }, keys.find((k) => Math.abs(k.t - t) <= 0.04)?.ease);
      now = { ...now, ...s.to };
      keys = setKey(keys, end, now, ease ?? s.ease ?? (/spin|rotate/.test(text) ? "linear" : "smooth"));
      t = end;
    }
    return keys;
  }

  globalThis.animation = { sample, setKey, animate };
})();
