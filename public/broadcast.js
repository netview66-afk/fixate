// "Go to platforms": sends what the preview shows, with your voice delayed to match, to the server.
import { picture, voice } from "./output.js";

const $ = (id) => document.getElementById(id);
let cast; // the running stream

const note = (text) => ($("castNote").textContent = text);

function destinations() {
  const list = [...document.querySelectorAll("[data-platform]")]
    .filter((row) => row.querySelector("[type=checkbox]").checked)
    .map((row) => {
      const key = row.querySelector("[data-key]").value.trim();
      // An empty box on a saved row means "use the saved key".
      if (!key && row.dataset.saved) return { platform: row.dataset.platform, saved: row.dataset.saved };
      return { platform: row.dataset.platform, key, url: row.querySelector("[data-url]")?.value.trim() };
    });
  if (!list.length) throw new Error("Tick at least one platform.");
  if (list.length > 4) throw new Error("Choose up to four places.");
  if (list.some((d) => !d.key && !d.saved)) throw new Error("Paste the stream key for each ticked platform.");
  return list;
}

// One line per platform. "Sending" means this server is still delivering video to it, not that it is on air.
function showPlaces(names) {
  $("castPlaces").replaceChildren(...names.map((name) => Object.assign(document.createElement("li"), { textContent: `${name}: sending` })));
}
function dropped(at) {
  const li = $("castPlaces").children[at];
  if (li) li.textContent = li.textContent.replace(/: sending$/, ": dropped");
}

function stopCast(message = "Stream stopped.") {
  if (!cast) return;
  const c = cast;
  cast = undefined;
  if (c.recorder?.state === "recording") c.recorder.stop();
  c.ws?.close();
  c.parts.forEach((p) => p.stop());
  $("castStart").textContent = "Start streaming";
  for (const li of $("castPlaces").children) li.textContent = li.textContent.replace(/: sending$/, ": stopped");
  note(message);
}

async function startCast() {
  const list = destinations();
  const type = ["video/webm;codecs=h264,opus", "video/webm;codecs=vp8,opus", "video/mp4"].find((t) => window.MediaRecorder?.isTypeSupported(t));
  if (!type) throw new Error("This browser cannot stream. Use a current Chrome or Edge.");
  const c = (cast = { parts: [] });
  $("castStart").textContent = "Stop streaming";
  note("Connecting…");

  const video = picture();
  c.parts.push(video);
  const sound = await voice($("castDelay"));
  if (cast !== c) return sound.stop();
  c.parts.push(sound);
  c.sound = sound;
  if (sound.silent) note("No microphone: streaming without sound.");

  const ws = (c.ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/live-stream`));
  ws.onopen = () => ws.send(JSON.stringify({ destinations: list, remember: $("castRemember").checked }));
  ws.onclose = () => { if (cast === c) stopCast(c.ended || "Lost the connection to the server. Sign in and try again."); };
  ws.onmessage = ({ data }) => {
    const { type: kind, text, at, places } = JSON.parse(data);
    if (kind === "end") return void (c.ended = text);
    if (kind === "warn") { dropped(at); return note(text); }
    if ($("castRemember").checked) loadSaved(); // the server has just saved them
    showPlaces(places ?? []);
    c.recorder = new MediaRecorder(new MediaStream([video.track, sound.track]), { mimeType: type, videoBitsPerSecond: 4_000_000, audioBitsPerSecond: 128_000 });
    c.recorder.ondataavailable = (e) => {
      if (cast !== c || !e.data.size || ws.readyState !== 1) return;
      // Video cannot be skipped safely, so a connection this far behind ends the stream.
      if (ws.bufferedAmount > 6_000_000) return stopCast("Your upload is too slow for streaming. Stream stopped.");
      ws.send(e.data);
    };
    c.recorder.start(250);
    note(`Sending to ${text}. Check each platform's own page to confirm you are on air.`);
  };
}

$("castStart").onclick = () => {
  if (cast) return stopCast();
  if (document.body.dataset.state !== "live") return note("Press Go live first, then start streaming.");
  startCast().catch((err) => (cast ? stopCast(err.message) : note(err.message)));
};
$("castDelay").onchange = () => { cast?.sound?.update(); };
window.addEventListener("beforeunload", (e) => { if (cast) e.preventDefault(); });

// Extra "Other" rows, so several custom places can be used at once.
const customRows = () => [...document.querySelectorAll('[data-platform="custom"]')];
const blank = customRows()[0].cloneNode(true);
function addCustom() {
  const row = blank.cloneNode(true);
  const remove = Object.assign(document.createElement("button"), { type: "button", textContent: "Remove" });
  remove.onclick = () => row.remove();
  row.append(remove);
  customRows().at(-1).after(row);
  return row;
}
$("castAdd").onclick = () => {
  if (customRows().length >= 4) return note("You can stream to up to four places at once.");
  addCustom();
};

function markSaved(row, item) {
  row.dataset.saved = item.id;
  row.querySelector("[type=checkbox]").checked = true;
  const key = row.querySelector("[data-key]");
  key.value = "";
  key.placeholder = "Key saved (paste to replace)";
  const url = row.querySelector("[data-url]");
  if (url) {
    url.value = item.url;
    url.oninput = () => { delete row.dataset.saved; key.placeholder = "Stream key"; }; // a new address needs its key
  }
}

async function loadSaved() {
  const res = await fetch("/api/stream-keys").catch(() => null);
  if (!res?.ok) return;
  const { on, list } = await res.json();
  $("castSaveRow").hidden = !on;
  const free = customRows();
  let used = 0;
  for (const item of list) {
    const row = item.platform === "custom" ? free[used++] ?? addCustom() : document.querySelector(`[data-platform="${item.platform}"]`);
    markSaved(row, item);
  }
}
$("castForget").onclick = async () => {
  const res = await fetch("/api/stream-keys", { method: "DELETE" }).catch(() => null);
  if (!res?.ok) return note("Could not remove your saved keys. Try again.");
  for (const row of document.querySelectorAll("[data-saved]")) {
    delete row.dataset.saved;
    row.querySelector("[data-key]").placeholder = "Stream key";
  }
  $("castRemember").checked = false;
  note("Saved keys removed.");
};
loadSaved();
