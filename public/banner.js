// Real banner and ad sizes, with the words arranged to suit each shape. Drawn on this device.
(() => {
  const NAMED = [
    [/facebook cover/i, 1640, 624], [/(twitter|\bx) (header|cover|banner)/i, 1500, 500], [/leaderboard|website (strip|banner)|web banner/i, 1456, 180],
    [/roll[- ]?up|pull[- ]?up/i, 1000, 2400], [/story|status|vertical|tall/i, 1080, 1920], [/flyer|poster|portrait/i, 1080, 1350],
    [/banner|header|cover/i, 1500, 500], [/wide|landscape/i, 1920, 1080],
  ];
  // A typed size such as 1200x300 wins over a name.
  function size(text) {
    const typed = text.match(/\b(\d{3,4})\s*(?:x|×|by)\s*(\d{2,4})\b/i);
    const clamp = (n) => Math.min(3000, Math.max(90, Number(n)));
    if (typed) return { width: clamp(typed[1]), height: clamp(typed[2]) };
    const [, width = 1080, height = 1080] = NAMED.find(([words]) => words.test(text)) ?? [];
    return { width, height };
  }
  // The shape asked of the picture model, and of a video.
  const aspect = ({ width, height }) => (width / height > 1.3 ? "16:9" : width / height < 0.75 ? "9:16" : "1:1");

  // Draws the picture and words. "own" is the person's photo: on wide shapes it is shown whole, never cut.
  async function draw(blob, ad, { width: W, height: H }, own) {
    await document.fonts.load("800 40px Bricolage").catch(() => {});
    const picture = await createImageBitmap(blob), sheet = Object.assign(document.createElement("canvas"), { width: W, height: H });
    const c = sheet.getContext("2d"), ratio = W / H, wide = ratio >= 2;
    const fit = (x, y, w, h, whole) => {
      const k = (whole ? Math.min : Math.max)(w / picture.width, h / picture.height), pw = picture.width * k, ph = picture.height * k;
      c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip();
      c.drawImage(picture, x + (w - pw) / 2, y + (h - ph) / 2, pw, ph);
      c.restore();
    };
    c.fillStyle = "#151826"; c.fillRect(0, 0, W, H);
    // Words go in rows. The type shrinks until everything fits the space, so nothing is cut off.
    const block = (parts, x, y, w, h, align) => {
      let unit = h, rows;
      for (; unit > 8; unit *= 0.93) {
        rows = [];
        for (const [text, scale, ink] of parts.filter((p) => p[0])) {
          c.font = `800 ${unit * scale}px Bricolage, sans-serif`;
          let line = "";
          for (const word of text.split(/\s+/)) {
            const next = `${line} ${word}`.trim();
            if (line && c.measureText(next).width > w) { rows.push([line, unit * scale, ink]); line = word; } else line = next;
          }
          rows.push([line, unit * scale, ink]);
        }
        if (rows.reduce((n, r) => n + r[1] * 1.25, 0) <= h && rows.every(([t, s]) => ((c.font = `800 ${s}px Bricolage, sans-serif`), c.measureText(t).width <= w))) break;
      }
      let top = y + (h - rows.reduce((n, r) => n + r[1] * 1.25, 0)) / 2;
      c.textAlign = align; c.textBaseline = "middle"; c.shadowColor = "rgba(0,0,0,.7)"; c.shadowBlur = unit * 0.15;
      for (const [text, s, ink] of rows) {
        c.font = `800 ${s}px Bricolage, sans-serif`; c.fillStyle = ink;
        c.fillText(text, align === "center" ? x + w / 2 : x, top + s * 0.625);
        top += s * 1.25;
      }
      c.shadowBlur = 0;
    };
    const head = [ad.headline, 1, "#fff"], price = [ad.price, 0.75, "#ffc233"], action = [ad.action, 0.55, "#fff"];
    if (wide) {
      const split = ratio >= 5 ? 0.65 : 0.55;
      if (own) { c.filter = `blur(${H * 0.06}px) brightness(.5)`; fit(0, 0, W, H); c.filter = "none"; }
      fit(W * split, 0, W * (1 - split), H, own);
      block([head, price, action], W * 0.04, H * 0.08, W * (split - 0.07), H * 0.84, "left");
    } else {
      fit(0, 0, W, H);
      const shade = (y, h) => { c.fillStyle = "rgba(0,0,0,.45)"; c.fillRect(0, y, W, h); };
      if (ad.headline) { shade(0, H * 0.24); block([head], W * 0.07, H * 0.03, W * 0.86, H * 0.18, "center"); }
      if (ad.price || ad.action) { shade(H * 0.78, H * 0.22); block([price, action], W * 0.07, H * 0.8, W * 0.86, H * 0.17, "center"); }
    }
    return new Promise((done) => sheet.toBlob(done, "image/png"));
  }
  globalThis.banners = { size, aspect, draw };
})();
