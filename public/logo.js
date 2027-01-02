// "Swap this logo for mine": the AI only says where the old one is. Your own file is what gets placed.
(() => {
  const $ = (id) => document.getElementById(id);
  const make = (w, h) => Object.assign(document.createElement("canvas"), { width: w, height: h });
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const note = $("note"); // held, because the chat moves it around
  const say = (t) => (note.textContent = t);
  const quadOf = (x, y, w, h) => [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];
  window.logoSwap = (sentence, files, pin, done) => {
    const words = pin && sentence.match(/^(?:please )?(?:change|fix|correct|replace)\b.*\b(?:to|with)\s+["“]([^"”]{1,40})["”]\.?$/i);
    const move = pin && /^(please )?move this\b/i.test(sentence);
    const swap = /\b(swap|replace|change)\b.*\blogo\b|\bput\b.*\b(my|our)\b.*\blogo\b/i.test(sentence);
    // With no spot given, only take over what can only mean the picture: a logo swap, or words and things baked into it.
    const flat = !window.layers?.timeline.layers().length;
    const bakedWords = !pin && flat && sentence.match(/^(?:please )?(?:change|fix|correct|replace) (.{0,50}?)\s*\b(?:to|with) ["“]([^"”]{1,40})["”]\.?$/i);
    const bakedMove = !pin && flat && /^(please )?move this\b/i.test(sentence);
    // "Move the text to the top": words painted into the picture are found, lifted and set down at that edge.
    const toEdge = flat && sentence.match(/^(?:please )?(?:move|put) (?:the |my |this |that )?((?:text|words?|title|headline|caption|lettering)\b.*?|["“][^"”]+["”]) (?:to|at) (?:the )?(top|bottom|left|right|middle|cent(?:er|re))\b/i);
    if (toEdge) {
      const said = toEdge[1].match(/["“]([^"”]+)["”]/)?.[1], edge = toEdge[2].toLowerCase();
      const media = $("file").files[0];
      if (!/^(image|video)\//.test(media?.type)) say("Choose a photo or a short video first.");
      else findBox(media, said ? `the words "${said}"` : "block of text")
        .then((found) => found && run(media, { move: true, edge }, { t: found.t }, done, found))
        .catch((e) => say(e.message));
      return true;
    }
    if (!words && !move && !swap && !bakedWords && !bakedMove) return false;
    const media = $("file").files[0], logo = files.map((f) => f.file ?? f).find((f) => f.type?.startsWith("image/"));
    const job = words ? { words: words[1] } : bakedWords ? { words: bakedWords[2] } : move || bakedMove ? { move: true } : { logo };
    if (!/^(image|video)\//.test(media?.type)) say("Choose a photo or a short video first.");
    else if (swap && !words && !bakedWords && !move && !bakedMove && !logo) say("Attach your logo with ＋ Attach, then send again.");
    else if (!pin) {
      const thing = sentence.match(/\blogo on (?:the |my |this |a )?([a-z]+(?: [a-z]+)??)(?= with| to| and| for|[,.:;]|$)/i)?.[1]
        ?? sentence.match(/\b(?!(?:the|my|our|this|old|that|own|new|current|existing|a|an|one)\b)([a-z]+)(?:['’]s)? logo\b(?<!\b(?:swap|replace|change|put) \w+)/i)?.[1];
      // What to look for. Moving has no name to go on, so the box is drawn by hand.
      const target = job.logo ? (thing ? `logo on the ${thing}` : "logo or brand mark") : job.words ? bakedWords[1].trim() || "lettering" : "";
      findBox(media, target)
        .then((found) => found && run(media, job, { t: found.t }, done, found))
        .catch((e) => say(e.message));
    } else run(media, job, pin, done).catch((e) => say(e.message));
    return true;
  };
  // "Move the cup here": find the cup, then set it down where the person tapped.
  window.movePicture = (target, to, done) => {
    const media = $("file").files[0];
    if (!/^(image|video)\//.test(media?.type)) return say("Choose a photo or a short video first.");
    findBox(media, target)
      .then((found) => found && run(media, { move: true, to }, { t: found.t }, done, found))
      .catch((e) => say(e.message));
  };
  // No tapping: the AI proposes a box, and nothing changes until the person agrees to it.
  async function findBox(media, target) {
    const isClip = media.type.startsWith("video/");
    let img, t = 0;
    if (isClip) {
      t = $("video").currentTime || 0;
      const clip = el("video", { muted: true, playsInline: true, preload: "auto", src: URL.createObjectURL(media) });
      await new Promise((ok, no) => { clip.onloadeddata = ok; clip.onerror = () => no(new Error("That video could not be read.")); });
      await seek(clip, t);
      img = await createImageBitmap(clip);
    } else img = await createImageBitmap(media);
    const k = Math.min(1, 1024 / Math.max(img.width, img.height)), still = make(Math.round(img.width * k), Math.round(img.height * k));
    still.getContext("2d").drawImage(img, 0, 0, still.width, still.height);
    let matches = [], problem = "";
    if (target) {
      say(`Looking for the ${target}…`);
      try { ({ matches } = await api("/api/studio/locate", { all: true, target: target.slice(0, 60), data: still.toDataURL("image/jpeg", 0.9).split(",")[1] })); }
      catch (e) { problem = e.message; }
    }
    say("");
    return new Promise((answer) => {
      let chosen = matches[0] ?? null, drawn = null, from = null;
      const view = make(still.width, still.height), g = view.getContext("2d"), line = Math.max(2, still.width / 250);
      view.style.cssText = "max-width:100%;max-height:60vh;touch-action:none;cursor:crosshair";
      const hint = el("p", { textContent: problem ? `${problem} Drag a box round it instead.`
        : !matches.length ? "Drag a box round the thing."
        : matches.length > 1 ? "I found more than one. Tap the right box, or drag your own." : "Is this the right one? If not, drag your own box." });
      const yes = el("button", { type: "button", textContent: "Yes, use this box", className: "primary" });
      const draw = () => {
        g.drawImage(still, 0, 0);
        const all = drawn ? [...matches, drawn] : matches;
        all.forEach((m, i) => {
          const b = m.box, on = m === chosen;
          g.lineWidth = on ? line * 1.5 : line; g.setLineDash(on ? [] : [line * 3, line * 2]);
          g.strokeStyle = "#000"; g.strokeRect(b.x * view.width - line, b.y * view.height - line, b.w * view.width + line * 2, b.h * view.height + line * 2);
          g.strokeStyle = on ? "#ffc233" : "#fff"; g.strokeRect(b.x * view.width, b.y * view.height, b.w * view.width, b.h * view.height);
          if (matches.length > 1 && i < matches.length) { g.font = `bold ${line * 9}px sans-serif`; g.fillStyle = "#ffc233"; g.fillText(i + 1, b.x * view.width, Math.max(line * 9, b.y * view.height - line * 2)); }
        });
        yes.disabled = !chosen;
      };
      const at = (e) => { const r = view.getBoundingClientRect(), c = (v) => Math.min(1, Math.max(0, v)); return { x: c((e.clientX - r.left) / r.width), y: c((e.clientY - r.top) / r.height) }; };
      view.onpointerdown = (e) => { from = at(e); view.setPointerCapture(e.pointerId); };
      view.onpointermove = (e) => {
        if (!from) return;
        const to = at(e), box = { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), w: Math.abs(to.x - from.x), h: Math.abs(to.y - from.y) };
        if (box.w < 0.02 || box.h < 0.02) return;
        drawn = chosen = { box, on: null }; draw();
      };
      view.onpointerup = (e) => {
        const p = at(e), hit = from && Math.hypot(p.x - from.x, p.y - from.y) < 0.02 && matches.find(({ box: b }) => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h);
        if (hit) { chosen = hit; draw(); }
        from = null;
      };
      const box = el("dialog", {}, el("h2", { textContent: "Is this it?" }), view, hint,
        el("p", {}, yes, " ", el("button", { type: "button", textContent: "Cancel", onclick: () => box.close() })));
      let result = null;
      yes.onclick = () => { result = { ...chosen, t }; box.close(); };
      box.onclose = () => { box.remove(); if (!result) say("Cancelled. Nothing was changed."); answer(result); };
      document.body.append(box); draw(); box.showModal();
    });
  }
  // The thing without the plain colour around it, so it can be carried elsewhere.
  function cutOut(photo, b) {
    const w = Math.round(b.w), h = Math.round(b.h), c = make(w, h), g = c.getContext("2d");
    g.drawImage(photo, b.x, b.y, b.w, b.h, 0, 0, w, h);
    const image = g.getImageData(0, 0, w, h), d = image.data, bg = [d[0], d[1], d[2]], seen = new Uint8Array(w * h), todo = [];
    for (let i = 0; i < w * h; i++) if (i < w || i >= w * (h - 1) || i % w === 0 || i % w === w - 1) todo.push(i);
    while (todo.length) {
      const i = todo.pop();
      if (i < 0 || i >= w * h || seen[i] || Math.hypot(d[i * 4] - bg[0], d[i * 4 + 1] - bg[1], d[i * 4 + 2] - bg[2]) > 30) continue;
      seen[i] = 1; d[i * 4 + 3] = 0; todo.push(i - w, i + w);
      if (i % w) todo.push(i - 1);
      if (i % w < w - 1) todo.push(i + 1);
    }
    g.putImageData(image, 0, 0);
    return c;
  }
  // Is the ring around the box too varied to fill in for free?
  function busy(photo, b) {
    const d = photo.getContext("2d").getImageData(0, 0, photo.width, photo.height).data, seen = [];
    for (let i = 0; i <= 40; i++) for (const [x, y] of [[b.x + (b.w * i) / 40, b.y - b.h * 0.1], [b.x + (b.w * i) / 40, b.y + b.h * 1.1], [b.x - b.w * 0.1, b.y + (b.h * i) / 40], [b.x + b.w * 1.1, b.y + (b.h * i) / 40]]) {
      const j = (Math.min(photo.height - 1, Math.max(0, Math.round(y))) * photo.width + Math.min(photo.width - 1, Math.max(0, Math.round(x)))) * 4;
      seen.push(0.3 * d[j] + 0.6 * d[j + 1] + 0.1 * d[j + 2]);
    }
    const mean = seen.reduce((a, v) => a + v, 0) / seen.length;
    return Math.sqrt(seen.reduce((a, v) => a + (v - mean) ** 2, 0) / seen.length) > 22;
  }
  // AI removes the old one from a small patch; only the box is pasted back.
  async function rebuild(photo, b) {
    const x = Math.max(0, Math.round(b.x - b.w * 0.4)), y = Math.max(0, Math.round(b.y - b.h * 0.4));
    const w = Math.min(photo.width - x, Math.round(b.w * 1.8)), h = Math.min(photo.height - y, Math.round(b.h * 1.8));
    const crop = make(w, h); crop.getContext("2d").drawImage(photo, x, y, w, h, 0, 0, w, h);
    const out = await api("/api/studio/edit", { kind: "photo", mime: "image/png", data: crop.toDataURL("image/png").split(",")[1], prompt: "Remove the mark, words or object in the middle and rebuild the surface behind it. Change nothing else and keep the framing." });
    const img = await createImageBitmap(await (await fetch(`data:${out.mime};base64,${out.data}`)).blob());
    const result = make(photo.width, photo.height), g = result.getContext("2d");
    g.drawImage(photo, 0, 0);
    g.beginPath(); g.rect(b.x - b.w * 0.08, b.y - b.h * 0.08, b.w * 1.16, b.h * 1.16); g.clip();
    g.drawImage(img, x, y, w, h);
    return result;
  }
  const FPS = 15;
  const seek = (v, t) => new Promise((ok) => { if (Math.abs(v.currentTime - t) < 0.001 && v.readyState >= 2) return ok(); v.onseeked = () => ok(); v.currentTime = t; });
  // Follows the old one through the clip, then records every frame with the change and the sound.
  // Where the patch from frame "a" sits in frame "b": the offset near "near" where brightness differs least,
  // to a fraction of a pixel.
  function shift(a, b, W, H, box, near) {
    const x0 = Math.round(box.x), y0 = Math.round(box.y), w = Math.round(box.w), h = Math.round(box.h);
    const step = Math.max(1, Math.round(Math.min(w, h) / 32));
    const score = (dx, dy) => {
      let sum = 0, n = 0;
      for (let y = y0; y < y0 + h; y += step) for (let x = x0; x < x0 + w; x += step) {
        if (x < 0 || y < 0 || x >= W || y >= H || x + dx < 0 || y + dy < 0 || x + dx >= W || y + dy >= H) continue;
        sum += Math.abs(a[(y * W + x) * 4 + 1] - b[((y + dy) * W + x + dx) * 4 + 1]); n++;
      }
      return n > 30 ? sum / n : Infinity;
    };
    let dx = Math.round(near[0]), dy = Math.round(near[1]), low = score(dx, dy);
    const [ox, oy] = [dx, dy];
    for (let j = -20; j <= 20; j++) for (let i = -20; i <= 20; i++) {
      const v = score(ox + i, oy + j);
      if (v < low) { low = v; dx = ox + i; dy = oy + j; }
    }
    const fine = (l, r) => { const d = l - 2 * low + r; return d > 0 && Number.isFinite(d) ? Math.max(-0.5, Math.min(0.5, (l - r) / (2 * d))) : 0; };
    return { dx: dx + fine(score(dx - 1, dy), score(dx + 1, dy)), dy: dy + fine(score(dx, dy - 1), score(dx, dy + 1)), score: low };
  }
  async function renderClip(clip, at, old, art, offset, look, progress, alive) {
    const W = clip.videoWidth, H = clip.videoHeight, k = Math.min(1, 480 / W), small = make(Math.round(W * k), Math.round(H * k)), sg = small.getContext("2d", { willReadFrequently: true });
    const read = async (i) => { await seek(clip, i / FPS + 0.001); sg.drawImage(clip, 0, 0, small.width, small.height); return sg.getImageData(0, 0, small.width, small.height).data; };
    const last = Math.floor((clip.duration - 0.05) * FPS), start = Math.min(last, Math.round(at * FPS)), track = [];
    const ref = await read(start), home = { x: old.x * k, y: old.y * k, w: old.w * k, h: old.h * k };
    const moved = [];
    moved[start] = [0, 0];
    for (const dir of [1, -1]) {
      let at0 = [0, 0], before = ref;
      for (let i = start + dir; i >= 0 && i <= last && alive(); i += dir) {
        const now = await read(i);
        // Compare with the tapped frame, so small errors never add up. If it has changed too much
        // since then (turned, grown, dimmed), follow from the frame before instead.
        let m = shift(ref, now, small.width, small.height, home, at0);
        if (m.score > 24) {
          const step = shift(before, now, small.width, small.height, { ...home, x: home.x + at0[0], y: home.y + at0[1] }, [0, 0]);
          m = { dx: at0[0] + step.dx, dy: at0[1] + step.dy };
        }
        at0 = [m.dx, m.dy]; moved[i] = at0; before = now;
        progress(`Following… ${(i / FPS).toFixed(1)} s`);
      }
    }
    // Even out the shake from frame to frame.
    for (let i = 0; i <= last; i++) {
      const here = moved[i] ?? [0, 0], prev = moved[i - 1] ?? here, next = moved[i + 1] ?? here;
      const [dx, dy] = [0, 1].map((n) => (prev[n] + 2 * here[n] + next[n]) / 4);
      track[i] = quadOf(old.x + dx / k, old.y + dy / k, old.w, old.h);
    }
    const first = track[start];
    const out = make(W - (W % 2), H - (H % 2)), g = out.getContext("2d", { willReadFrequently: true });
    const player = el("video", { src: clip.src, playsInline: true, preload: "auto" });
    await new Promise((ok) => (player.onloadeddata = ok));
    const ctx = new AudioContext(), sound = ctx.createMediaStreamDestination();
    ctx.createMediaElementSource(player).connect(sound);
    await ctx.resume();
    const type = ["video/webm", "video/mp4"].find((m) => MediaRecorder.isTypeSupported(m));
    const rec = new MediaRecorder(new MediaStream([...out.captureStream(30).getVideoTracks(), ...sound.stream.getAudioTracks()]), { mimeType: type, videoBitsPerSecond: 8e6 }), chunks = [];
    rec.ondataavailable = (e) => chunks.push(e.data);
    const stopped = new Promise((ok) => (rec.onstop = ok));
    const paint = (time = player.currentTime) => {
      const f = Math.min(last, time * FPS), lo = track[Math.floor(f)] ?? first, hi = track[Math.min(last, Math.ceil(f))] ?? lo;
      const q = lo.map((p, i) => ({ x: p.x + (hi[i].x - p.x) * (f % 1), y: p.y + (hi[i].y - p.y) * (f % 1) }));
      const s = Math.hypot(q[1].x - q[0].x, q[1].y - q[0].y) / old.w;
      const cx = (q[0].x + q[2].x) / 2, cy = (q[0].y + q[2].y) / 2, w = offset.w * s, h = offset.h * s;
      g.drawImage(player, 0, 0, out.width, out.height);
      // Only the area around the change is worked on, which keeps it quick.
      const px = cx + offset.dx * s, py = cy + offset.dy * s, m = old.w * s;
      const x0 = Math.max(0, Math.floor(Math.min(q[0].x, q[3].x, px - w / 2) - m)), y0 = Math.max(0, Math.floor(Math.min(q[0].y, q[1].y, py - h / 2) - m));
      const x1 = Math.min(out.width, Math.ceil(Math.max(q[1].x, q[2].x, px + w / 2) + m)), y1 = Math.min(out.height, Math.ceil(Math.max(q[2].y, q[3].y, py + h / 2) + m));
      if (x1 - x0 < 4 || y1 - y0 < 4) return;
      const part = make(x1 - x0, y1 - y0); part.getContext("2d").drawImage(out, x0, y0, x1 - x0, y1 - y0, 0, 0, x1 - x0, y1 - y0);
      const grow = q.map((p) => ({ x: cx + (p.x - cx) * 1.36 - x0, y: cy + (p.y - cy) * 1.36 - y0 }));
      const clean = tapFix.compose(part, make(2, 2), grow, { cover: true, light: false });
      g.drawImage(tapFix.compose(clean, art, quadOf(px - w / 2 - x0, py - h / 2 - y0, w, h), look), x0, y0);
    };
    progress("Saving… keep this tab open");
    paint(); rec.start(); await player.play();
    // Paint each frame using that frame's own time, so the patch never lags behind the picture.
    await new Promise((ok) => {
      player.onended = ok;
      const frame = player.requestVideoFrameCallback?.bind(player);
      (function tick(_, info) {
        if (!alive()) return ok();
        paint(info?.mediaTime);
        if (!player.ended) frame ? frame(tick) : requestAnimationFrame(() => tick());
      })();
    });
    rec.stop(); await stopped; ctx.close();
    return new Blob(chunks, { type });
  }
  async function run(media, job, pin, done, found, around) {
    say(found ? "Working…" : "Looking where you tapped…");
    const isClip = media.type.startsWith("video/");
    let img, clip;
    if (isClip) {
      clip = el("video", { muted: true, playsInline: true, preload: "auto", src: URL.createObjectURL(media) });
      await new Promise((ok, no) => { clip.onloadeddata = ok; clip.onerror = () => no(new Error("That video could not be read.")); });
      if (!(clip.duration <= 15.5)) {
        say("Finding the shot you pointed at…");
        const shot = await oneShot(media, pin.t ?? 0);
        return run(shot.clip, job, { ...pin, t: Math.max(0, (pin.t ?? 0) - shot.start) }, done, found, { original: media, shot });
      }
      await seek(clip, pin.t ?? 0);
      img = await createImageBitmap(clip);
    } else img = await createImageBitmap(media);
    const mark = job.logo && (await createImageBitmap(job.logo));
    const photo = make(img.width, img.height); photo.getContext("2d").drawImage(img, 0, 0);
    const px = (r) => ({ x: r.x * img.width, y: r.y * img.height, w: r.w * img.width, h: r.h * img.height });
    let old, object;
    if (found) { old = px(found.box); object = found.on ? px(found.on) : old; }
    else {
      const tx = pin.x * img.width, ty = pin.y * img.height, side = Math.min(img.width, img.height) * 0.7;
      const cx = Math.max(0, Math.min(img.width - side, tx - side / 2)), cy = Math.max(0, Math.min(img.height - side, ty - side / 2));
      const k = Math.min(1, 1024 / side), crop = make(Math.round(side * k), Math.round(side * k));
      crop.getContext("2d").drawImage(photo, cx, cy, side, side, 0, 0, crop.width, crop.height);
      const { things } = await api("/api/studio/things", { data: crop.toDataURL("image/jpeg", 0.9).split(",")[1] });
      const hits = things.map(({ box: b }) => ({ x: cx + b.x * side, y: cy + b.y * side, w: b.w * side, h: b.h * side }))
        .filter((b) => tx >= b.x && tx <= b.x + b.w && ty >= b.y && ty <= b.y + b.h).sort((a, b) => a.w * a.h - b.w * b.h);
      old = hits[0]; object = hits.at(-1);
      if (!old || old.w * old.h > side * side * 0.4) throw new Error("I could not pick anything out there. Tap right on it and send again.");
    }
    let erased = tapFix.compose(photo, make(2, 2), quadOf(old.x - old.w * 0.06, old.y - old.h * 0.06, old.w * 1.12, old.h * 1.12), { cover: true, light: false });
    let art, fitted = old;
    if (job.logo) { art = make(mark.width, mark.height); art.getContext("2d").drawImage(mark, 0, 0); }
    else if (job.move) art = cutOut(photo, old);
    else {
      const m = tapFix.match(photo, quadOf(old.x - old.w * 0.1, old.y - old.h * 0.15, old.w * 1.2, old.h * 1.3), job.words);
      if (!m) throw new Error("I could not read the lettering there. Tap right on the words.");
      art = m.art;
      fitted = { x: m.quad[0].x, y: m.quad[0].y, w: m.quad[1].x - m.quad[0].x, h: m.quad[3].y - m.quad[0].y };
    }
    const slider = (min, max, value) => el("input", { type: "range", min, max, value });
    // A logo that fills much of its object sits on a surface that visibly curves.
    const size = slider(40, 180, 100), curve = slider(0, 100, !job.logo || object === old ? 0 : Math.round(Math.min(1, old.w / object.w) * 50));
    const view = make(img.width, img.height);
    let placed;
    let x = fitted.x + fitted.w / 2, y = fitted.y + fitted.h / 2, before = false, grab = null, result;
    // A tapped destination is where its centre goes.
    if (job.to) [x, y] = [job.to.x * img.width, job.to.y * img.height];
    // An edge changes one direction only; "middle" centres both.
    const gap = img.height * 0.04;
    if (job.edge === "top") y = fitted.h / 2 + gap;
    else if (job.edge === "bottom") y = img.height - fitted.h / 2 - gap;
    else if (job.edge === "left") x = fitted.w / 2 + gap;
    else if (job.edge === "right") x = img.width - fitted.w / 2 - gap;
    else if (job.edge) [x, y] = [img.width / 2, img.height / 2];
    const draw = () => {
      const fit = Math.min(fitted.w / art.width, fitted.h / art.height) * (size.value / 100), w = art.width * fit, h = art.height * fit;
      result = tapFix.compose(erased, art, quadOf(x - w / 2, y - h / 2, w, h), { wrap: curve.value / 100, light: !job.move });
      placed = { w, h };
      view.getContext("2d").drawImage(before ? photo : result, 0, 0);
    };
    size.oninput = curve.oninput = draw;
    const at = (e) => { const r = view.getBoundingClientRect(); return [(e.clientX - r.left) * (view.width / r.width), (e.clientY - r.top) * (view.height / r.height)]; };
    view.style.cssText = "max-width:100%;max-height:60vh;touch-action:none;cursor:move";
    view.onpointerdown = (e) => { grab = at(e); view.setPointerCapture(e.pointerId); };
    view.onpointermove = (e) => { if (!grab) return; const [a, b] = at(e); x += a - grab[0]; y += b - grab[1]; grab = [a, b]; draw(); };
    view.onpointerup = () => (grab = null);
    const button = (textContent, onclick, className = "") => el("button", { type: "button", textContent, onclick, className });
    const compare = button("Hold to see before");
    compare.onpointerdown = () => { before = true; draw(); };
    compare.onpointerup = compare.onpointerleave = () => { before = false; draw(); };
    const box = el("dialog", {}, el("h2", { textContent: "Check it" }), view,
      el("p", { textContent: "Drag to move it. Check that the old one is fully gone." }),
      el("label", {}, "Size ", size), job.logo ? el("label", {}, "Curve ", curve) : "",
      !isClip && busy(photo, old) ? el("p", {}, "This background is busy, so the free erase may smudge. ", button("Rebuild it with AI (15 credits)", async (e) => {
        const b = e.target; b.disabled = true; b.textContent = "Rebuilding…";
        try { erased = await rebuild(photo, old); b.textContent = "Rebuilt"; draw(); }
        catch (err) { b.disabled = false; b.textContent = err.message; }
      })) : "",
      el("p", {}, compare, " ", button("Keep it", async (e) => {
        const keep = async (blob, name) => {
          let file = new File([blob], name, { type: blob.type.split(";")[0] });
          if (around) {
            say("Putting the shot back into your video…");
            try { file = await around.shot.back(file); } catch (e) { return say(e.message); }
          }
          history.push(around?.original ?? media);
          open(file); done(); box.close();
          say(around ? `Done. Changed the shot from ${around.shot.start.toFixed(1)} s to ${around.shot.end.toFixed(1)} s; the rest is as it was.` : "Done.");
        };
        if (!isClip) return result.toBlob((blob) => keep(blob, "changed.png"), "image/png");
        const b = e.target; b.disabled = true;
        // Where the new one sits, measured from the old one, so both travel together.
        const offset = { dx: x - (old.x + old.w / 2), dy: y - (old.y + old.h / 2), w: placed.w, h: placed.h };
        try {
          const blob = await renderClip(clip, pin.t ?? 0, old, art, offset, { wrap: curve.value / 100, light: !job.move }, (t) => (b.textContent = t), () => box.open);
          if (box.open) keep(blob, blob.type.includes("mp4") ? "changed.mp4" : "changed.webm");
        } catch (err) { b.disabled = false; b.textContent = err.message; }
      }, "primary"), " ", button("Cancel", () => { box.close(); say("Cancelled. Nothing changed."); })));
    box.onclose = () => box.remove();
    document.body.append(box); draw(); box.showModal();
    say(job.logo ? "Your logo is in place. Check it, then press Keep it."
      : job.move ? "Found it. Check the new position, then press Keep it."
      : "Check the new words, then press Keep it.");
  }
})();
