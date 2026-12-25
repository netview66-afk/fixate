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
      const next = await fetch(url).catch(() => null);
      status = next?.status ?? 202; // a dropped connection is tried again
      data = (await next?.json().catch(() => ({}))) ?? {};
    } while (status === 202);
  }
  if (status === 410) uploads = new WeakMap(); // send the files again next time
  if (status >= 400) throw new Error(data.error ?? "Something went wrong.");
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
  $("account").textContent = d.ready ? `Photo or single frame: ${d.photo} credits. Video clip: ${d.video} credits.` : "The AI editor is not available.";
  update();
}).catch(() => ($("account").innerHTML = '<a href="signin.html?next=editor.html">Sign in</a> to use the editor.'));

const isVideo = () => file?.type.startsWith("video/");
function update() {
  const on = Boolean(info?.ready && file) && !busy;
  $("one").disabled = !on;
  $("apply").disabled = !on || !marks.length;
  $("file").disabled = busy;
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

async function send(kind, mime, blob, prompt, at, original) {
  busy = true;
  update();
  $("note").textContent = "Editing. This can take a few minutes. Keep this page open.";
  try {
    if (kind === "video" && video.duration > 10.5) throw new Error("AI video edits work on up to 10 seconds. Trim first. Layers, text and the timeline take longer ones.");
    if (blob.size > 18e6) throw new Error("AI edits work on files under 18 MB. Layers, text, sound and captions take larger ones.");
    const out = await api("/api/studio/edit", { kind, mime, prompt: prompt + area.hint(), data: await base64(blob) });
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
      show(out, kind, original.toDataURL());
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
    } else show(out, kind);
    $("note").textContent = "Check the result before you use it.";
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
    if (video.duration > 10.5) throw new Error("AI video edits work on up to 10 seconds. Trim first. Layers, text and the timeline take longer ones.");
    const out = await api("/api/studio/insert", { video: await upload(file), image: frame.image, at: frame.at, hold: Number($("hold").value), width: video.videoWidth, height: video.videoHeight });
    show(out, "video");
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
