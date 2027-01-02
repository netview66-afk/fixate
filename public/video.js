// Joins clips into one captioned video. It records in real time, so a 30 second ad takes 30 seconds.
const $ = (id) => document.getElementById(id);
const note = (t) => ($("note").textContent = t);
const LONGEST = 14400, FADE = 0.4;
let clips = [], busy = false, made;

const event = (target, name) => new Promise((ok, fail) => {
  target.addEventListener(name, ok, { once: true });
  target.addEventListener("error", () => fail(new Error("Could not open one of the files.")), { once: true });
});

function show() {
  $("list").replaceChildren(...clips.map((clip, i) => {
    const li = document.createElement("li"), caption = document.createElement("input");
    Object.assign(caption, { value: clip.caption, maxLength: 120, placeholder: "Caption (optional)", oninput: () => (clip.caption = caption.value) });
    caption.setAttribute("aria-label", `Caption for clip ${i + 1}`);
    const button = (label, act, off) => Object.assign(document.createElement("button"), { type: "button", textContent: label, disabled: off || busy, onclick: () => { act(); show(); } });
    const move = (to) => () => clips.splice(to, 0, ...clips.splice(i, 1));
    const cut = (key, label) => {
      const wrap = document.createElement("label"), input = Object.assign(document.createElement("input"), { type: "number", min: 0, step: 0.1, value: clip[key] ?? "", oninput: () => (clip[key] = input.value) });
      input.style.width = "6rem";
      wrap.append(`${label} (seconds) `, input);
      return wrap;
    };
    li.append(clip.file.name, caption, cut("start", "Start at"), cut("end", "End at"), button("Move up", move(i - 1), i === 0), button("Move down", move(i + 1), i === clips.length - 1), button("Remove", () => clips.splice(i, 1)));
    return li;
  }));
}
$("clips").onchange = () => {
  clips = [...clips, ...[...$("clips").files].map((file) => ({ file, caption: "" }))].slice(0, 10);
  $("clips").value = "";
  show();
};

// Breaks a caption into lines. Segmenter also handles languages written without spaces.
function lines(c, text, width) {
  const out = [""];
  for (const { segment } of new Intl.Segmenter(undefined, { granularity: "word" }).segment(text)) {
    const next = out.at(-1) + segment;
    if (c.measureText(next).width > width && out.at(-1).trim()) out.push(segment.trimStart());
    else out[out.length - 1] = next;
  }
  return out;
}
function frame(c, video, caption, logo, kit, alpha) {
  const { width: W, height: H } = c.canvas;
  c.fillStyle = "#000"; c.fillRect(0, 0, W, H);
  const style = $("transition").value, p = style === "none" ? 1 : alpha;
  c.globalAlpha = style === "fade" ? p : 1;
  const k = Math.min(W / video.videoWidth, H / video.videoHeight) * (style === "zoom" ? 1.2 - 0.2 * p : 1), w = video.videoWidth * k, h = video.videoHeight * k;
  c.drawImage(video, (W - w) / 2 + (style === "slide" ? (1 - p) * W : 0), (H - h) / 2, w, h);
  c.globalAlpha = 1;
  if (logo) {
    const s = Math.min((W * 0.22) / logo.width, (H * 0.12) / logo.height);
    c.drawImage(logo, 40, H > W ? 200 : 40, logo.width * s, logo.height * s);
  }
  if (!caption.trim()) return;
  c.font = `bold 58px "${kit.font}", sans-serif`;
  c.direction = /^[^\p{L}]*[\p{Script=Arabic}\p{Script=Hebrew}]/u.test(caption) ? "rtl" : "ltr";
  c.textAlign = "center"; c.textBaseline = "middle";
  const rows = lines(c, caption.trim(), W - 160).slice(0, 3), bottom = H - (H > W ? 320 : 60);
  rows.forEach((row, i) => {
    const y = bottom - (rows.length - 1 - i) * 76, wide = Math.min(c.measureText(row).width + 40, W - 80);
    c.fillStyle = "rgba(0,0,0,.65)"; c.fillRect((W - wide) / 2, y - 38, wide, 76);
    c.fillStyle = "#fff"; c.fillText(row, W / 2, y, W - 120);
  });
}

$("make").onclick = async () => {
  if (busy) return;
  if (!clips.length) return note("Add at least one clip.");
  const type = ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/webm;codecs=vp8,opus", "video/webm"].find((t) => window.MediaRecorder?.isTypeSupported(t));
  if (!type) return note("This browser cannot record video. Try a recent Chrome, Edge or Safari.");
  busy = true; $("make").disabled = true; $("save").hidden = $("convert").hidden = true; show();
  const canvas = $("screen"), c = canvas.getContext("2d");
  const audio = new AudioContext(), out = audio.createMediaStreamDestination(), urls = [];
  const link = (file) => urls[urls.push(URL.createObjectURL(file)) - 1];
  let recorder, music;
  try {
    await audio.resume();
    [canvas.width, canvas.height] = $("shape").value.split("x").map(Number);
    const kit = linked ? await template : brandKit.load();
    await brandKit.font(kit).catch(() => {});
    let logo;
    if ($("logo").checked && kit.logo) { logo = new Image(); logo.src = kit.logo; await logo.decode(); }
    const videos = [];
    for (const clip of clips) {
      const video = Object.assign(document.createElement("video"), { playsInline: true, preload: "auto", src: link(clip.file) });
      await event(video, "loadeddata");
      audio.createMediaElementSource(video).connect(out);
      videos.push(video);
    }
    const spans = videos.map((v, i) => ({ from: Number(clips[i].start) || 0, to: Math.min(Number(clips[i].end) || v.duration, v.duration) }));
    const wrong = spans.findIndex((s) => !(s.from >= 0 && s.to - s.from >= 0.5));
    if (wrong >= 0) throw new Error(`Clip ${wrong + 1}: the end must be at least half a second after the start.`);
    const total = spans.reduce((sum, s) => sum + s.to - s.from, 0);
    for (const [i, v] of videos.entries()) if (spans[i].from) { const found = event(v, "seeked"); v.currentTime = spans[i].from; await found; }
    if (total > LONGEST) throw new Error(`The clips add up to ${Math.round(total)} seconds. Keep them within ${LONGEST}.`);
    if ($("music").files[0]) {
      music = Object.assign(new Audio(link($("music").files[0])), { loop: true });
      await event(music, "loadeddata");
      const volume = audio.createGain(); volume.gain.value = 0.3;
      audio.createMediaElementSource(music).connect(volume).connect(out);
    }
    const stream = new MediaStream([...canvas.captureStream(30).getVideoTracks(), ...out.stream.getAudioTracks()]);
    const parts = [];
    recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 6_000_000 });
    recorder.ondataavailable = (e) => parts.push(e.data);
    frame(c, videos[0], clips[0].caption, logo, kit, 0);
    recorder.start();
    music?.play();
    for (const [i, video] of videos.entries()) {
      note(`Recording clip ${i + 1} of ${videos.length}. Keep this tab open and in front.`);
      await video.play();
      await new Promise((done, fail) => {
        const draw = () => {
          if (document.hidden) return fail(new Error("Recording stopped because the tab was hidden. Try again."));
          const { from, to } = spans[i];
          // Fade works at both ends; slide and zoom only as a clip arrives.
          const out = $("transition").value === "fade" ? (to - video.currentTime) / FADE : 1;
          const fade = Math.max(0, Math.min(1, (video.currentTime - from) / FADE, out));
          frame(c, video, clips[i].caption, logo, kit, fade);
          if (video.ended || video.currentTime >= to) { video.pause(); done(); } else requestAnimationFrame(draw);
        };
        draw();
      });
    }
    const stopped = event(recorder, "stop");
    recorder.stop();
    await stopped;
    const blob = new Blob(parts, { type: recorder.mimeType }), ext = type.startsWith("video/mp4") ? "mp4" : "webm";
    Object.assign($("save"), { href: URL.createObjectURL(blob), download: `ad.${ext}`, hidden: false });
    made = blob;
    $("convert").hidden = ext === "mp4" || Boolean(linked);
    if (linked) { $("save").hidden = true; $("send").hidden = false; }
    note(`Done. Your video is ready (${ext.toUpperCase()}).`);
  } catch (e) {
    if (recorder?.state === "recording") recorder.stop();
    note(e.message);
  }
  music?.pause();
  await audio.close();
  urls.forEach((u) => URL.revokeObjectURL(u));
  busy = false; $("make").disabled = false; show();
};

$("convert").onclick = async () => {
  $("convert").disabled = $("make").disabled = true;
  note("Converting on the server. This can take a minute or two.");
  try {
    const r = await fetch("/api/video/mp4", { method: "POST", headers: { "Content-Type": "video/webm" }, body: made });
    if (!r.ok) throw new Error(r.status === 401 ? "Sign in first, then convert." : (await r.json().catch(() => ({}))).error ?? "The server did not answer.");
    Object.assign($("save"), { href: URL.createObjectURL(await r.blob()), download: "ad.mp4" });
    $("convert").hidden = true;
    note("Your MP4 is ready.");
  } catch (e) { note(e.message); }
  $("convert").disabled = $("make").disabled = false;
};

// ---- approval ----
const linked = new URLSearchParams(location.search).get("t");
async function server(path, options) {
  const r = await fetch(path, options);
  if (!r.ok) throw new Error(r.status === 401 ? "Sign in first." : (await r.json().catch(() => ({}))).error ?? "The server did not answer.");
  return r;
}
const el = (tag, props) => Object.assign(document.createElement(tag), props);
const player = async (path) => el("video", { controls: true, playsInline: true, style: "max-width:100%;max-height:50vh", src: URL.createObjectURL(await (await server(path)).blob()) });
const template = linked && server(`/api/templates/${encodeURIComponent(linked)}`).then(async (r) => (await r.json()).kit);
template?.catch((e) => { note(e.message); $("make").disabled = true; });
const mine = () => { try { return JSON.parse(localStorage.getItem(`videoSent:${linked}`)) ?? []; } catch { return []; } };
if (linked) { $("waiting").hidden = true; $("check").hidden = false; }

$("submit").onclick = async () => {
  if (busy || !made || !$("from").value.trim()) return note("Add your name and make a video first.");
  $("submit").disabled = true;
  note("Sending…");
  try {
    const r = await server(`/api/templates/${encodeURIComponent(linked)}/videos?from=${encodeURIComponent($("from").value)}`, { method: "POST", headers: { "Content-Type": made.type }, body: made });
    const { id } = await r.json();
    try { localStorage.setItem(`videoSent:${linked}`, JSON.stringify([id, ...mine()].slice(0, 10))); } catch {}
    $("send").hidden = true;
    note("Sent for approval.");
  } catch (e) { note(e.message); }
  $("submit").disabled = false;
};
$("check").onclick = async () => {
  const boxes = await Promise.all(mine().map(async (id, i) => {
    const box = el("div", {});
    try {
      const { status, reason } = await (await server(`/api/videos/${id}`)).json();
      box.append(el("p", { textContent: `Video ${i + 1} (newest first): ${status}${reason ? `. ${reason}` : ""}` }));
      if (status === "approved") {
        const video = await player(`/api/videos/${id}/file`);
        box.append(video, el("a", { href: video.src, textContent: "Download", download: "ad" }));
      }
    } catch (e) { box.append(el("p", { textContent: e.message })); }
    return box;
  }));
  $("review").replaceChildren(...boxes);
  if (!boxes.length) note("You have not sent a video from this browser.");
};
$("waiting").onclick = async () => {
  try {
    const { waiting } = await (await server("/api/videos")).json();
    note(waiting.length ? "" : "Nothing is waiting.");
    $("review").replaceChildren();
    for (const item of waiting) {
      const box = el("div", {}), reason = el("input", { placeholder: "Reason, if rejecting", maxLength: 200 });
      const decide = (label, approve) => el("button", { type: "button", textContent: label, onclick: async () => {
        try { await server(`/api/videos/${item.id}/decision`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ approve, reason: reason.value }) }); box.remove(); }
        catch (e) { note(e.message); }
      } });
      box.append(el("p", { textContent: `From ${item.sender}` }), await player(`/api/videos/${item.id}/review`), decide("Approve", true), reason, decide("Reject", false));
      $("review").append(box);
    }
  } catch (e) { note(e.message); }
};
