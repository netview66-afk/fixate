// Selections: "blur the background" = which part of the photo, and what to do to it.
(() => {
  const WORDS = { brighten: "brighter", lighten: "brighter", darken: "darker", blur: "blurry", desaturate: "black and white" };
  const LOOKS = "brighter|darker|warmer|cooler|blurry|black and white|more colou?rful";

  function parse(sentence) {
    const t = String(sentence).toLowerCase().trim().replace(/[.!]+$/, "").replace(/^(please |can you )/, "");
    let m, effect, target;
    if ((m = t.match(/^(brighten|lighten|darken|blur|desaturate) (?:only |just )?(.+)$/))) [effect, target] = [WORDS[m[1]], m[2]];
    else if ((m = t.match(new RegExp(`^(?:make|turn) (?:only |just )?(.+?) (${LOOKS})$`)))) [target, effect] = [m[1], m[2].replace("colorful", "colourful")];
    else return null;
    target = target.replace(/^(the|a|an|my) /, "");
    return /^(it|photo|picture|image|whole (photo|picture|image))$/.test(target) ? null : { effect, target, invert: target === "background" };
  }

  // Changes the colours of RGBA pixels in place. Blur is done on the canvas instead.
  function adjust(d, effect) {
    for (let i = 0; i < d.length; i += 4) {
      let r = d[i], g = d[i + 1], b = d[i + 2];
      const grey = 0.299 * r + 0.587 * g + 0.114 * b;
      if (effect === "brighter") [r, g, b] = [r, g, b].map((v) => v + (255 - v) * 0.25);
      else if (effect === "darker") [r, g, b] = [r * 0.7, g * 0.7, b * 0.7];
      else if (effect === "warmer") [r, b] = [r + 22, b - 22];
      else if (effect === "cooler") [r, b] = [r - 22, b + 22];
      else if (effect === "black and white") r = g = b = grey;
      else if (effect === "more colourful") [r, g, b] = [r, g, b].map((v) => grey + (v - grey) * 1.4);
      d[i] = r; d[i + 1] = g; d[i + 2] = b; // a clamped array keeps these within 0 to 255
    }
  }

  // Puts a black and white mask into the picture's see-through channel. Returns the share selected.
  function applyMask(d, mask, invert) {
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) {
      const v = Math.min(255, Math.max(0, (mask[i] - 64) * 2)); // drops faint greys, keeps a soft edge
      sum += v;
      d[i + 3] = invert ? 255 - v : v;
    }
    return sum / 255 / (d.length / 4);
  }

  globalThis.selection = { parse, adjust, applyMask };
})();
