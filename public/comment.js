// A viewer's comment, typed by the creator and drawn on the live picture, so streams, calls and
// recordings all carry it. Nothing is shown unless the creator presses Show.
(() => {
  const $ = (id) => document.getElementById(id);
  let shown; // { from, platform, text }
  const COLORS = { YouTube: "#ff5252", Twitch: "#b084ff", Facebook: "#5aa2ff", TikTok: "#3ee6df", Instagram: "#ff6fb5", Kick: "#53fc18" };

  // Up to two lines that fit the width; anything longer ends with "…".
  function lines(c, text, width) {
    const words = text.split(" "), out = [""];
    for (let word of words) {
      const line = out.at(-1), next = line ? `${line} ${word}` : word;
      if (c.measureText(next).width <= width) out[out.length - 1] = next;
      else if (line && out.length < 2) out.push(word);
      else {
        let cut = next;
        while (cut && c.measureText(`${cut}…`).width > width) cut = cut.slice(0, -1);
        out[out.length - 1] = `${cut}…`;
        break;
      }
    }
    // a single very long word can still be too wide on its own line
    return out.map((l) => {
      if (c.measureText(l).width <= width) return l;
      while (l && c.measureText(`${l}…`).width > width) l = l.slice(0, -1);
      return `${l}…`;
    });
  }

  function draw(c, w, h) {
    const u = h / 30, state = globalThis.liveScenes?.state;
    if (!shown || state?.scene === "soon" || state?.scene === "break") return;
    c.save();
    c.textAlign = "left";
    c.textBaseline = "alphabetic";
    c.font = `600 ${u * 1.2}px sans-serif`;
    const max = w * 0.7, body = lines(c, shown.text, max);
    let wide = Math.max(...body.map((l) => c.measureText(l).width));
    c.font = `700 ${u}px sans-serif`;
    const from = lines(c, shown.from, max)[0];
    wide = Math.max(wide, c.measureText(from).width) + u * 2;
    const tall = u * (2.4 + body.length * 1.6);
    // Above the "AI-edited" label, and higher still when a name or product card is showing.
    const bottom = h * (state?.showName || state?.showItem ? 0.7 : 0.86), left = (w - wide) / 2, top = bottom - tall;
    c.fillStyle = "rgba(10,12,22,.85)";
    c.fillRect(left, top, wide, tall);
    const color = COLORS[shown.platform] ?? "#ffc233";
    c.fillStyle = color;
    c.fillRect(left, top, u * 0.3, tall);
    c.fillText(from, left + u, top + u * 1.4);
    c.font = `600 ${u * 1.2}px sans-serif`;
    c.fillStyle = "#fff";
    body.forEach((l, i) => c.fillText(l, left + u, top + u * (3.1 + i * 1.6)));
    c.restore();
  }

  const scenes = globalThis.liveOverlay;
  globalThis.liveOverlay = (canvas, c, w, h) => { scenes?.(canvas, c, w, h); draw(c, w, h); };

  const clean = (s) => s.replace(/\s+/g, " ").trim();
  let warned; // the comment already warned about, so a second press shows it
  $("commentShow").onclick = () => {
    const text = clean($("commentText").value);
    if (!text) return ($("commentNote").textContent = "Type or paste a comment first.");
    const platform = $("commentFrom").value;
    if (!platform) return ($("commentNote").textContent = "Choose the platform the comment came from.");
    const name = clean($("commentName").value) || "Viewer";
    const twitch = document.querySelector('[data-platform="twitch"] [type=checkbox]')?.checked;
    const key = `${platform}\n${name}\n${text}`;
    if (twitch && platform !== "Twitch" && warned !== key) {
      warned = key;
      return ($("commentNote").textContent = `Warning: Twitch is ticked, and its written rules say not to show other platforms’ chat on a Twitch stream. Read it out instead, or press Show again to put this comment on all your streams.`);
    }
    warned = undefined;
    shown = { from: `${name} · ${platform}`, platform, text };
    $("commentNote").textContent = "Showing on your picture.";
  };
  $("commentHide").onclick = () => {
    shown = undefined;
    $("commentNote").textContent = "Hidden.";
  };
})();
