// Colour adjustments that can be changed again: the original pixels are never overwritten.
(() => {
  const KEYS = ["brightness", "contrast", "saturation", "shadows", "midtones", "highlights"];
  // One curve from brightness, contrast and the three tone sliders, each -100 to 100.
  function curve({ brightness = 0, contrast = 0, shadows = 0, midtones = 0, highlights = 0 }) {
    return Uint8ClampedArray.from({ length: 256 }, (_, i) => {
      let v = i / 255;
      v += (shadows * (1 - v) ** 3 * v * 3 + midtones * 4 * v * (1 - v) * 0.5 + highlights * v ** 3 * (1 - v) * 3) / 200;
      v = (v - 0.5) * (1 + contrast / 100) + 0.5 + brightness / 200;
      return v * 255;
    });
  }
  function apply(d, adjust) {
    const table = curve(adjust), s = 1 + (adjust.saturation ?? 0) / 100;
    for (let i = 0; i < d.length; i += 4) {
      const r = table[d[i]], g = table[d[i + 1]], b = table[d[i + 2]], grey = 0.299 * r + 0.587 * g + 0.114 * b;
      d[i] = grey + (r - grey) * s; d[i + 1] = grey + (g - grey) * s; d[i + 2] = grey + (b - grey) * s;
    }
  }
  // "increase the contrast of the logo", "lower saturation on it"
  function parse(sentence) {
    const m = String(sentence).toLowerCase().trim().replace(/[.!]+$/, "").replace(/\b(the|my) /g, "")
      .match(/^(increase|raise|boost|decrease|lower|reduce) (brightness|contrast|saturation|shadows|midtones|highlights) (?:of|on) (.+)$/);
    return m && { key: m[2], by: /increase|raise|boost/.test(m[1]) ? 25 : -25, name: m[3] };
  }
  globalThis.color = { KEYS, curve, apply, parse };
})();
