// Splits a headline into words or letters, remembering what comes before each so it stays in place.
(() => {
  function split(text, by) {
    const found = by === "letter" ? [...text.matchAll(/\S/gu)] : [...text.matchAll(/\S+/g)];
    return found.map((m) => ({ piece: m[0], before: text.slice(0, m.index) }));
  }
  globalThis.textSplit = { split };
})();
