// Shows the AI's work: a ticked list in the chat, and each real change revealed on the picture.
(() => {
  const $ = (id) => document.getElementById(id);
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  let on = true;
  try { on = localStorage.getItem("showSteps") !== "0"; } catch {}

  // What is on screen right now, and where.
  const picture = () => [$("stage"), $("video"), $("pick"), $("photo")].find((x) => x && x.offsetParent && x.getBoundingClientRect().width);
  function shot() {
    const e = picture();
    if (!e) return null;
    const w = e.videoWidth || e.naturalWidth || e.width, h = e.videoHeight || e.naturalHeight || e.height, k = Math.min(1, 960 / w);
    const c = el("canvas", { width: Math.round(w * k), height: Math.round(h * k) });
    try { c.getContext("2d").drawImage(e, 0, 0, c.width, c.height); return { url: c.toDataURL(), c, rect: e.getBoundingClientRect() }; } catch { return null; }
  }

  // The part of the picture that changed, as fractions of its size. Null if the shape changed.
  function changed(a, b) {
    if (Math.abs(a.c.width / a.c.height - b.c.width / b.c.height) > 0.01) return null;
    const w = 96, h = Math.max(1, Math.round(w * b.c.height / b.c.width));
    const read = (s) => { const g = el("canvas", { width: w, height: h }).getContext("2d", { willReadFrequently: true }); g.drawImage(s.c, 0, 0, w, h); return g.getImageData(0, 0, w, h).data; };
    const p = read(a), q = read(b);
    let l = w, t = h, r = 0, d = 0;
    for (let i = 0; i < p.length; i += 4) {
      if (Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2]) < 30) continue;
      const x = (i / 4) % w, y = Math.floor(i / 4 / w);
      l = Math.min(l, x); t = Math.min(t, y); r = Math.max(r, x + 1); d = Math.max(d, y + 1);
    }
    return r ? { l: l / w, t: t / h, r: r / w, b: d / h } : null;
  }

  // A cover over the picture while a step is being made, with the time it has taken.
  function busy(label) {
    let cover, tick;
    const from = Date.now();
    const wait = setTimeout(() => {
      const time = el("span"), box = el("div", { className: "playBusy" }, el("p", {}, label, time));
      box.setAttribute("aria-hidden", "true"); // the chat already announces progress
      const draw = () => {
        const r = picture()?.getBoundingClientRect();
        if (r) Object.assign(box.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
        const s = Math.floor((Date.now() - from) / 1000);
        time.textContent = ` ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
      };
      cover = box; draw(); document.body.append(box); tick = setInterval(draw, 250);
    }, 400); // quick free edits never flash it
    return () => { clearTimeout(wait); clearInterval(tick); cover?.remove(); };
  }

  // Before to after: a small change pops in, a new shape closes in, anything else wipes. Tap to skip.
  async function reveal(before, after) {
    const now = picture()?.getBoundingClientRect();
    if (still.matches || !now || !before || !after || before.url === after.url) return;
    const place = (s, now) => { const i = el("img", { src: s.url, alt: "", className: "playShot" }); Object.assign(i.style, { left: `${now.left}px`, top: `${now.top}px`, width: `${now.width}px`, height: `${now.height}px` }); return i; };
    const box = changed(before, after);
    const reshaped = Math.abs(before.c.width / before.c.height - after.c.width / after.c.height) > 0.01;
    const top = place(after, now), under = place(before, reshaped ? before.rect : now);
    document.body.append(under, top);
    let frames = [{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 0 0 0)" }];
    if (box && (box.r - box.l) * (box.b - box.t) < 0.35) {
      const clipPath = `inset(${box.t * 100}% ${(1 - box.r) * 100}% ${(1 - box.b) * 100}% ${box.l * 100}%)`;
      const transformOrigin = `${(box.l + box.r) * 50}% ${(box.t + box.b) * 50}%`;
      frames = [{ clipPath, transformOrigin, transform: "scale(.6)", opacity: 0 }, { clipPath, transformOrigin, transform: "scale(1.08)", opacity: 1, offset: 0.7 }, { clipPath, transformOrigin, transform: "scale(1)", opacity: 1 }];
    } else if (reshaped) {
      const o = before.rect, px = (r) => ({ left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
      frames = [{ ...px(o), opacity: 0 }, { ...px(now), opacity: 1 }];
    }
    const wipe = top.animate(frames, { duration: 900, easing: "ease-in-out", fill: "both" });
    under.animate([{ opacity: 1 }, { opacity: 1, offset: 0.9 }, { opacity: 0 }], { duration: 900, fill: "both" });
    top.onclick = under.onclick = () => wipe.finish();
    await wipe.finished.catch(() => {});
    top.remove(); under.remove();
  }

  globalThis.playback = {
    plan(labels) {
      const rows = labels.map((text) => el("li", { textContent: text })), seen = [];
      const toggle = el("input", { type: "checkbox", checked: on, onchange: () => { on = toggle.checked; try { localStorage.setItem("showSteps", on ? "1" : "0"); } catch {} } });
      const replay = el("button", { type: "button", textContent: "Replay", hidden: true, onclick: async () => {
        replay.disabled = true;
        for (const [a, b] of seen) await reveal(a, { ...b, rect: picture()?.getBoundingClientRect() });
        replay.disabled = false;
      } });
      const card = el("div", { className: "plan" }, el("ol", {}, ...rows), el("label", {}, toggle, " Animate steps"), replay);
      document.querySelector(".thread")?.append(card);
      card.scrollIntoView({ block: "nearest" });
      return {
        async step(i, work) {
          rows[i].className = "now";
          const before = shot(), done = busy(labels[i]);
          const ok = await work().catch(() => false);
          done();
          rows[i].className = ok ? "did" : "failed";
          if (!ok) return false;
          await new Promise((r) => setTimeout(r, 150)); // let the picture redraw
          const after = shot();
          if (before && after && before.url !== after.url) { seen.push([before, after]); replay.hidden = false; }
          if (on) await reveal(before, after);
          return true;
        },
      };
    },
  };
})();
