// Finds the stretches of a video where a small picture (such as some printed words) can be seen. No AI.
(() => {
  // How closely the best spot in a grey frame matches the grey template: 1 is identical, 0 is unrelated.
  function score(tpl, tw, th, frame, fw, fh, enough = 0.6) {
    const n = tw * th, mean = tpl.reduce((a, b) => a + b, 0) / n, t = Float32Array.from(tpl, (v) => v - mean);
    const spread = Math.sqrt(t.reduce((a, v) => a + v * v, 0));
    let best = 0;
    if (!spread) return best;
    for (let y = 0; y <= fh - th; y++) for (let x = 0; x <= fw - tw; x++) {
      let sum = 0, square = 0, dot = 0;
      for (let j = 0, k = 0; j < th; j++) for (let i = (y + j) * fw + x, end = i + tw; i < end; i++, k++) {
        const v = frame[i];
        sum += v; square += v * v; dot += v * t[k];
      }
      const other = Math.sqrt(Math.max(0, square - (sum * sum) / n));
      if (other) best = Math.max(best, dot / (spread * other));
      if (best >= enough) return best;
    }
    return best;
  }
  // Turns the sampled times where it was seen into stretches, with a second to spare on each side.
  function ranges(times, step, length, pad = 1) {
    const out = [];
    for (const t of times) {
      const from = Math.max(0, t - step - pad), to = Math.min(length, t + step + pad);
      if (out.length && from <= out.at(-1)[1]) out.at(-1)[1] = to;
      else out.push([from, to]);
    }
    return out.map((r) => r.map((v) => Math.round(v * 10) / 10));
  }
  globalThis.seen = { score, ranges };
})();
