// Talk by typing, with no microphone: the AI suggests what to say to what the other person said, you tap one,
// edit it, or type your own, and the words are spoken into your stream or call. Completion makes typing quick.
import { BIG, complete, remember } from "./typetalk-core.js";

const $ = (id) => document.getElementById(id);
if (!$("tt")) throw new Error("no panel"); // not on this page
const note = (t) => ($("tt_note").textContent = t);
const keep = (key, fallback) => { try { const v = JSON.parse(localStorage.getItem(key)); return v ?? fallback; } catch { return fallback; } };
const save = (key, v) => { try { localStorage.setItem(key, JSON.stringify(v)); } catch {} };
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

let phrases = keep("tt_phrases", BIG).filter((p) => typeof p === "string").slice(0, 24);
let recent = keep("tt_recent", []).filter((p) => typeof p === "string").slice(0, 50);
let suggested = [], convo = [], removing = false, busy = false, waitingFor = "";

// ---- no microphone ----
$("tt_on").checked = keep("tt_on", false) === true;
const typingOnly = () => { globalThis.liveTypingOnly = $("tt_on").checked; save("tt_on", $("tt_on").checked); };
typingOnly();
$("tt_on").onchange = () => {
  typingOnly();
  note($("tt_on").checked
    ? (document.body.dataset.state === "live" ? "Typing only is on. It takes effect the next time you press Go live." : "Typing only is on. Your microphone will not be opened.")
    : "Typing only is off. Your microphone is used again the next time you go live.");
};

// ---- saying something ----
function say(words) {
  words = String(words).trim().slice(0, 140);
  if (!words) return;
  if (!globalThis.liveTyped) return note("The typing panel could not start. Reload the page.");
  globalThis.liveTyped(words); // shown on the video and spoken
  convo.push({ who: "me", text: words });
  recent = remember(recent, words); save("tt_recent", recent);
  $("tt_type").value = "";
  suggested = []; drawSuggestions(); drawAuto();
  note("Said: " + words);
}
$("tt_send").onclick = () => say($("tt_type").value);

// ---- big quick phrases ----
function drawBig() {
  $("tt_big").replaceChildren(...phrases.map((p, i) => el("button", {
    type: "button", textContent: removing ? `Remove “${p}”` : p,
    onclick: () => { if (removing) { phrases.splice(i, 1); save("tt_phrases", phrases); return drawBig(); } say(p); },
  })));
}
$("tt_keep").onclick = () => {
  const w = $("tt_type").value.trim();
  if (!w) return note("Type the words first, then save them as a quick phrase.");
  if (phrases.length >= 24) return note("You have 24 quick phrases. Remove one first.");
  if (!phrases.some((p) => p.toLowerCase() === w.toLowerCase())) phrases.push(w.slice(0, 140));
  save("tt_phrases", phrases); drawBig(); note("Saved.");
};
$("tt_remove").onclick = () => { removing = !removing; $("tt_remove").setAttribute("aria-pressed", removing); $("tt_remove").textContent = removing ? "Done removing" : "Remove quick phrases"; drawBig(); };

// ---- suggested replies: tap to say, or edit first ----
function drawSuggestions() {
  $("tt_sugg").replaceChildren(...suggested.map((s, i) => el("div", { className: "ttRow" },
    el("button", { type: "button", className: "pick", title: `Say it (Alt+${i + 1})`, onclick: () => say(s) }, el("b", { textContent: String(i + 1) }), s),
    el("button", { type: "button", className: "edit", textContent: "Edit", title: "Change the words first", onclick: () => { $("tt_type").value = s; edit(); } }))));
}
function edit() { const t = $("tt_type"); t.focus(); t.setSelectionRange(t.value.length, t.value.length); drawAuto(); note("Change the words, then press Enter."); }

// ---- completing what you type ----
let options = [];
function drawAuto() {
  options = complete($("tt_type").value, { suggested, recent, saved: phrases });
  $("tt_auto").replaceChildren(...options.map((o, i) => el("button", { type: "button", textContent: i ? o : `Tab: ${o}`, onclick: () => { $("tt_type").value = o; edit(); } })));
}
$("tt_type").oninput = drawAuto;
$("tt_type").onkeydown = (e) => {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); say($("tt_type").value); }
  else if (e.key === "Tab" && options.length && !e.shiftKey) { e.preventDefault(); $("tt_type").value = options[0]; drawAuto(); }
};
$("tt").addEventListener("keydown", (e) => { // Alt+1 to Alt+4 say a suggestion
  const n = e.altKey && /^Digit[1-4]$/.test(e.code) ? Number(e.code.slice(5)) - 1 : -1;
  if (n >= 0 && suggested[n]) { e.preventDefault(); say(suggested[n]); }
});

// ---- what the other person said ----
function heard(text) {
  text = String(text).replace(/\s+/g, " ").trim().slice(0, 600);
  if (!text) return;
  convo.push({ who: "they", text }); convo = convo.slice(-14);
  $("tt_heard").textContent = `They said: ${text}`;
  suggest(text);
}
async function suggest(text) {
  if (busy) { waitingFor = text; return; } // only the newest thing they said is answered
  busy = true; $("tt_ask").disabled = true;
  try {
    const r = await fetch("/api/replies", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ heard: text, recent: convo.slice(-7, -1), about: $("tt_about").value.trim() }) });
    const out = await r.json().catch(() => ({}));
    if (!r.ok) note(out.error || "Suggestions did not work just now. You can still type.");
    else if (!waitingFor) { suggested = out.replies; drawSuggestions(); drawAuto(); note("Tap one to say it, press Edit to change it, or type your own."); }
  } catch { note("Suggestions need the internet. You can still type."); }
  busy = false; $("tt_ask").disabled = false;
  if (waitingFor) { const next = waitingFor; waitingFor = ""; suggest(next); }
}
$("tt_about").value = keep("tt_about", ""); $("tt_about").onchange = () => save("tt_about", $("tt_about").value.slice(0, 300));
$("tt_ask").onclick = () => { heard($("tt_they").value); $("tt_they").value = ""; };
$("tt_they").onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); $("tt_ask").click(); } };

// ---- hearing the call: share the call's browser tab with its sound; what they say is written out by the AI ----
let listening = null;
async function stopListening(why) {
  const l = listening; listening = null;
  if (l) { l.node.disconnect(); l.audio.close(); l.stream.getTracks().forEach((t) => t.stop()); }
  $("tt_listen").textContent = "Listen to the call";
  if (why) note(why);
}
$("tt_listen").hidden = !navigator.mediaDevices?.getDisplayMedia; // a phone browser cannot share a tab
$("tt_listen").onclick = async () => {
  if (listening) return stopListening("Stopped listening.");
  let stream;
  try { stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true }); }
  catch { return note("Nothing was shared. Try again, or type what they said below."); }
  if (!stream.getAudioTracks().length) {
    stream.getTracks().forEach((t) => t.stop());
    return note("No sound was shared. Choose the browser tab with your call and tick “Also share tab audio”, or type what they said below.");
  }
  const { cut, wav } = globalThis.subtitles;
  const audio = new AudioContext({ sampleRate: 16000 }), node = audio.createScriptProcessor(4096, 1, 1);
  listening = { stream, audio, node };
  stream.getVideoTracks()[0]?.addEventListener("ended", () => stopListening("Sharing stopped."));
  let parts = [], seconds = 0, quiet = 0, voiced = 0, queue = Promise.resolve(), waiting = 0;
  node.onaudioprocess = (e) => {
    const chunk = new Float32Array(e.inputBuffer.getChannelData(0)), long = chunk.length / audio.sampleRate;
    const loud = Math.sqrt(chunk.reduce((n, s) => n + s * s, 0) / chunk.length) > 0.012;
    parts.push(chunk); seconds += long; quiet = loud ? 0 : quiet + long; if (loud) voiced += long;
    if (!cut(seconds, quiet)) return;
    const file = wav(parts, audio.sampleRate), spoke = voiced >= 0.3;
    parts = []; seconds = quiet = voiced = 0;
    if (!spoke || waiting >= 2) return; // silence costs nothing; a slow line skips rather than falls behind
    waiting++;
    queue = queue.then(() => write(file)).finally(() => waiting--);
  };
  audio.createMediaStreamSource(new MediaStream(stream.getAudioTracks())).connect(node);
  node.connect(audio.destination);
  $("tt_listen").textContent = "Stop listening";
  note("Listening to the call. What they say appears below, with suggested replies. It uses credits like AI subtitles.");
};
async function write(file) {
  let data = "";
  for (let i = 0; i < file.length; i += 8192) data += String.fromCharCode(...file.subarray(i, i + 8192));
  try {
    const r = await fetch("/api/subtitles", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ data: btoa(data), from: "", to: "" }) });
    const out = await r.json().catch(() => ({}));
    if ([401, 402, 503].includes(r.status)) return stopListening(out.error || "Sign in to use AI listening.");
    if (!r.ok) return note(out.error || "Could not write that down just now.");
    if (out.text && listening) heard(out.text);
  } catch { note("Listening needs the internet."); }
}

drawBig(); drawSuggestions(); drawAuto();
