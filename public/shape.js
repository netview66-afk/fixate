// Typed masks: "make the logo a circle", "round the corners of it", "restore the logo".
(() => {
  function parse(sentence) {
    const t = String(sentence).toLowerCase().trim().replace(/[.!]+$/, "").replace(/^(please |can you )/, "").replace(/\b(the|my) /g, "");
    let m;
    if ((m = t.match(/^(?:make|crop|mask|cut) (.+?) (?:(?:in)?to )?(?:a )?(circle|oval)$/))) return { name: m[1], shape: "oval" };
    if ((m = t.match(/^round (?:corners (?:of|on) (.+)|(.+?) corners)$/))) return { name: m[1] ?? m[2].replace(/'s$/, ""), shape: "rounded" };
    if ((m = t.match(/^(?:unmask|restore) (.+)$/))) return { name: m[1], shape: "restore" };
    return null;
  }
  globalThis.shapeMask = { parse };
})();
