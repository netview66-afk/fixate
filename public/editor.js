const $ = (id) => document.getElementById(id);
const video = $("video");
let file, info, frame, pending, last, busy = false, marks = [], history = [], request = "";

async function api(path, body) {
  const r = await fetch(path, body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  let data = await r.json().catch(() => ({})), status = r.status;
  // Long renders answer with a job to check on.
  if (data.job) {
    const url = `/api/studio/job/${data.job}`;
    do {
      await new Promise((done) => setTimeout(done, 3000));
      const next = await fetch(url).catch((e) => { if (e.message === "Stopped.") throw e; return null; });
      status = next?.status ?? 202; // a dropped connection is tried again
      data = (await next?.json().catch(() => ({}))) ?? {};
    } while (status === 202);
  }
  if (status === 410) uploads = new WeakMap(); // send the files again next time
  if (status >= 400) throw new Error(data.error ?? (status === 401 ? "Sign in again, then retry."
    : status >= 500 ? `The server could not finish that (error ${status}). Try again in a minute, and check your credits before repeating a paid edit.`
    : `That request did not work (error ${status}). Reload the page and try again.`));
  return data;
}
// Large files go up once, as they are, and are then referred to by id.
let uploads = new WeakMap();
async function upload(blob) {
  const had = uploads.get(blob);
  if (had && Date.now() - had.at < 1_800_000) return had.ref;
  const r = await fetch("/api/studio/upload", { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: blob });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(r.status === 401 ? "Sign in first." : data.error ?? "The upload failed.");
  const ref = { file: data.id };
  uploads.set(blob, { ref, at: Date.now() });
  return ref;
}
// Results arrive as a link, or inline when they come straight from the AI.
const source = (out) => out.url ?? `data:${out.mime};base64,${out.data}`;
api("/api/studio/info").then((d) => {
  info = d;
  $("account").textContent = d.ready ? `Photo or single frame: ${d.photo} credits. Video clip: ${d.video} credits (over 10 seconds: ${Math.ceil(d.video * 1.5)}).` : "The AI editor is not available.";
  update();
}).catch(() => ($("account").innerHTML = '<a href="signin.html?next=editor.html">Sign in</a> to use the editor.'));

const isVideo = () => file?.type.startsWith("video/");
function update() {
  const on = Boolean(info?.ready && file) && !busy;
  $("one").disabled = !on;
  $("apply").disabled = !on || !marks.length;
  $("file").disabled = busy;
  $("removeFile").hidden = !file;
  $("quick").hidden = !file;
  $("quickVideo").hidden = !file || !isVideo();
  for (const b of document.querySelectorAll("#quick button")) b.disabled = busy;
  $("quickUndo").disabled = busy || !history.length;
  $("removeFile").disabled = busy;
  $("addLayer").disabled = !on;
  $("addLayer").textContent = info ? `Add as new layer (${info.photo} credits)` : "Add as new layer";
  for (const id of ["exportVideo", "restore", "runPlan"]) $(id).disabled = busy;
}

function open(next) {
  const dt = new DataTransfer();
  dt.items.add(next);
  $("file").files = dt.files;
  load_();
}
$("file").onchange = () => { history = []; layers.reset(); load_(); };
$("removeFile").onclick = async () => {
  if (await askUser("Remove this file and start again?", { text: "Download anything you want to keep first.", ok: "Remove file", danger: true })) {
    try { await window.saveProject?.(); } catch { // the latest changes stay under Projects
      if (!(await askUser("Project not saved", { text: "Your latest changes could not be saved. Remove the file anyway?", ok: "Remove anyway", cancel: "Keep file", danger: true }))) return;
    }
    location.replace("editor.html");
  }
};
// Free buttons. Each result replaces the open file, and Undo brings the old one back.
async function basic(ops) {
  if (!file || busy) return;
  busy = true;
  update();
  $("quickNote").textContent = "Editing…";
  try {
    const kind = isVideo() ? "video" : "photo";
    const out = await api("/api/studio/basic", { kind, data: await upload(file), ops });
    const blob = await (await fetch(source(out))).blob();
    history.push(file);
    busy = false;
    open(new File([blob], kind === "video" ? "edited.mp4" : "edited.png", { type: kind === "video" ? "video/mp4" : "image/png" }));
    $("quickNote").textContent = "Done. “Undo last file edit” brings back the previous version. Check any text or layers you added.";
  } catch (e) { $("quickNote").textContent = e.message; }
  busy = false;
  update();
}
$("quickUndo").onclick = () => { if (history.length && !busy) { open(history.pop()); $("quickNote").textContent = "Previous version restored."; } };
for (const b of document.querySelectorAll("#quick [data-op]")) b.onclick = () => basic([JSON.parse(b.dataset.op)]);
for (const [id, op] of [["keepPart", "trim"], ["cutPart", "cut"]])
  $(id).onclick = () => basic([{ op, start: Number($("from").value), end: Number($("to").value || video.duration) }]);
$("fromHere").onclick = () => ($("from").value = video.currentTime.toFixed(1));
$("toHere").onclick = () => ($("to").value = video.currentTime.toFixed(1));
// Drag a box over the picture or video, then apply it.
let cropLayer, cropBox;
function endCrop() {
  cropLayer?.remove();
  cropLayer = cropBox = undefined;
  $("applyCrop").hidden = $("cancelCrop").hidden = true;
}
$("cancelCrop").onclick = endCrop;
$("applyCrop").onclick = () => { const box = cropBox; endCrop(); if (box) basic([{ op: "area", ...box }]); };
$("dragCrop").onclick = () => {
  endCrop();
  const media = isVideo() ? video : $("photo"), shown = [$("stage"), video, $("photo"), $("pick")].find((e) => e && e.getBoundingClientRect().width) ?? media;
  shown.scrollIntoView({ block: "nearest" });
  // Where the picture itself is, leaving out any empty bars around it.
  const r = shown.getBoundingClientRect(), W = media.videoWidth || media.naturalWidth, H = media.videoHeight || media.naturalHeight;
  if (!W || !r.width) return ($("quickNote").textContent = "Wait for the file to finish loading.");
  const k = Math.min(r.width / W, r.height / H), w = W * k, h = H * k;
  cropLayer = document.createElement("div");
  cropLayer.id = "cropLayer";
  cropLayer.style.cssText = `position:fixed;left:${r.left + (r.width - w) / 2}px;top:${r.top + (r.height - h) / 2}px;width:${w}px;height:${h}px;z-index:50;cursor:crosshair;touch-action:none;overflow:hidden`;
  const frame = document.createElement("div");
  frame.style.cssText = "position:absolute;border:2px solid #fff;box-shadow:0 0 0 9999px rgba(0,0,0,.55);display:none";
  cropLayer.append(frame);
  document.body.append(cropLayer);
  let from;
  const at = (e) => { const b = cropLayer.getBoundingClientRect(); return [Math.min(1, Math.max(0, (e.clientX - b.left) / b.width)), Math.min(1, Math.max(0, (e.clientY - b.top) / b.height))]; };
  cropLayer.onpointerdown = (e) => { from = at(e); cropLayer.setPointerCapture(e.pointerId); };
  cropLayer.onpointermove = (e) => {
    if (!from) return;
    const to = at(e);
    cropBox = { x: Math.min(from[0], to[0]), y: Math.min(from[1], to[1]), w: Math.abs(to[0] - from[0]), h: Math.abs(to[1] - from[1]) };
    Object.assign(frame.style, { display: "block", left: `${cropBox.x * 100}%`, top: `${cropBox.y * 100}%`, width: `${cropBox.w * 100}%`, height: `${cropBox.h * 100}%` });
  };
  cropLayer.onpointerup = () => {
    from = undefined;
    if (cropBox && (cropBox.w < 0.05 || cropBox.h < 0.05)) { cropBox = undefined; frame.style.display = "none"; }
    $("applyCrop").hidden = !cropBox;
  };
  $("cancelCrop").hidden = false;
  $("quickNote").textContent = "Drag across the part you want to keep.";
};
// The box would be in the wrong place after the page moves or the file changes.
addEventListener("resize", endCrop);
addEventListener("scroll", endCrop, true);
addEventListener("keydown", (e) => { if (e.key === "Escape") endCrop(); });
$("file").addEventListener("change", endCrop);
$("undo").onclick = () => { if (history.length && !busy) open(history.pop()); };

function load_() {
  file = $("file").files[0];
  pending = last = undefined;
  request = "";
  $("planBox").hidden = true;
  $("undo").disabled = !history.length;
  marks = [];
  frame = undefined;
  area.reset();
  layers.baseChanged();
  $("insert").hidden = true;
  render();
  $("result").replaceChildren();
  $("note").textContent = "";
  const max = info?.maxMB ?? 100;
  if (file && file.size > max * 1e6) { $("note").textContent = `Use a file under ${max} MB.`; file = undefined; }
  const v = isVideo();
  for (const id of ["video", "frames", "videoActions", "apply"]) $(id).hidden = !v;
  $("photo").hidden = true; // photos are shown in the area picker
  $("choose").hidden = !v;
  $("one").textContent = v ? "Edit only this frame" : "Edit photo";
  if (file) (v ? video : $("photo")).src = URL.createObjectURL(file);
  update();
};
$("photo").onload = () => area.show($("photo"));
$("choose").onclick = () => { video.pause(); area.show(video); };
$("clearBox").onclick = () => area.clear();
video.onloadedmetadata = () => {
  // Recorded files may not state their length; seeking past the end makes the browser work it out.
  if (video.duration === Infinity) { video.ondurationchange = () => { if (Number.isFinite(video.duration)) { video.ondurationchange = null; video.currentTime = 0; video.onloadedmetadata(); } }; video.currentTime = 1e9; return; }
  $("seek").max = video.duration;
  if (video.duration > 14400) {
    $("note").textContent = "Videos must be 4 hours or less.";
    file = undefined;
    update();
  }
};
// A newly loaded video's first frame may not be drawable until it is sought, which would leave the layers on a blank picture.
video.addEventListener("loadeddata", () => { if (!video.currentTime && Number.isFinite(video.duration)) video.currentTime = 0.001; });
video.ontimeupdate = () => {
  $("seek").value = video.currentTime;
  $("time").textContent = `${video.currentTime.toFixed(2)} s`;
};
const go = (t) => { video.pause(); video.currentTime = Math.min(Math.max(t, 0), video.duration || 0); };
$("seek").oninput = () => go(Number($("seek").value));
$("prev").onclick = () => go(video.currentTime - 1 / 30);
$("next").onclick = () => go(video.currentTime + 1 / 30);

function render() {
  $("marks").replaceChildren(...marks.map((m, i) => {
    const li = document.createElement("li"), del = document.createElement("button");
    li.textContent = `${m.at === null ? "Whole clip" : `From ${m.at.toFixed(2)} s`}: ${m.text} `;
    del.type = "button";
    del.textContent = "Remove";
    del.onclick = () => { marks.splice(i, 1); render(); update(); };
    li.append(del);
    return li;
  }));
}
function add(at) {
  if (moved()) return;
  const text = $("prompt").value.trim();
  if (!text || !isVideo()) return ($("note").textContent = "Type what should happen first.");
  if (marks.length >= 3) return ($("note").textContent = "Use up to 3 marks per edit.");
  marks.push({ at, text });
  $("prompt").value = "";
  render();
  update();
}
$("mark").onclick = () => add(video.currentTime);
$("whole").onclick = () => add(null);

const base64 = (blob) => new Promise((done) => {
  const r = new FileReader();
  r.onload = () => done(r.result.split(",")[1]);
  r.readAsDataURL(blob);
});

const load = (src) => new Promise((done, fail) => { const i = new Image(); i.onload = () => done(i); i.onerror = fail; i.src = src; });
const snapshot = (el) => {
  const c = document.createElement("canvas");
  c.width = el.videoWidth || el.naturalWidth;
  c.height = el.videoHeight || el.naturalHeight;
  c.getContext("2d").drawImage(el, 0, 0);
  return c;
};

function show(out, kind, before) {
  const url = source(out);
  const el = document.createElement(kind === "video" ? "video" : "img");
  el.src = url;
  el.controls = true;
  const a = document.createElement("a");
  a.href = url;
  a.download = `edited.${out.mime.split("/")[1]}`;
  a.textContent = "Download";
  $("result").replaceChildren(el, document.createElement("br"), a);
  if (before) {
    const compare = document.createElement("button"), after = el.src;
    compare.type = "button";
    compare.textContent = "Hold to see the original";
    compare.onpointerdown = () => (el.src = before);
    compare.onpointerup = compare.onpointerleave = () => (el.src = after);
    $("result").append(" ", compare);
  }
  // Lets the person carry on editing the new video.
  const again = document.createElement("button");
  again.type = "button";
  again.textContent = "Keep and continue editing";
  again.onclick = async () => {
    const got = await fetch(url);
    if (!got.ok) return ($("note").textContent = "That result has expired. Make it again.");
    const blob = await got.blob();
    history.push(file);
    open(new File([blob], `edited.${out.mime.split("/")[1]}`, { type: out.mime }));
  };
  $("result").append(" ", again);
}

// The one path every long AI video edit takes: cut, edit each piece, join over the original sound.
// Temporary failures are tried again. Finished pieces are kept by the server, so nothing is paid for twice.
const TEMPORARY = /wait for your current edit|busy or not responding|try again in a minute|server could not finish|failed to fetch|network|could not reach/i;
async function steady(work) {
  for (let attempt = 1; ; attempt++) {
    try { return await work(); } catch (e) {
      if (attempt === 4 || !TEMPORARY.test(e.message)) throw e;
      $("note").textContent = `That did not go through. Trying again (${attempt} of 3)…`;
      await new Promise((done) => setTimeout(done, attempt * 10_000));
    }
  }
}
const asBlob = async (out) => (await fetch(out.url ?? `data:${out.mime};base64,${out.data}`)).blob();

// Cuts out from–to, hands each piece of it to work(), and puts the video back together.
async function inPieces(blob, from, to, work, agree, ranges) {
  $("note").textContent = "Cutting your video into pieces…";
  const source = await upload(blob), { parts } = await api("/api/studio/split", { video: source, from, to, ranges });
  const total = parts.filter((p) => p.edit).length;
  if (agree && !(await agree(total))) return null;
  let done = 0, stopped = "";
  const changed = [];
  const ready = [];
  for (const p of parts) {
    let piece = await asBlob(p.file);
    if (p.edit && !stopped) {
      $("note").textContent = `Editing piece ${done + 1} of ${total}. Keep this page open.`;
      try {
        piece = await work(piece, p);
        done++;
        changed[ready.length] = true;
      } catch (e) { stopped = e.message; } // pieces already paid for are kept
    }
    ready.push({ file: await upload(piece), start: p.start, end: p.end, edit: Boolean(changed[ready.length]) });
  }
  if (!done) throw new Error(stopped);
  $("note").textContent = "Joining the pieces…";
  return { source, done, total, stopped, out: await steady(() => api("/api/studio/rejoin", { video: source, parts: ready })) };
}

// For tools that follow one thing through a video: they work on the shot it is in, and the rest is left alone.
async function oneShot(media, at) {
  const source = await upload(media), { parts } = await api("/api/studio/split", { video: source, at });
  const mine = parts.find((p) => p.edit), piece = await asBlob(mine.file);
  return {
    clip: new File([piece], "shot.mp4", { type: "video/mp4" }), start: mine.start, end: mine.end,
    async back(changed) {
      const ready = [];
      for (const p of parts) ready.push({ file: await upload(p === mine ? changed : await asBlob(p.file)), start: p.start, end: p.end });
      const out = await steady(() => api("/api/studio/rejoin", { video: source, parts: ready }));
      return new File([await asBlob(out)], "changed.mp4", { type: "video/mp4" });
    },
  };
}

async function longEdit(blob, prompt) {
  const only = globalThis.editRanges; // stretches another tool has already picked out
  globalThis.editRanges = undefined;
  const said = /\bfrom (\d+(?:\.\d+)?) ?s(?:ec(?:ond)?s?)? (?:to|until) (\d+(?:\.\d+)?) ?s/i.exec(prompt);
  const [from, to] = said ? [Number(said[1]), Number(said[2])] : [0, video.duration];
  // The box is read before any work, so it cannot change half way.
  const mask = area.box ? area.maskData(video.videoWidth, video.videoHeight) : null, width = video.videoWidth, height = video.videoHeight;
  const ask = `${prompt}${area.hint()}\n(This is one part of a longer video. Apply the change the same way in every part.)`;
  const made = await inPieces(blob, from, to,
    async (piece) => {
      const data = await base64(piece);
      return asBlob(await steady(() => api("/api/studio/edit", { kind: "video", mime: "video/mp4", data, prompt: ask, reuse: true, keep: !mask })));
    },
    (total) => askUser(`This needs ${total} AI video edits, one for each piece of up to 10 seconds, and each is charged. Pieces already made from this same request are free. Continue?`), only);
  if (!made) return ($("note").textContent = "Nothing was charged.");
  let { out } = made;
  if (mask) {
    $("note").textContent = "Keeping everything outside your box original…";
    try {
      const edited = await upload(await asBlob(out));
      out = await steady(() => api("/api/studio/blend", { video: made.source, edited, mask, width, height }));
    } catch (e) {
      show(out, "video"); // never lose a paid result
      throw new Error(`${e.message} This is the unblended result.`);
    }
  }
  show(out, "video");
  $("note").textContent = made.stopped
    ? `${made.done} of ${made.total} pieces were edited: ${made.stopped} The rest are your original. Run the same request again to finish; finished pieces are free.`
    : "Check the joins between pieces before you use it.";
}

async function send(kind, mime, blob, prompt, at, original) {
  busy = true;
  update();
  $("note").textContent = "Editing. This can take a few minutes. Keep this page open.";
  try {
    if (kind === "video" && (video.duration > 15.5 || blob.size > 18e6)) {
      await longEdit(blob, prompt);
      busy = false;
      return update();
    }
    // A photo is never refused for its size: the AI gets a smaller copy and the result goes back on the original.
    let data, type = mime;
    if (kind === "photo" && original) { data = keepOriginal.smaller(original); type = "image/jpeg"; }
    else {
      if (blob.size > 18e6) throw new Error("AI edits work on files under 18 MB. Layers, text, sound and captions take larger ones.");
      data = await base64(blob);
    }
    // Words in quotes are never left to the AI to spell: it leaves the space blank and the editor writes them.
    const words = kind === "photo" ? /["“]([^"”]{1,60})["”]/.exec(prompt)?.[1] : undefined;
    const ask = words ? `${prompt.replace(/["“][^"”]*["”]/g, "the words")}\nDo not write any letters or numbers. Leave the space where the words belong plain and blank.` : prompt;
    const out = await api("/api/studio/edit", { kind, mime: type, prompt: ask + area.hint(), data, keep: kind === "video" && !area.box,
      words: Boolean(words), protect: kind === "photo" && !area.box && !/\b(text|words?|logo|label|sign|price|name|letter(s|ing)?|writing|brand)\b/i.test(prompt) });
    if (kind === "photo") {
      let full = `data:${out.mime};base64,${out.data}`, patch = out.data;
      if (area.box) {
        const cut = area.patch(original, await load(full)), merged = snapshot(await load(original.toDataURL()));
        merged.getContext("2d").drawImage(cut, 0, 0);
        full = merged.toDataURL("image/png");
        patch = cut.toDataURL("image/png").split(",")[1];
        out.mime = "image/png";
        out.data = full.split(",")[1];
      }
      let kept;
      // Writes the words onto a finished picture, or says that there was no clear place for them.
      const addWords = (c) => { if (words && out.blank) keepOriginal.write(c, words, out.blank); };
      if (!area.box) {
        const result = await load(full);
        kept = keepOriginal.merge(original, result, out.protect);
        if (kept) {
          addWords(kept.canvas);
          out.mime = "image/png";
          out.data = patch = kept.canvas.toDataURL("image/png").split(",")[1];
        }
      }
      if (!kept && words && out.blank) {
        const c = snapshot(await load(`data:${out.mime};base64,${out.data}`));
        addWords(c);
        out.mime = "image/png";
        out.data = patch = c.toDataURL("image/png").split(",")[1];
      }
      show(out, kind, original.toDataURL());
      if (words && !out.blank) throw new Error(`The picture is ready, but there was no clear place for “${words}”. Add it with the Text tool.`);
      if (kept) {
        // The AI's own version stays one press away, in case the editor kept too much.
        const whole = Object.assign(document.createElement("button"), { type: "button", textContent: "Use the AI’s whole picture instead" });
        whole.onclick = () => show({ mime: full.slice(5, full.indexOf(";")), data: full.split(",")[1] }, kind, original.toDataURL());
        $("result").append(" ", whole);
      }
      if (at !== undefined) {
        frame = { at, image: patch };
        $("insert").hidden = false;
      }
    } else if (area.box) {
      $("note").textContent = "Keeping everything outside your box original…";
      try {
        show(await api("/api/studio/blend", { video: await upload(file), edited: out.data, mask: area.maskData(video.videoWidth, video.videoHeight), width: video.videoWidth, height: video.videoHeight }), kind);
      } catch (e) {
        show(out, kind); // never lose a paid result
        throw new Error(`${e.message} This is the unblended result.`);
      }
    } else {
      show(out, kind);
      if (out.whole) {
        const whole = Object.assign(document.createElement("button"), { type: "button", textContent: "Use the AI’s whole clip instead" });
        whole.onclick = () => show({ mime: "video/mp4", data: out.whole }, kind);
        $("result").append(" ", whole);
      }
    }
    $("note").textContent = out.garbled?.length ? `Check the words before you use it: ${out.garbled.join("; ")}` : "Check the result before you use it.";
  } catch (e) { $("note").textContent = e.message; }
  busy = false;
  update();
}

// Draws the outline for placement words or a follow-up. Returns a message for the person.
function locate() {
  const text = $("prompt").value.trim();
  const step = placeWords.adjust(text), spot = step ?? placeWords.position(text);
  if (!file) return "Add a file first.";
  if (step && !request) return "Say what to add first, then move it.";
  if ($("areaBox").hidden) {
    const el = isVideo() ? video : $("photo");
    if (!(el.videoWidth || el.naturalWidth)) return "Wait for the file to load.";
    video.pause();
    area.show(el);
  }
  if (area.box) return "Your box sets the spot. Remove it to place by words.";
  if (!spot && !area.point) return "Tap the picture, or name a spot such as “top left”.";
  if (!step) request = text;
  area.place(spot ?? {});
  $("prompt").value = request; // the box always shows what will be made
  return "The dashed outline is a guide. Say “a bit higher” or “smaller”, or tap elsewhere.";
}
$("where").onclick = () => { if (!layers.command($("prompt").value)) $("note").textContent = locate(); };
// A follow-up only moves the outline, so it is never sent (or charged) as an edit.
function moved() {
  const text = $("prompt").value.trim();
  if (layers.command(text)) return true;
  if (placeWords.adjust(text)) { $("note").textContent = locate(); return true; }
  // New words that name a spot replace an older outline.
  if (area.placed && text !== request && placeWords.position(text)) locate();
  return false;
}

$("one").onclick = () => {
  if (moved()) return;
  const prompt = $("prompt").value.trim();
  if (!prompt) return ($("note").textContent = "Type what to change.");
  if (!isVideo()) return send("photo", file.type, file, prompt, undefined, snapshot($("photo")));
  video.pause();
  const at = video.currentTime;
  const c = document.createElement("canvas");
  c.width = video.videoWidth;
  c.height = video.videoHeight;
  c.getContext("2d").drawImage(video, 0, 0);
  c.toBlob((b) => send("photo", "image/png", b, prompt, at, c), "image/png");
};
$("apply").onclick = () => send("video", file.type, file,
  marks.map((m) => (m.at === null ? `Throughout the video: ${m.text}` : `Starting at ${m.at.toFixed(1)} seconds: ${m.text}`)).join("\n"));

$("put").onclick = async () => {
  if (!frame || busy) return;
  busy = true;
  update();
  $("put").disabled = true;
  $("note").textContent = "Putting the frame into your video…";
  try {
    const insert = async (clip, at) => api("/api/studio/insert", { video: await upload(clip), image: frame.image, at, hold: Number($("hold").value), width: video.videoWidth, height: video.videoHeight });
    if (video.duration <= 10.5) show(await insert(file, frame.at), "video");
    else {
      const from = Math.max(0, Math.min(frame.at - 4, video.duration - 10));
      show((await inPieces(file, from, from + 10, async (piece, p) => asBlob(await insert(piece, frame.at - p.start)))).out, "video");
    }
    $("note").textContent = "Done. Play it to check.";
  } catch (e) { $("note").textContent = e.message; }
  busy = false;
  $("put").disabled = false;
  update();
};

const words = (o) => ({
  trim: () => `Keep ${o.start}s to ${o.end}s`, speed: () => `Speed ${o.factor}×`, mute: () => "Remove the sound",
  crop: () => `Crop to ${o.aspect} from the center`, resize: () => `Resize to ${o.width}px wide`, rotate: () => `Rotate ${o.degrees}°`,
  flip: () => `Flip ${o.direction}`, color: () => `Brightness ${o.brightness}, contrast ${o.contrast}, saturation ${o.saturation}`,
  text: () => `Add “${o.text}” at the ${o.position}`,
})[o.op]();
$("prompt").addEventListener("input", () => { pending = undefined; $("planBox").hidden = true; });

$("plan").onclick = async () => {
  if (!file || busy) return ($("note").textContent = "Add a file first.");
  if (layers.command($("prompt").value)) return;
  busy = true;
  update();
  $("note").textContent = "Reading your request…";
  try {
    const out = await api("/api/studio/plan", { prompt: $("prompt").value, kind: isVideo() ? "video" : "photo", previous: last, point: area.takeTap() });
    if (out.ops.length) last = out.ops;
    pending = out.ops.length ? out.ops : undefined;
    $("steps").replaceChildren(...out.ops.map((o) => Object.assign(document.createElement("li"), { textContent: words(o) })));
    $("planBox").hidden = !pending;
    $("runPlan").textContent = `Apply these steps (${out.price} credits)`;
    $("note").textContent = pending ? "Check the steps, then apply." : "That needs generative AI. Use the other edit buttons.";
    $("preview").hidden = true;
    if (pending) {
      const still = snapshot(isVideo() ? video : $("photo"));
      const look = await api("/api/studio/preview", { data: still.toDataURL("image/jpeg", 0.9).split(",")[1], ops: pending });
      $("preview").src = `data:${look.mime};base64,${look.data}`;
      $("preview").hidden = false;
    }
  } catch (e) { $("note").textContent = e.message; }
  busy = false;
  update();
};

$("runPlan").onclick = async () => {
  if (!pending || busy) return;
  busy = true;
  update();
  $("note").textContent = "Editing…";
  try {
    const kind = isVideo() ? "video" : "photo";
    const before = kind === "photo" ? $("photo").src : undefined;
    show(await api("/api/studio/exact", { kind, data: await upload(file), ops: pending }), kind, before);
    $("note").textContent = "Done. Keep it to carry on editing.";
  } catch (e) { $("note").textContent = e.message; }
  busy = false;
  update();
};
