// Reads placement words in the browser, so showing the outline is free.
(() => {
  const X = { left: 0.18, right: 0.82 }, Y = { top: 0.18, upper: 0.18, bottom: 0.82, lower: 0.82 };
  // A screen position must end the phrase, so "on the right shelf" or "top of the table" do not count.
  const END = "(?: corner| side)?(?=$|[.,!?]| of (?:the )?(?:picture|photo|image|frame|screen|video))";
  const V = "(top|upper|bottom|lower|middle|cent(?:er|re))", H = "(left|right)";
  const POSITIONS = [
    new RegExp(`\\b${V}[ -]${H}${END}`),
    new RegExp(`\\b(?:at|in|to) the (top|bottom|middle|cent(?:er|re))${END}`),
    new RegExp(`\\b(?:at|on|to) the ${H}${END}`),
  ];
  function position(text) {
    const t = String(text).toLowerCase().trim();
    for (const re of POSITIONS) {
      const m = t.match(re);
      if (!m) continue;
      const words = m.slice(1);
      return { x: X[words.find((w) => w in X)] ?? 0.5, y: Y[words.find((w) => w in Y)] ?? 0.5 };
    }
    return null;
  }

  const STEP = /^(?:(?:and )?(?:move|make|put|nudge|shift) (?:it )?)?(a (?:tiny |little )?bit |a little |slightly |much |a lot |way )?(?:more |further )?(?:to the )?(higher|lower|up|down|left|right|bigger|larger|smaller)$/;
  // Returns the changes for a follow-up such as "a bit higher and smaller", or null if it is a new request.
  function adjust(text) {
    const parts = String(text).toLowerCase().replace(/[.!]+$/, "").split(/,| and /).map((p) => p.trim()).filter(Boolean);
    const out = { dx: 0, dy: 0, scale: 1 };
    for (const part of parts) {
      const moved = /^(?:move|put) it\b/.test(part) && position(part);
      if (moved) { Object.assign(out, moved); continue; }
      const m = part.match(STEP);
      if (!m) return null;
      const amount = !m[1] ? 0.1 : /much|lot|way/.test(m[1]) ? 0.2 : 0.05, word = m[2];
      if (word === "higher" || word === "up") out.dy -= amount;
      else if (word === "lower" || word === "down") out.dy += amount;
      else if (word === "left") out.dx -= amount;
      else if (word === "right") out.dx += amount;
      else out.scale *= word === "smaller" ? 1 - amount * 2 : 1 + amount * 2.5;
    }
    return parts.length ? out : null;
  }
  globalThis.placeWords = { position, adjust };
})();
