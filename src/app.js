import { createDecartClient, models } from "@decartai/sdk";
import { after, every, cancel } from "../public/ticker.js";
import { watchSync, due, tuner, adaptQuality, QUALITY } from "../public/lipsync.js";
let unwatch; // stops the lip sync measurement

const $ = (id) => document.getElementById(id);
const model = models.realtime("lucy-latest");
const remote = document.createElement("video");
remote.muted = true;
remote.playsInline = true;
let session, camera, timer, savedDelay;
const plain = () => $("mode").value === "original"; // your real camera, no AI filter: free and instant
let signedIn = false;
const booking = new URLSearchParams(location.search).get("booking"); // a booked session, already paid for
let unavailable = ""; // why the chosen mode cannot start, if it cannot
const OFF = {
  decart: "Photo mode is not available.",
  joy: "Styles Plus is not available.",
  styles: "Styles is not available.",
  character: "Character mode is not available.",
};

const status = (text) => ($("status").textContent = text);

// The label is drawn into the picture itself, on both the preview and the call window.
function paint(win, canvas) {
  const ctx = canvas.getContext("2d");
  let timer, lastVideo = -Infinity;
  const frame = () => {
    if (win.closed) return;
    const w = remote.videoWidth || 1280, h = remote.videoHeight || 720;
    if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
    ctx.fillStyle = "#10171d";
    ctx.fillRect(0, 0, w, h);
    // The "Your live picture appears here" message is shown once, by the CSS
    // placeholder over the canvas (.screen::before) — not drawn again here.
    if (session && remote.videoWidth) {
      ctx.drawImage(remote, 0, 0, w, h);
    }
    // Label only realistic photo/prompt edits; preset styles have none.
    if (session && remote.videoWidth && $("mode").value === "decart") {
      const size = Math.round(h / 24);
      ctx.font = `600 ${size}px sans-serif`;
      ctx.fillStyle = "rgba(0,0,0,.65)";
      ctx.fillRect(size, h - size * 2.6, ctx.measureText("AI-edited").width + size, size * 1.6);
      ctx.fillStyle = "#fff";
      ctx.fillText("AI-edited", size * 1.5, h - size * 1.45);
    }
    // The preview keeps painting in a background tab, because the platform stream copies it.
    globalThis.liveOverlay?.(canvas, ctx, w, h); // scenes and overlays, part of the picture itself
    globalThis.liveSubtitles?.(ctx, w, h);
    if (win === window) {
      canvas.dispatchEvent(new Event("painted")); // calls copy the picture now, not on their own clock
      // The timer only fills in when no video frames arrive, such as in a background tab.
      cancel(timer);
      timer = after(frame, performance.now() - lastVideo < 100 ? 100 : 1000 / 30);
    } else win.requestAnimationFrame(frame);
  };
  // Draw each video frame as it arrives instead of waiting for the next tick.
  if (win === window && remote.requestVideoFrameCallback) {
    const arrived = () => { lastVideo = performance.now(); frame(); remote.requestVideoFrameCallback(arrived); };
    remote.requestVideoFrameCallback(arrived);
  }
  frame();
}
paint(window, $("preview"));

async function api(path, body) {
  const res = await fetch(path, body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data;
}
async function account() {
  let me;
  try { me = await api("/api/me"); } catch { me = null; }
  let ready = me?.ready;
  if (!ready) try { ready = await api("/api/modes"); } catch { ready = null; }
  signedIn = !!me;
  $("welcome").hidden = !!me;
  $("wallet").hidden = $("logout").hidden = !me;
  unavailable = !booking && !plain() && ready && !ready[$("mode").value] ? OFF[$("mode").value] : "";
  if (document.body.dataset.state === "idle") {
    $("start").disabled = !!(me && unavailable);
    status((me && unavailable) || "Ready when you are");
  }
  if (!me) return ($("balance").textContent = "");
  $("balance").textContent = me.unlimited ? "Unlimited (testing)" : `${me.credits.toLocaleString()} credits`;
  $("balance").title = me.email;
  const rate = me.rates[$("mode").value] || 0;
  $("balance").classList.toggle("low", !plain() && !me.unlimited && me.credits < rate * 5);
  $("rates").textContent = unavailable || (plain() ? "No filter uses no credits. Viewers see your real camera." : `This mode uses ${rate} credits a minute.`);
  for (const btn of document.querySelectorAll("[data-credits]"))
    btn.textContent = `${Number(btn.dataset.credits).toLocaleString()} credits, $${(btn.dataset.credits * me.usdPerCredit).toFixed(2)}`;
  $("history").replaceChildren(...(me.payments.length ? me.payments : [null]).map((p) => {
    const li = document.createElement("li");
    li.textContent = p ? `${p.credits} credits, $${(p.amount / 100).toFixed(2)}` : "No purchases yet";
    return li;
  }));
}
for (const btn of document.querySelectorAll("[data-credits]"))
  btn.onclick = async () => {
    btn.disabled = true;
    try {
      location.href = (await api("/api/buy", { credits: Number(btn.dataset.credits) })).url;
    } catch (err) {
      status(err.message);
      btn.disabled = false;
    }
  };
$("logout").onclick = async () => {
  stop("Signed out.");
  await api("/api/logout", {});
  account();
};

async function listCameras() {
  const chosen = $("camera").value;
  const cams = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput" && d.deviceId);
  if (!cams.length) return;
  $("camera").replaceChildren(...cams.map((c, i) => new Option(c.label || `Camera ${i + 1}`, c.deviceId)));
  if (cams.some((c) => c.deviceId === chosen)) $("camera").value = chosen;
}
listCameras();
navigator.mediaDevices.ondevicechange = listCameras;
account();

// Styles Plus can use a reference photo; it is shrunk here so it fits in one message.
async function look() {
  const file = $("photo").files[0];
  if ($("mode").value === "character") return characterLook(file);
  if (photoEngine()) return characterLook(file, `/api/${photoEngine()}`);
  if ($("mode").value !== "joy" || !file) return { style: $("style").value, ...($("mode").value === "styles" && lookWords && { words: lookWords }), ...(extra && $("mode").value === "joy" && { extra }), ...($("style").value === "background" && { background }) };
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 768 / Math.max(img.width, img.height));
  const canvas = Object.assign(document.createElement("canvas"), { width: Math.round(img.width * scale), height: Math.round(img.height * scale) });
  canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
  return { style: "photo", photo: canvas.toDataURL("image/jpeg", 0.85), ...(extra && { extra }), ...($("style").value === "background" && { background }) };
}

// Styles engine: the look of a reference photo, as words the server has signed.
let lookWords;
$("lookPhoto").onchange = async () => {
  const file = $("lookPhoto").files[0];
  if (!file) return;
  if (!signedIn) return void (location.href = "signin.html?next=studio.html");
  try {
    $("lookNote").textContent = "Reading the look…";
    const img = await createImageBitmap(file), k = Math.min(1, 640 / Math.max(img.width, img.height));
    const c = Object.assign(document.createElement("canvas"), { width: Math.round(img.width * k), height: Math.round(img.height * k) });
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    lookWords = await api("/api/style-photo", { photo: c.toDataURL("image/jpeg", 0.85) });
    if (session) await session.set(await look());
    $("lookNote").textContent = `Look copied: ${lookWords.words}`;
  } catch (err) {
    $("lookNote").textContent = err.message;
  }
};
// Picking a preset again drops the copied look.
$("style").addEventListener("change", () => { lookWords = undefined; $("lookPhoto").value = ""; $("lookNote").textContent = ""; });
const showLook = () => ($("lookFrom").hidden = $("mode").value !== "styles");
$("mode").addEventListener("change", showLook);
showLook();

// Character mode: the picture is shrunk, checked and signed once, then reused.
let approved;
// "portrait" (LivePortrait) or "persona" (PersonaLive) when Styles Plus uses a photo engine.
const photoEngine = () => ($("mode").value === "joy" && $("plusModel").value !== "joy" ? $("plusModel").value : "");
async function characterLook(file, path = "/api/character") {
  if (!file) throw new Error("Choose your character picture first.");
  if (approved?.file === file && approved.path === path) return approved.look;
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 720 / Math.max(img.width, img.height));
  const canvas = Object.assign(document.createElement("canvas"), { width: Math.round(img.width * scale), height: Math.round(img.height * scale) });
  const x = canvas.getContext("2d");
  x.fillStyle = "#fff"; // see-through backgrounds become white
  x.fillRect(0, 0, canvas.width, canvas.height);
  x.drawImage(img, 0, 0, canvas.width, canvas.height);
  status("Getting your character ready…");
  approved = { file, path, look: await api(path, { photo: canvas.toDataURL("image/jpeg", 0.9) }) };
  return approved.look;
}

// Styles Plus: the user's own words, once the server has checked and signed them.
let extra, background;

// A typed background goes through the same check and signature as other typed words.
$("useBg").onclick = async () => {
  const words = $("bgWords").value.trim();
  if (!words) return ($("bgNote").textContent = "Type a background first.");
  if (!signedIn) return void (location.href = "signin.html?next=studio.html");
  try {
    $("bgNote").textContent = "Checking…";
    background = await api("/api/live-words", { words });
    $("style").value = "background";
    for (const b of document.querySelectorAll('[data-for="style"] [data-v]')) b.setAttribute("aria-pressed", false);
    $("bgNote").textContent = session ? "Changing…" : "Ready. It will be used when you go live.";
    if (session) await session.set(await look());
    if (session) $("bgNote").textContent = "Background changed.";
  } catch (err) {
    $("bgNote").textContent = err.message;
  }
};
$("useWords").onclick = async () => {
  const words = $("extraWords").value.trim();
  try {
    $("wordsNote").textContent = words ? "Checking…" : "";
    extra = words ? await api("/api/live-words", { words }) : undefined;
    $("wordsNote").textContent = words ? "Added." : "Removed.";
    if (session) await session.set(await look());
  } catch (err) {
    $("wordsNote").textContent = err.message;
  }
};

async function startStyles(token, first) {
  const { width, height, fps } = token.video;
  // The picture coming back can be larger than the one sent (PersonaLive returns 720p from a smaller camera picture).
  const outWidth = token.video.outWidth ?? width, outHeight = token.video.outHeight ?? height;
  const ws = new WebSocket(token.url);
  ws.binaryType = "blob";
  // Watch for the connection from the start: a fast server can answer before the camera is ready.
  const opened = new Promise((ok, fail) => { ws.onopen = ok; ws.onerror = () => fail(new Error("Styles are not available right now. Try again in a moment.")); });
  opened.catch(() => {});
  const out = Object.assign(document.createElement("canvas"), { width: outWidth, height: outHeight });
  const src = Object.assign(document.createElement("canvas"), { width, height });
  const local = Object.assign(document.createElement("video"), { muted: true, playsInline: true, srcObject: camera });
  await local.play();
  // When the camera took the picture now on screen, which is earlier than when it is copied below.
  let captured = 0;
  const camFrame = (now, m) => { captured = m.captureTime ?? now; local.requestVideoFrameCallback(camFrame); };
  local.requestVideoFrameCallback?.(camFrame);
  await camera.getVideoTracks()[0].applyConstraints({ width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: fps } });
  await opened;
  ws.send(JSON.stringify({ token: token.token, ...first, stamps: true }));
  let stamped = false; // set when the server says it returns capture times
  let quality = QUALITY.best, clearSince = null, sentBytes = 0, sentFrames = 0, dropped = 0, shownAge = 0;
  const send = every(() => {
    if (ws.readyState !== 1) return;
    ({ quality, clearSince } = adaptQuality(quality, ws.bufferedAmount, clearSince, performance.now()));
    if (ws.bufferedAmount > 120000) return void dropped++;
    // Crop to the output shape so the face is not stretched.
    const vw = local.videoWidth, vh = local.videoHeight;
    const cw = Math.min(vw, (vh * width) / height), ch = Math.min(vh, (vw * height) / width);
    src.getContext("2d").drawImage(local, (vw - cw) / 2, (vh - ch) / 2, cw, ch, 0, 0, width, height);
    const now = performance.now();
    const at = captured && now - captured < 200 ? captured : now; // a hidden tab reports no frames
    src.toBlob((b) => {
      if (!b || ws.readyState !== 1) return;
      sentBytes += b.size;
      sentFrames++;
      ws.send(stamped ? new Blob([new Float64Array([at]), b]) : b);
    }, "image/jpeg", quality);
  }, 1000 / fps);
  remote.srcObject = out.captureStream();
  remote.play();
  // A plain readout of where the speed stands, so a slow call can be explained rather than guessed at.
  const speed = $("speed");
  const readout = setInterval(() => {
    if (!speed || !sentFrames) return;
    speed.textContent = `Camera to screen ${Math.round(shownAge)} ms · sending ${Math.round(sentBytes / sentFrames / 1000)} KB a frame at quality ${quality.toFixed(2)}${dropped ? ` · ${dropped} frames skipped (slow upload)` : ""}`;
    sentBytes = sentFrames = 0;
  }, 2000);
  // Frames arrive in bursts, so play them back at a steady rate.
  const queue = [];
  // Steady sync shows each frame a fixed time after capture, and holds the voice for the same time.
  const typed = () => Math.max(500, Math.min(4000, Number($("syncDelay").value) || 1500));
  const tune = tuner(typed());
  let tuned = typed();
  const steadyDelay = () => ($("syncBest").checked ? tuned : typed());
  let lastAt = 0, stampAt = -Infinity, shown = 0, late = 0;
  const steady = () => $("syncSteady").checked && performance.now() - stampAt < 2000;
  ws.binaryType = "arraybuffer";
  ws.onmessage = (e) => {
    if (typeof e.data === "string") { stamped = e.data.includes('"stamps"'); return; }
    let data = e.data, at = 0;
    if (stamped) {
      at = new DataView(data).getFloat64(0, true);
      data = data.slice(8);
    }
    if (at) {
      stampAt = performance.now();
      shownAge = stampAt - at;
      tuned = tune(stampAt - at, stampAt);
      if ($("syncBest").checked) $("syncDelay").value = tuned;
    }
    // A frame without its own time follows the one before it.
    lastAt = at || (lastAt && lastAt + 1000 / fps);
    queue.push({ at: lastAt, real: at, blob: new Blob([data], { type: "image/jpeg" }) });
    const most = steady() ? 150 : 9; // otherwise at most about one chunk of delay
    while (queue.length > most) queue.shift();
  };
  // Play slower when few frames are waiting and a bit faster when many are, to hide gaps between chunks.
  let play;
  const draw = async (frame) => out.getContext("2d").drawImage(await createImageBitmap(frame.blob), 0, 0, outWidth, outHeight);
  const tick = async () => {
    if (steady()) {
      play = after(tick, 8);
      const delay = steadyDelay(), frame = due(queue, performance.now(), delay);
      if (!frame) return;
      shown++;
      late += frame.late;
      const slow = shown > 48 && late / shown > 0.05;
      unwatch?.hold(delay, `Steady sync: picture and voice held ${delay} ms.${slow ? " Frames are arriving late, so raise the delay." : ""}`);
      if (shown > 240) shown = late = 0;
      return draw(frame);
    }
    unwatch?.hold(null);
    const rate = fps * Math.min(1.5, 0.85 + queue.length / 16);
    play = after(tick, 1000 / rate);
    const frame = queue.shift();
    if (!frame) return;
    await draw(frame);
    if (frame.real) unwatch?.frame(performance.now() - frame.real);
  };
  tick();
  let closing = false;
  ws.onclose = () => { clearInterval(readout); cancel(send); cancel(play); if (!closing) stop("The styles session ended."); };
  return {
    set: (next) => ws.send(JSON.stringify(next)),
    disconnect: () => { closing = true; clearInterval(readout); cancel(send); cancel(play); ws.close(); },
  };
}

function inputs() {
  const image = $("photo").files[0];
  const prompt = $("prompt").value.trim();
  if (!prompt) throw new Error("Describe the change you want.");
  return { prompt, image: image ?? null, enhance: true };
}

function stop(message = "Stopped.") {
  unwatch?.();
  unwatch = undefined;
  session?.disconnect();
  session = undefined;
  if (savedDelay !== undefined) { $("callDelay").value = savedDelay; $("callDelay").dispatchEvent(new Event("change")); savedDelay = undefined; }
  camera?.getTracks().forEach((t) => t.stop());
  remote.srcObject = null;
  clearInterval(timer);
  document.body.dataset.state = "idle";
  $("start").disabled = !!unavailable;
  $("mode").disabled = Boolean(booking); // a booked session is always Styles Plus
  $("plusModel").disabled = false;
  $("stop").disabled = $("apply").disabled = true;
  status(message);
}

// No filter: the real camera goes straight to the picture. No AI session, no credits, no time limit, and the voice is not delayed.
async function startPlain() {
  $("start").disabled = true;
  status("Starting your camera…");
  document.body.dataset.state = "connecting";
  camera = await navigator.mediaDevices.getUserMedia({
    video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 }, ...($("camera").value && { deviceId: { exact: $("camera").value } }) },
  });
  listCameras();
  remote.srcObject = camera;
  remote.play().catch(() => {}); // the picture appears as soon as the first frame arrives
  session = { set() {}, disconnect() {} }; // nothing to control; the picture is the camera itself
  savedDelay = $("callDelay").value;
  $("callDelay").value = 0; // the picture is not delayed, so neither is the voice
  $("callDelay").dispatchEvent(new Event("change"));
  $("syncNote").textContent = "No filter: your voice is not delayed.";
  $("mode").disabled = $("plusModel").disabled = true;
  $("stop").disabled = false;
  $("apply").disabled = true;
  document.body.dataset.state = "live";
  status("Live with your real camera, no filter.");
}

$("start").onclick = async () => {
  // Not signed in yet: go to the sign in page, which brings the person back here.
  if (!signedIn) return void (location.href = "signin.html?next=studio.html");
  try {
    if (plain()) return void (await startPlain());
    const styles = $("mode").value !== "decart";
    const { prompt, image } = styles ? {} : inputs();
    const first = styles ? await look() : null; // checked before any credits are spent
    $("start").disabled = true;
    status("Connecting…");
    document.body.dataset.state = "connecting";
    camera = await navigator.mediaDevices.getUserMedia({
      video: { width: model.width, height: model.height, frameRate: model.fps, ...($("camera").value && { deviceId: { exact: $("camera").value } }) },
    });
    listCameras();
    const res = await fetch(booking ? `/api/bookings/${encodeURIComponent(booking)}/join${photoEngine() ? `?engine=${photoEngine()}` : ""}` : styles ? `/api/style-token?engine=${photoEngine() || $("mode").value}` : "/api/token", { method: "POST" });
    const token = await res.json();
    if (!res.ok) throw new Error(token.error);
    account();
    session = styles ? await startStyles(token, first) : await createDecartClient({ apiKey: token.apiKey }).realtime.connect(camera, {
      model,
      mirror: false,
      onRemoteStream: (stream) => {
        remote.srcObject = stream;
        remote.play();
      },
      initialState: { prompt: { text: prompt, enhance: true }, ...(image && { image }) },
    });
    session.on?.("error", (e) => stop(e.message));
    $("stop").disabled = $("apply").disabled = false;
    $("mode").disabled = $("plusModel").disabled = true;
    document.body.dataset.state = "live";
    unwatch = watchSync(camera, remote, { every, cancel });
    let left = token.maxSeconds;
    timer = setInterval(() => {
      status(`Live. Ends in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`);
      if (left-- <= 0) stop("Time limit reached.");
    }, 1000);
  } catch (err) {
    stop(err.message);
  }
};

$("apply").onclick = async () => {
  try {
    await session.set($("mode").value !== "decart" ? await look() : inputs());
  } catch (err) {
    status(err.message);
  }
};
$("stop").onclick = () => stop();
$("photo").onchange = () => {
  const file = $("photo").files[0];
  URL.revokeObjectURL($("thumb").src);
  $("thumb").hidden = !file;
  if (file) $("thumb").src = URL.createObjectURL(file);
};
for (const b of document.querySelectorAll("[data-p]")) b.onclick = () => ($("prompt").value = b.dataset.p);

$("popout").onclick = () => {
  const win = window.open("", "output", "width=1280,height=720");
  if (!win) return status("Allow pop-ups to open the call window.");
  win.document.title = "Call output";
  win.document.body.style.cssText = "margin:0;background:#000";
  win.document.body.innerHTML = '<canvas style="width:100vw;height:100vh;object-fit:contain"></canvas>';
  paint(win, win.document.querySelector("canvas"));
};


window.onbeforeunload = (e) => { if (session) e.preventDefault(); };


function showMode() {
  const decart = $("mode").value === "decart";
  for (const el of document.querySelectorAll(".decart-only")) el.hidden = !decart;
  const character = $("mode").value === "character";
  const none = plain();
  for (const el of document.querySelectorAll(".styles-only")) el.hidden = decart || character || none;
  for (const el of document.querySelectorAll(".decart-only")) el.hidden = !decart;
  document.querySelector("#photoCard h2").textContent = character ? "Your character" : "Reference photo";
  $("photoCard").hidden = $("mode").value === "styles" || none;
  const joy = $("mode").value === "joy";
  for (const el of document.querySelectorAll(".joy-only")) el.hidden = !joy;
  $("plusRow").hidden = !joy || none;
  // The backgrounds exist only in Styles Plus.
  if (!joy && ["office", "studio"].includes($("style").value)) {
    document.querySelector('[data-for="style"] [data-v="anime"]')?.click();
    $("style").value = "anime";
  }
}
$("mode").onchange = () => { showMode(); account(); };
$("style").onchange = () => session && $("apply").onclick();
if (booking) { $("mode").value = "joy"; $("mode").dispatchEvent(new Event("change")); $("mode").disabled = true; }
showMode();

// Tiles are the visible controls; the hidden selects keep the value.
for (const group of document.querySelectorAll("[data-for]")) {
  const select = $(group.dataset.for);
  const mark = () => {
    for (const b of group.children) {
      b.setAttribute("aria-pressed", b.dataset.v === select.value);
      b.disabled = select.disabled;
    }
  };
  for (const b of group.children) b.onclick = () => { select.value = b.dataset.v; select.dispatchEvent(new Event("change")); mark(); };
  new MutationObserver(mark).observe(select, { attributes: true });
  mark();
}

// Records exactly what the preview shows, plus the microphone.
let recorder;
$("record").onclick = async () => {
  if (recorder?.state === "recording") return recorder.stop();
  let mic;
  // With AI voice on, a recording must not pick up the real voice either.
  if (globalThis.liveVoiceClone?.enabled()) status("AI voice is on: recording without your microphone.");
  else try { mic = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { status("No microphone: recording without sound."); }
  const video = $("preview").captureStream(30);
  const chunks = [];
  // The picture on screen runs behind the camera, so the recorded voice is held back by the same
  // delay as the call and stream voice. Otherwise the recording has the voice ahead of the lips.
  let hold;
  if (mic) {
    const audio = new AudioContext();
    const delay = audio.createDelay(5);
    const out = audio.createMediaStreamDestination();
    const follow = () => delay.delayTime.setTargetAtTime(callDelay(), audio.currentTime, 0.05); // smooth, so no clicks
    delay.delayTime.value = callDelay();
    audio.createMediaStreamSource(mic).connect(delay).connect(out);
    $("callDelay").addEventListener("change", follow);
    hold = { audio, out, stop: () => { $("callDelay").removeEventListener("change", follow); audio.close(); } };
  }
  recorder = new MediaRecorder(new MediaStream([...video.getTracks(), ...(hold?.out.stream.getAudioTracks() ?? [])]));
  recorder.ondataavailable = (e) => chunks.push(e.data);
  recorder.onstop = () => {
    hold?.stop();
    mic?.getTracks().forEach((t) => t.stop());
    $("record").textContent = "Record";
    const type = recorder.mimeType;
    const a = Object.assign(document.createElement("a"), {
      href: URL.createObjectURL(new Blob(chunks, { type })),
      download: `live-studio-${Date.now()}.${type.includes("mp4") ? "mp4" : "webm"}`,
    });
    a.click();
  };
  recorder.start(1000);
  $("record").textContent = "Stop recording";
};
new MutationObserver(() => {
  const live = document.body.dataset.state === "live";
  $("record").disabled = !live;
  if (!live && recorder?.state === "recording") recorder.stop();
}).observe(document.body, { attributes: true });

// Delays your own microphone to match the video and plays it into a virtual audio cable,
// which the call app then uses as its microphone.
let call;
function stopCallMic() {
  call?.mic.getTracks().forEach((t) => t.stop());
  call?.audio.close();
  call = undefined;
  $("callMic").textContent = "Send delayed voice to call";
}
const callDelay = () => Math.min(5, Math.max(0, Number($("callDelay").value) / 1000 || 0));
const aiVoiceOn = () => Boolean(globalThis.liveVoiceClone?.enabled());
document.addEventListener("ai-voice-on", () => {
  if (!call) return;
  stopCallMic();
  status("Your real microphone was disconnected from the call.");
});
$("callMic").onclick = async () => {
  if (call) return stopCallMic();
  // This button sends your own voice, so it stays off while AI voice is on.
  if (aiVoiceOn()) return status("AI voice is on, so your real voice is not sent. Turn AI voice off to use this button.");
  if (!window.AudioContext?.prototype.setSinkId) return status("Use a current Chrome or Edge to send your voice to a call.");
  try {
    const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
    const audio = new AudioContext();
    const delay = audio.createDelay(5);
    delay.delayTime.value = callDelay();
    audio.createMediaStreamSource(mic).connect(delay);
    call = { mic, audio, delay };
    $("callMic").textContent = "Stop call voice";
    const outputs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "audiooutput" && d.deviceId && d.deviceId !== "default");
    $("callOut").replaceChildren(new Option("Choose a virtual cable", ""), ...outputs.map((d, i) => new Option(d.label || `Output ${i + 1}`, d.deviceId)));
    status("Choose the virtual cable to send your voice.");
  } catch (err) {
    stopCallMic();
    status(err.message);
  }
};
// Nothing is played until a device is chosen, so your voice never echoes from the speakers.
$("callOut").onchange = async () => {
  if (!call) return;
  try {
    call.delay.disconnect();
    if (!$("callOut").value) return;
    await call.audio.setSinkId($("callOut").value);
    call.delay.connect(call.audio.destination);
    await call.audio.resume();
    status("Sending your delayed voice.");
  } catch (err) {
    status(err.message);
  }
};
$("callDelay").onchange = () => { if (call) call.delay.delayTime.value = callDelay(); };

// The scene mute also covers the voice sent through the call window.
document.addEventListener("live-mute", () => { if (call) globalThis.liveMuted ? call.audio.suspend() : call.audio.resume(); });
