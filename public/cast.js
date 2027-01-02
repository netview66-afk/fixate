// Puts up to three filmed people into one scene: soft edges, scene tint and a ground shadow.
// Free: everything happens on this device and nothing is uploaded.
(() => {
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  // The box around the person in a mask (RGBA bytes, alpha = person), as [left, top, right, bottom].
  function bounds(data, w, h, box = null) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (data[(y * w + x) * 4 + 3] > 128)
      box = box ? [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x + 1), Math.max(box[3], y + 1)] : [x, y, x + 1, y + 1];
    return box;
  }
  // Where the person goes: x is their middle, y their feet, height a share of the frame.
  function layout(box, p, W, H) {
    const h = H * p.height, w = h * (box[2] - box[0]) / (box[3] - box[1]);
    return { x: W * p.x - w / 2, y: H * p.y - h, w, h };
  }
  // How see-through each pixel is when filmed against green: 0 gone, 255 kept. Also removes green spill.
  function keyGreen(data) {
    for (let i = 0; i < data.length; i += 4) {
      const other = Math.max(data[i], data[i + 2]), extra = data[i + 1] - other;
      data[i + 3] = clamp(255 - (extra - 15) * 6, 0, 255);
      if (extra > 0) data[i + 1] = other;
    }
  }
  globalThis.cast = { bounds, layout, keyGreen };
  if (typeof document === "undefined") return;

  const $ = (id) => document.getElementById(id);
  const note = (t) => ($("note").textContent = t);
  const BASE = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.1.1";
  const MODEL = "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite";
  const LONGEST = 60;
  const out = $("stage"), x = out.getContext("2d");
  const canvas = (w = 1, h = 1) => Object.assign(document.createElement("canvas"), { width: w, height: h });
  const tiny = canvas(1, 1), tx = tiny.getContext("2d", { willReadFrequently: true });
  let segmenter, scene, people = [], busy = false, audio, saved;

  async function cutter() {
    if (segmenter) return segmenter;
    note("Loading the cut-out tool…");
    const { FilesetResolver, ImageSegmenter } = await import(`${BASE}/vision_bundle.mjs`);
    return (segmenter = await ImageSegmenter.createFromOptions(await FilesetResolver.forVisionTasks(`${BASE}/wasm`),
      { baseOptions: { modelAssetPath: MODEL }, runningMode: "IMAGE", outputConfidenceMasks: true, outputCategoryMask: false }));
  }
  const wait = (el, name) => new Promise((done, fail) => {
    el.addEventListener(name, done, { once: true });
    el.addEventListener("error", () => fail(new Error("A file would not open.")), { once: true });
  });
  async function openVideo(file) {
    const v = Object.assign(document.createElement("video"), { playsInline: true, preload: "auto" });
    const ready = wait(v, "loadeddata");
    v.src = URL.createObjectURL(file);
    await ready;
    return v;
  }
  async function seek(v, t) {
    if (Math.abs(v.currentTime - t) < 0.01) return;
    const done = wait(v, "seeked");
    v.currentTime = t;
    await done;
  }

  // Cuts the current frame of one person into p.cut (colour) using p.mask (small, alpha = person).
  function cutOut(p) {
    const { video: v, small, sx, mask, mx, cut, cx } = p;
    sx.drawImage(v, 0, 0, small.width, small.height);
    if (p.green) {
      const img = sx.getImageData(0, 0, small.width, small.height);
      keyGreen(img.data);
      Object.assign(mask, { width: small.width, height: small.height });
      mx.putImageData(img, 0, 0);
      cx.globalCompositeOperation = "copy";
      cx.drawImage(mask, 0, 0, cut.width, cut.height);
      return;
    }
    segmenter.segment(small, (result) => {
      const m = result.confidenceMasks.at(-1), values = m.getAsFloat32Array();
      if (mask.width !== m.width || mask.height !== m.height) Object.assign(mask, { width: m.width, height: m.height });
      const img = mx.createImageData(m.width, m.height);
      for (let i = 0; i < values.length; i++) img.data[i * 4 + 3] = clamp((values[i] - 0.3) * 640, 0, 255);
      mx.putImageData(img, 0, 0);
    });
    cx.globalCompositeOperation = "copy"; cx.drawImage(mask, 0, 0, cut.width, cut.height);
    cx.globalCompositeOperation = "source-in"; cx.drawImage(v, 0, 0, cut.width, cut.height);
  }

  function draw() {
    if (!scene) return;
    const { width: W, height: H } = out, s = scene.el, sw = s.videoWidth || s.width, sh = s.videoHeight || s.height;
    const k = Math.max(W / sw, H / sh); // fill the frame without stretching
    x.drawImage(s, (W - sw * k) / 2, (H - sh * k) / 2, sw * k, sh * k);
    tx.drawImage(out, 0, 0, 1, 1); // the scene's average colour
    const [r, g, b] = tx.getImageData(0, 0, 1, 1).data;
    const tint = $("tint").value / 100, shadow = $("shadow").value / 100;
    // Lower feet means nearer the camera, so they are drawn last.
    for (const p of [...people].filter((p) => p.box).sort((a, c) => a.y - c.y)) {
      const [l, t, rr, bt] = p.box, f = p.cut.width / p.small.width, at = layout(p.box, p, W, H);
      const bw = Math.max(1, Math.round((rr - l) * f)), bh = Math.max(1, Math.round((bt - t) * f));
      const layer = p.layer, lx = p.lx;
      Object.assign(layer, { width: bw, height: bh });
      lx.drawImage(p.cut, l * f, t * f, bw, bh, 0, 0, bw, bh);
      // Shadow: a soft oval under the lowest part of their shape in this frame, so it follows their feet.
      const low = Math.max(1, Math.round(bh * 0.08)), step = canvas(64, 1), q = step.getContext("2d", { willReadFrequently: true });
      q.drawImage(layer, 0, bh - low, bw, low, 0, 0, 64, 1);
      const feet = bounds(q.getImageData(0, 0, 64, 1).data, 64, 1);
      if (feet && shadow) {
        const wide = ((feet[2] - feet[0]) / 64) * at.w, rx = wide * 0.65 + at.h * 0.02, ry = Math.max(3, at.h * 0.025);
        x.save();
        x.translate(at.x + ((feet[0] + feet[2]) / 128) * at.w, at.y + at.h);
        x.scale(rx, ry);
        const fade = x.createRadialGradient(0, 0, 0, 0, 0, 1);
        fade.addColorStop(0, `rgba(0,0,0,${shadow})`); fade.addColorStop(0.55, `rgba(0,0,0,${shadow * 0.6})`); fade.addColorStop(1, "rgba(0,0,0,0)");
        x.fillStyle = fade; x.fillRect(-1, -1, 2, 2);
        x.restore();
      }
      lx.globalCompositeOperation = "source-atop";
      lx.globalAlpha = tint; lx.fillStyle = `rgb(${r},${g},${b})`; lx.fillRect(0, 0, bw, bh);
      lx.globalAlpha = 1; lx.globalCompositeOperation = "source-over";
      x.drawImage(layer, at.x, at.y, at.w, at.h);
    }
  }

  function controls() {
    const slider = (p, key, label, min, max) => {
      const wrap = document.createElement("label"), input = Object.assign(document.createElement("input"), { type: "range", min, max, value: Math.round(p[key] * 100) });
      input.oninput = () => { p[key] = input.value / 100; draw(); };
      p.inputs[key] = input;
      wrap.append(label, input);
      return wrap;
    };
    $("people").replaceChildren(...people.map((p, i) => {
      const set = document.createElement("fieldset"), title = document.createElement("legend");
      title.textContent = `Person ${i + 1}: ${p.name}`;
      p.inputs = {};
      set.append(title, slider(p, "x", "Left to right", 0, 100), slider(p, "y", "Where the feet go", 40, 110), slider(p, "height", "Size", 20, 120));
      return set;
    }));
  }

  // Opens the chosen files and shows the first frame.
  async function load() {
    if (busy) return;
    const back = $("scene").files[0], files = [...$("clips").files];
    $("record").disabled = true; $("save").hidden = true;
    if (!back || !files.length) return;
    if (files.length > 3) return note("Choose up to three people.");
    busy = true;
    try {
      const el = back.type.startsWith("video") ? await openVideo(back) : await createImageBitmap(back);
      if (el.tagName) { el.muted = true; el.loop = true; }
      scene = { el };
      const w = el.videoWidth || el.width, h = el.videoHeight || el.height, k = Math.min(1, 1280 / Math.max(w, h));
      Object.assign(out, { width: (w * k) & ~1, height: (h * k) & ~1 });
      const green = $("green").checked;
      if (!green) await cutter();
      people = [];
      for (const [i, file] of files.entries()) {
        note(`Finding person ${i + 1}…`);
        const video = await openVideo(file), s = Math.min(1, 480 / Math.max(video.videoWidth, video.videoHeight));
        const c = Math.min(1, 960 / Math.max(video.videoWidth, video.videoHeight));
        const small = canvas(Math.round(video.videoWidth * s), Math.round(video.videoHeight * s)), cut = canvas(Math.round(video.videoWidth * c), Math.round(video.videoHeight * c)), mask = canvas(), layer = canvas();
        const p = { name: file.name, file, video, green, small, cut, mask, layer, sx: small.getContext("2d", { willReadFrequently: true }),
          mx: mask.getContext("2d"), cx: cut.getContext("2d"), lx: layer.getContext("2d"), x: (i + 1) / (files.length + 1), y: 0.95, height: 0.7, box: null };
        // Sample the whole clip, so someone who moves stays the same size and inside the box.
        const length = Number.isFinite(video.duration) ? video.duration : 0;
        for (const share of [0.8, 0.6, 0.4, 0.2, 0]) {
          await seek(video, length * share);
          cutOut(p);
          const probe = canvas(small.width, small.height), q = probe.getContext("2d", { willReadFrequently: true });
          q.drawImage(mask, 0, 0, small.width, small.height);
          p.box = bounds(q.getImageData(0, 0, small.width, small.height).data, small.width, small.height, p.box);
        }
        if (!p.box) throw new Error(`No person was found in ${file.name}.`);
        if ((p.box[2] - p.box[0]) * (p.box[3] - p.box[1]) > 0.97 * small.width * small.height && green) throw new Error(`The background in ${file.name} is not a plain green screen.`);
        people.push(p);
      }
      controls(); draw();
      $("record").disabled = false;
      note("Move each person into place, then record.");
    } catch (e) { people = []; note(e.message); }
    busy = false;
  }
  $("scene").onchange = $("clips").onchange = $("green").onchange = load;
  $("tint").oninput = $("shadow").oninput = draw;

  // Drag a person on the picture.
  let held;
  const point = (e) => { const r = out.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
  out.onpointerdown = (e) => {
    const [px, py] = point(e);
    const p = [...people].sort((a, b) => b.y - a.y).find((p) => {
      const a = layout(p.box, p, out.width, out.height);
      return px * out.width >= a.x && px * out.width <= a.x + a.w && py * out.height >= a.y && py * out.height <= a.y + a.h;
    });
    if (p && !busy) { held = { p, dx: p.x - px, dy: p.y - py }; out.setPointerCapture(e.pointerId); }
  };
  out.onpointermove = (e) => {
    if (!held) return;
    const [px, py] = point(e), { p, dx, dy } = held;
    p.x = clamp(px + dx, 0, 1); p.y = clamp(py + dy, 0.4, 1.1);
    p.inputs.x.value = Math.round(p.x * 100); p.inputs.y.value = Math.round(p.y * 100);
    draw();
  };
  out.onpointerup = out.onpointercancel = () => (held = null);

  $("record").onclick = async () => {
    if (busy || !people.length) return;
    const type = ["video/mp4", "video/webm"].find((t) => window.MediaRecorder?.isTypeSupported(t));
    if (!type) return note("This browser cannot record video. Try Chrome.");
    busy = true;
    const inputs = document.querySelectorAll("input, #record");
    inputs.forEach((i) => (i.disabled = true));
    $("save").hidden = true;
    const all = people.map((p) => p.video).concat(scene.el.tagName ? [scene.el] : []);
    let rec;
    try {
      // Sound comes from the people's clips. Set up while the click is still fresh.
      if (!audio) { const c = new AudioContext(); audio = { c, to: c.createMediaStreamDestination(), seen: new WeakMap() }; }
      await audio.c.resume();
      for (const p of people) if (!audio.seen.has(p.video)) {
        const node = audio.c.createMediaElementSource(p.video);
        node.connect(audio.to);
        audio.seen.set(p.video, node);
      }
      for (const v of all) await seek(v, 0);
      // The video stops with the shortest clip, so nobody freezes. 60 seconds at most.
      const length = Math.min(LONGEST, ...people.map((p) => (Number.isFinite(p.video.duration) ? p.video.duration : LONGEST)));
      const stream = out.captureStream(30);
      for (const t of audio.to.stream.getAudioTracks()) stream.addTrack(t);
      rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 5e6 });
      const chunks = [];
      rec.ondataavailable = (e) => chunks.push(e.data);
      const stopped = new Promise((done) => (rec.onstop = done));
      await Promise.all(all.map((v) => v.play()));
      for (const p of people) cutOut(p);
      draw();
      rec.start();
      note("Recording. Keep this tab open and in front.");
      await new Promise((done, fail) => (function tick() {
        try { for (const p of people) cutOut(p); draw(); } catch (e) { return fail(e); }
        people.some((p) => p.video.ended || p.video.currentTime >= length) ? done() : requestAnimationFrame(tick);
      })());
      rec.stop();
      await stopped;
      if (saved) URL.revokeObjectURL(saved);
      saved = URL.createObjectURL(new Blob(chunks, { type }));
      Object.assign($("save"), { href: saved, download: `people-in-scene.${type.includes("mp4") ? "mp4" : "webm"}`, hidden: false });
      note("Done. Download it and watch it through before you post it.");
    } catch (e) {
      if (rec?.state === "recording") rec.stop();
      note(`Could not record: ${e.message}`);
    }
    for (const v of all) v.pause();
    inputs.forEach((i) => (i.disabled = false));
    busy = false;
  };
})();
