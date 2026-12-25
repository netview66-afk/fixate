// Text looks: fonts, outline, gradient and spacing, chosen by controls or typed words.
(() => {
  const FONTS = ["System", "Anton", "Bebas Neue", "Montserrat", "Playfair Display", "Pacifico"];
  const PRESETS = {
    sale: { font: "Anton", color: "#ffe600", outline: 14, outlineColor: "#c4001a" },
    elegant: { font: "Playfair Display", color: "#ffffff", spacing: 4 },
    sunset: { font: "Montserrat", color: "#ffd200", color2: "#ff2d75" },
    clean: { font: "Montserrat", color: "#ffffff", outline: 8, outlineColor: "#111111" },
  };
  const COLORS = { white: "#ffffff", black: "#111111", red: "#e0162b", yellow: "#ffe600", blue: "#1560ff", green: "#139c4a", pink: "#ff2d75", orange: "#ff8a00", purple: "#7b2ff7", gold: "#d4af37" };
  const family = (look) => (look?.font && look.font !== "System" ? `"${look.font}", sans-serif` : "system-ui, sans-serif");
  const font = (look) => `bold 160px ${family(look)}`;
  const pad = (look) => 20 + (look?.outline ?? 0);

  function image(text, color, look = {}) {
    const c = document.createElement("canvas"), x = c.getContext("2d");
    const setup = () => Object.assign(x, { font: font(look), letterSpacing: `${look.spacing ?? 0}px`, textBaseline: "middle", textAlign: "center" });
    setup();
    c.width = Math.ceil(x.measureText(text).width) + pad(look) * 2;
    c.height = 240 + (look.outline ?? 0);
    setup();
    if (look.outline) {
      Object.assign(x, { lineWidth: look.outline * 2, strokeStyle: look.outlineColor ?? "#111111", lineJoin: "round" });
      x.strokeText(text, c.width / 2, c.height / 2);
    }
    let fill = color;
    if (look.color2) {
      fill = x.createLinearGradient(0, c.height / 2 - 70, 0, c.height / 2 + 70);
      fill.addColorStop(0, color);
      fill.addColorStop(1, look.color2);
    }
    x.fillStyle = fill;
    x.fillText(text, c.width / 2, c.height / 2);
    return c;
  }

  // "make the text sale style", "use anton font", "gradient from red to yellow", "add a black outline"
  function parse(sentence) {
    const t = String(sentence).toLowerCase().trim();
    if (!/\b(text|headline|words|title|font|outline|gradient|spacing)\b/.test(t) || /^(add|write|put) (the )?(words|text|headline|title)\b/.test(t)) return null;
    const look = {}, names = Object.keys(COLORS).join("|");
    const preset = Object.keys(PRESETS).find((p) => new RegExp(`\\b${p} (style|look|text)\\b|\\b(style|look) ${p}\\b`).test(t));
    if (preset) Object.assign(look, PRESETS[preset]);
    const face = FONTS.find((f) => t.includes(f.toLowerCase()) && /\bfont\b/.test(t));
    if (face) look.font = face;
    const two = t.match(new RegExp(`gradient(?: from)? (${names}) (?:to|and) (${names})`));
    if (two) Object.assign(look, { color: COLORS[two[1]], color2: COLORS[two[2]] });
    if (/\boutline\b/.test(t)) {
      const c = t.match(new RegExp(`(${names}) outline`));
      Object.assign(look, /\b(no|remove)\b/.test(t) ? { outline: 0 } : { outline: 10, outlineColor: COLORS[c?.[1]] ?? "#111111" });
    }
    if (/\b(more|wider|increase) (letter )?spacing\b/.test(t)) look.spacing = 12;
    return Object.keys(look).length ? look : null;
  }

  // Web fonts must be loaded before they can be drawn.
  const ready = (look) => document.fonts.load(font(look)).catch(() => {});
  globalThis.textStyle = { FONTS, PRESETS, font, pad, image, parse, ready };
})();
