import { createDecartClient, models } from "@decartai/sdk";

const $ = (id) => document.getElementById(id);
const model = models.realtime("lucy-latest");
const remote = document.createElement("video");
remote.muted = true;
remote.playsInline = true;
let session, camera, timer;
let unavailable = ""; // why the chosen mode cannot start, if it cannot
const OFF = {
  decart: "Photo mode is not available.",
  joy: "Styles Plus is not available.",
  styles: "Styles is not available.",
};

const status = (text) => ($("status").textContent = text);

// The label is drawn into the picture itself, on both the preview and the call window.
function paint(win, canvas) {
  const ctx = canvas.getContext("2d");
  const frame = () => {
    if (win.closed) return;
    const w = remote.videoWidth || 1280, h = remote.videoHeight || 720;
    if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
    ctx.fillStyle = "#10171d";
    ctx.fillRect(0, 0, w, h);
    if (!session) {
      ctx.fillStyle = "#9fb0bd";
      ctx.font = "32px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("Your live video appears here", w / 2, h / 2);
      ctx.textAlign = "left";
    }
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
    win.requestAnimationFrame(frame);
  };
  frame();
}
paint(window, $("preview"));

async function api(path, body) {
  const res = await fetch(path, body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data;
}
const NAMES = { decart: "Photo (Decart)", joy: "Styles Plus (JoyAI)", styles: "Styles" };
async function modeStatus() {
  const modes = await api("/api/modes");
  $("modeStatus").replaceChildren(...Object.entries(modes).map(([mode, { ready, missing }]) => {
    const li = document.createElement("li");
    const why = missing?.length ? ` Missing: ${missing.join(", ")}.` : "";
    li.textContent = `${NAMES[mode]}: ${ready ? "available" : `not set up yet.${why}`}`;
    return li;
  }));
}
async function account() {
  modeStatus().catch(() => {});
  let me;
  try { me = await api("/api/me"); } catch { me = null; }
  let ready = me?.ready;
  if (!ready) try { ready = await api("/api/modes"); } catch { ready = null; }
  $("auth").closest("section").hidden = !!me;
  $("welcome").hidden = !!me;
  $("wallet").hidden = $("logout").hidden = !me;
  unavailable = ready && !ready[$("mode").value] ? OFF[$("mode").value] : "";
  if (document.body.dataset.state === "idle") {
    $("start").disabled = !!unavailable;
    status(unavailable || "Ready when you are");
  }
  if (!me) return ($("balance").textContent = "");
  $("balance").textContent = me.unlimited ? "Unlimited (testing)" : `${me.credits.toLocaleString()} credits`;
  $("balance").title = me.email;
  const rate = me.rates[$("mode").value] || 0;
  $("balance").classList.toggle("low", !me.unlimited && me.credits < rate * 5);
  $("rates").textContent = unavailable || `This mode uses ${rate} credits a minute.`;
  for (const btn of document.querySelectorAll("[data-credits]"))
    btn.textContent = `${Number(btn.dataset.credits).toLocaleString()} credits, $${(btn.dataset.credits * me.usdPerCredit).toFixed(2)}`;
  $("history").replaceChildren(...(me.payments.length ? me.payments : [null]).map((p) => {
    const li = document.createElement("li");
    li.textContent = p ? `${p.credits} credits, $${(p.amount / 100).toFixed(2)}` : "No purchases yet";
    return li;
  }));
}
$("auth").onsubmit = async (e) => {
  e.preventDefault();
  $("authError").textContent = "";
  try {
    await api("/api/auth", { email: $("email").value, password: $("password").value, accept: $("accept").checked, create: e.submitter.value === "create" });
    await account();
  } catch (err) {
    $("authError").textContent = err.message;
  }
};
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
  if ($("mode").value !== "joy" || !file) return { style: $("style").value };
  if (!$("consent").checked) throw new Error("Confirm you have permission to use this photo.");
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 768 / Math.max(img.width, img.height));
  const canvas = Object.assign(document.createElement("canvas"), { width: Math.round(img.width * scale), height: Math.round(img.height * scale) });
  canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
  return { style: "photo", photo: canvas.toDataURL("image/jpeg", 0.85) };
}

async function startStyles(token, first) {
  const { width, height, fps } = token.video;
  const ws = new WebSocket(token.url);
  ws.binaryType = "blob";
  const out = Object.assign(document.createElement("canvas"), { width, height });
  const src = Object.assign(document.createElement("canvas"), { width, height });
  const local = Object.assign(document.createElement("video"), { muted: true, playsInline: true, srcObject: camera });
  await local.play();
  await camera.getVideoTracks()[0].applyConstraints({ width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: fps } });
  await new Promise((ok, fail) => { ws.onopen = ok; ws.onerror = () => fail(new Error("Cannot reach the styles server.")); });
  ws.send(JSON.stringify({ token: token.token, ...first }));
  const send = setInterval(() => {
    if (ws.readyState !== 1 || ws.bufferedAmount > 600000) return;
    // Crop to the output shape so the face is not stretched.
    const vw = local.videoWidth, vh = local.videoHeight;
    const cw = Math.min(vw, (vh * width) / height), ch = Math.min(vh, (vw * height) / width);
    src.getContext("2d").drawImage(local, (vw - cw) / 2, (vh - ch) / 2, cw, ch, 0, 0, width, height);
    src.toBlob((b) => b && ws.readyState === 1 && ws.send(b), "image/jpeg", 0.8);
  }, 1000 / fps);
  remote.srcObject = out.captureStream();
  remote.play();
  // Frames arrive in bursts, so play them back at a steady rate.
  const queue = [];
  ws.onmessage = (e) => { queue.push(e.data); if (queue.length > fps) queue.shift(); };
  const play = setInterval(async () => {
    const blob = queue.shift();
    if (blob) out.getContext("2d").drawImage(await createImageBitmap(blob), 0, 0, width, height);
  }, 1000 / fps);
  let closing = false;
  ws.onclose = () => { clearInterval(send); clearInterval(play); if (!closing) stop("The styles session ended."); };
  return {
    set: (next) => ws.send(JSON.stringify(next)),
    disconnect: () => { closing = true; clearInterval(send); clearInterval(play); ws.close(); },
  };
}

function inputs() {
  const image = $("photo").files[0];
  if (image && !$("consent").checked) throw new Error("Confirm you have permission to use this photo.");
  const prompt = $("prompt").value.trim();
  if (!prompt) throw new Error("Describe the change you want.");
  return { prompt, image: image ?? null, enhance: true };
}

function stop(message = "Stopped.") {
  session?.disconnect();
  session = undefined;
  camera?.getTracks().forEach((t) => t.stop());
  remote.srcObject = null;
  clearInterval(timer);
  document.body.dataset.state = "idle";
  $("start").disabled = !!unavailable;
  $("mode").disabled = false;
  $("stop").disabled = $("apply").disabled = true;
  status(message);
}

$("start").onclick = async () => {
  try {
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
    const res = await fetch(styles ? `/api/style-token?engine=${$("mode").value}` : "/api/token", { method: "POST" });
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
    $("mode").disabled = true;
    document.body.dataset.state = "live";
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
  $("consent").checked = false;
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

$("report").onclick = async () => {
  try {
    await api("/api/report", { text: $("reportText").value });
    $("reportText").value = "";
    status("Report sent.");
  } catch (err) {
    status(err.message);
  }
};

window.onbeforeunload = (e) => { if (session) e.preventDefault(); };


function showMode() {
  const decart = $("mode").value === "decart";
  for (const el of document.querySelectorAll(".decart-only")) el.hidden = !decart;
  for (const el of document.querySelectorAll(".styles-only")) el.hidden = decart;
  $("photoCard").hidden = $("mode").value === "styles";
  const joy = $("mode").value === "joy";
  for (const el of document.querySelectorAll(".joy-only")) el.hidden = !joy;
  // The backgrounds exist only in Styles Plus.
  if (!joy && ["office", "studio"].includes($("style").value)) {
    document.querySelector('[data-for="style"] [data-v="anime"]')?.click();
    $("style").value = "anime";
  }
}
$("mode").onchange = () => { showMode(); account(); };
$("style").onchange = () => session && $("apply").onclick();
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
  try { mic = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { status("No microphone: recording without sound."); }
  const video = $("preview").captureStream(30);
  const chunks = [];
  recorder = new MediaRecorder(new MediaStream([...video.getTracks(), ...(mic?.getTracks() ?? [])]));
  recorder.ondataavailable = (e) => chunks.push(e.data);
  recorder.onstop = () => {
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
