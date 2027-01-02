// Layer logic with no page code in it, so it can be tested: typed commands, undo, and background removal.
(() => {
  const round = (v) => Math.round(v * 10) / 10;
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  // Keeps every number sensible, whatever was typed.
  function tidy(l, W, H) {
    const n = (v, lo, hi, d) => (v !== "" && v !== null && Number.isFinite(Number(v)) ? round(clamp(Number(v), lo, hi)) : d);
    l.x = n(l.x, -W, 2 * W, W / 2);
    l.y = n(l.y, -H, 2 * H, H / 2);
    l.w = n(l.w, 4, 4 * W, W / 4);
    l.rotation = n(l.rotation, -360, 360, 0);
    l.opacity = n(l.opacity, 0, 100, 100);
    l.toX = l.toX === null ? null : n(l.toX, -W, 2 * W, null);
    l.toY = l.toY === null ? null : n(l.toY, -H, 2 * H, null);
    l.start = n(l.start, 0, 14400, 0);
    l.end = n(l.end, 0, 14400, 14400);
    return l;
  }

  // Where a layer is at a moment in the video: it glides from its start to its end position.
  function at(l, t) {
    const k = l.end > l.start ? clamp((t - l.start) / (l.end - l.start), 0, 1) : 0;
    return { x: l.x + ((l.toX ?? l.x) - l.x) * k, y: l.y + ((l.toY ?? l.y) - l.y) * k };
  }

  function history(limit = 100) {
    let past = [], future = [], now = "[]";
    return {
      reset(layers) { past = []; future = []; now = JSON.stringify(layers); },
      commit(layers) {
        const next = JSON.stringify(layers);
        if (next === now) return false;
        past.push(now);
        if (past.length > limit) past.shift();
        now = next;
        future = [];
        return true;
      },
      undo() { if (!past.length) return null; future.push(now); now = past.pop(); return JSON.parse(now); },
      redo() { if (!future.length) return null; past.push(now); now = future.pop(); return JSON.parse(now); },
      get canUndo() { return past.length > 0; },
      get size() { return past.length; },
      get canRedo() { return future.length > 0; },
    };
  }

  // Finds the layer a phrase such as "the plant" means. Top layers win nothing: two matches are ambiguous.
  function find(phrase, layers, selected) {
    const asked = phrase.replace(/["“”‘’']/g, " ");
    let words = asked.replace(/\b(the|a|an|my|that|this|layer)\b/g, " ").trim().split(/\s+/).filter(Boolean);
    // "text", "words" or "title" mean the text layer. 'text "sale"' means the one that says sale.
    const generic = /^(text|texts|words|wording|title|headline|caption|heading)$/;
    if (words.length && words.every((w) => generic.test(w))) {
      const typed = layers.filter((l) => l.words);
      return typed.find((l) => l.id === selected) ?? (typed.length > 1 ? "many" : typed[0] ?? null);
    }
    words = words.filter((w) => !generic.test(w));
    if (!words.length || words.join(" ") === "it") return layers.find((l) => l.id === selected) ?? null;
    const plain = (l) => l.name.toLowerCase().replace(/["“”‘’']/g, " ").split(/\s+/).filter((w) => w && !/^(the|a|an|my|that|this|layer)$/.test(w));
    const exact = layers.filter((l) => plain(l).join(" ") === words.join(" "));
    const hits = exact.length ? exact : layers.filter((l) => words.every((w) => plain(l).includes(w)));
    if (hits.length < 2) return hits[0] ?? null;
    return hits.find((l) => l.id === selected) ?? "many";
  }

  const AMOUNT = "(a tiny bit|a little bit|a bit|a little|slightly|much|a lot|way)";
  const NUM = "(-?\\d+(?:\\.\\d+)?)";
  const small = (a) => a && !/much|lot|way/.test(a);
  const big = (a) => a && /much|lot|way/.test(a);
  const SPOT = { left: ["x", 0.18], right: ["x", 0.82], top: ["y", 0.18], bottom: ["y", 0.82] };

  // Reads one whole command. Returns null when it is not about a layer, so it can go to the AI instead.
  function command(text, layers, selected, W, H) {
    const t = String(text).toLowerCase().trim().replace(/[.!]+$/, "").replace(/^(please |can you )/, "").replace(/\s+/g, " ");
    // "A bit smaller" or "higher please" means the selected layer.
    const bare = t.replace(/,? please$/, "").match(/^((?:a (?:little )?bit|a little|slightly|much) )?(bigger|larger|smaller|higher|lower|left|right)$/);
    if (bare) return command(`${/er$/.test(bare[2]) && !/higher|lower/.test(bare[2]) ? "make it" : "move it"} ${bare[1] ?? ""}${bare[2]}`, layers, selected, W, H);
    let m, target, action;
    const resize = (factor) => (l) => ({ w: l.w * factor });
    const move = (dir, dist) => (l) => {
      const axis = /left|right/.test(dir) ? "x" : "y", d = /left|up|higher/.test(dir) ? -dist : dist;
      const to = axis === "x" ? "toX" : "toY";
      return { [axis]: l[axis] + d, [to]: l[to] === null ? null : l[to] + d };
    };
    if ((m = t.match(new RegExp(`^(?:make |resize )(.+?) (?:${AMOUNT} |${NUM} ?(?:%|percent) )?(bigger|larger|smaller)$`)))) {
      const [, who, amount, pct, way] = m, down = way === "smaller";
      const factor = pct ? 1 + (down ? -1 : 1) * Number(pct) / 100 : small(amount) ? (down ? 0.9 : 1.1) : big(amount) ? (down ? 0.6 : 1.6) : down ? 0.8 : 1.25;
      target = who;
      action = resize(Math.max(0.05, factor));
    } else if ((m = t.match(/^(?:move|put) (.+?) (?:to|at|in) (?:the )?(?:(top|bottom)[ -]?)?(left|right|top|bottom|middle|center|centre)(?: corner| side| part| area| edge)?(?: of (?:the |this |my )?(?:content|picture|photo|image|video|screen|ad|frame|design))?$/))) {
      target = m[1];
      // "to the top" keeps the sideways place; "to the middle" centres both ways.
      const spot = /middle|cent/.test(m[3]) ? { x: 0.5, y: 0.5 } : {};
      for (const w of [m[2], m[3]]) if (w in SPOT) spot[SPOT[w][0]] = SPOT[w][1];
      action = (l) => ({ x: "x" in spot ? spot.x * W : l.x, y: "y" in spot ? spot.y * H : l.y, toX: null, toY: null });
    } else if ((m = t.match(new RegExp(`^(?:move|nudge|shift) (.+?) (?:${AMOUNT} |${NUM} ?(?:px|pixels?) )?(?:to the )?(left|right|up|down|higher|lower)(?: by ${NUM} ?(?:px|pixels?)?)?$`)))) {
      const [, who, amount, px, dir, by] = m, side = /left|right/.test(dir) ? W : H;
      target = who;
      action = move(dir, Number(px ?? by ?? side * (small(amount) ? 0.02 : big(amount) ? 0.15 : 0.05)));
    } else if ((m = t.match(new RegExp(`^(?:move|put|set) (.+?) (?:to|at) x ?=? ?${NUM},? (?:and )?y ?=? ?${NUM}$`)))) {
      target = m[1];
      action = () => ({ x: Number(m[2]), y: Number(m[3]), toX: null, toY: null });
    } else if ((m = t.match(new RegExp(`^rotate (.+?) (?:by )?${NUM}(?: ?degrees?| ?°)?$`)))) {
      target = m[1];
      action = (l) => ({ rotation: (l.rotation + Number(m[2])) % 360 });
    } else if ((m = t.match(new RegExp(`^(?:set )?(.+?) opacity (?:to )?${NUM} ?%?$`)))) {
      target = m[1];
      action = () => ({ opacity: Number(m[2]) });
    } else if ((m = t.match(/^(hide|show|delete|remove|duplicate|copy|flip) (.+)$/))) {
      target = m[2];
      action = { hide: () => ({ visible: false }), show: () => ({ visible: true }), flip: (l) => ({ flip: !l.flip }),
        delete: "delete", remove: "delete", duplicate: "duplicate", copy: "duplicate" }[m[1]];
    } else if ((m = t.match(/^(?:bring|move|send|put) (.+?) (?:to )?(?:the )?(front|back|forward|backward)$/))) {
      target = m[1];
      action = m[2];
    } else return null;
    const layer = find(target, layers, selected);
    if (!layer) return null;
    if (layer === "many") return { error: "More than one layer has that name. Tap the one you mean, then try again." };
    return { id: layer.id, name: layer.name, action: typeof action === "string" ? action : "change", changes: typeof action === "function" ? action(layer) : undefined };
  }

  // Turns the flat backdrop behind a generated item transparent. Changes `data` (RGBA) in place.
  // Returns null, leaving the picture alone, when the border is not one flat colour.
  function keyOut(data, W, H, tolerance = 90) {
    const border = [];
    for (let x = 0; x < W; x++) border.push(x, (H - 1) * W + x);
    for (let y = 1; y < H - 1; y++) border.push(y * W, y * W + W - 1);
    const key = [0, 1, 2].map((k) => border.map((p) => data[p * 4 + k]).sort((a, b) => a - b)[border.length >> 1]);
    const dist = (p) => Math.hypot(data[p * 4] - key[0], data[p * 4 + 1] - key[1], data[p * 4 + 2] - key[2]);
    if (border.filter((p) => dist(p) < tolerance).length < border.length * 0.7) return null;

    const gone = new Uint8Array(W * H), queue = [];
    const drop = (p) => { if (!gone[p] && dist(p) < tolerance) { gone[p] = 1; queue.push(p); } };
    border.forEach(drop);
    const around = (p, fn) => {
      if (p % W) fn(p - 1);
      if (p % W < W - 1) fn(p + 1);
      if (p >= W) fn(p - W);
      if (p < W * (H - 1)) fn(p + W);
    };
    while (queue.length) around(queue.pop(), drop);
    // Gaps enclosed by the item (between leaves, inside handles) only go if they match closely.
    for (let p = 0; p < W * H; p++) if (!gone[p] && dist(p) < tolerance * 0.5) gone[p] = 1;

    // Soften the rim and take the backdrop's tint out of it.
    const high = key.map((v) => v > 150), low = [0, 1, 2].filter((k) => !high[k]);
    const rim = [];
    for (let p = 0; p < W * H; p++) {
      if (gone[p]) continue;
      let edge = false;
      around(p, (q) => (edge ||= gone[q] === 1));
      if (edge) rim.push([p, clamp((dist(p) - tolerance * 0.5) / (tolerance * 1.3), 0.15, 1)]);
    }
    for (const [p, alpha] of rim) {
      const i = p * 4;
      if (low.length && low.length < 3) {
        const limit = Math.max(...low.map((k) => data[i + k]));
        const spill = Math.min(...[0, 1, 2].filter((k) => high[k]).map((k) => data[i + k])) - limit;
        if (spill > 0) for (const k of [0, 1, 2]) if (high[k]) data[i + k] -= spill;
      }
      data[i + 3] = Math.round(data[i + 3] * alpha);
    }

    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let p = 0; p < W * H; p++) {
      if (gone[p]) data[p * 4 + 3] = 0;
      if (data[p * 4 + 3] < 8) continue;
      const x = p % W, y = (p / W) | 0;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }

  globalThis.layerCore = { round, tidy, at, history, find, command, keyOut };
})();
