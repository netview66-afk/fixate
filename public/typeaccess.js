// Closes gaps in typing-to-talk: explain to the other person, a free voice, live captions, and one-switch scanning.
(() => {
  const $ = (id) => document.getElementById(id), panel = $("tt");
  if (!panel) return;
  const note = (t) => ($("tt_note").textContent = t);
  const keep = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
  const el = (html) => Object.assign(document.createElement("div"), { innerHTML: html });
  const box = el(`<p><button id="ta_explain" type="button">Explain to the other person</button></p>
<p><label><input id="ta_free" type="checkbox"> Speak with this device’s voice (free, plays from this speaker)</label> <select id="ta_voice" aria-label="Voice"></select></p>
<p><button id="ta_cap" type="button" aria-pressed="false">Live captions</button> <label><input id="ta_auto" type="checkbox"> Suggest replies to captions (uses credits)</label></p>
<div id="ta_text" role="log" aria-live="polite" style="font-size:1.4rem;line-height:1.4;max-height:9em;overflow:auto"></div>
<p><button id="ta_scan" type="button" aria-pressed="false">Switch scanning</button> <button id="ta_pick" type="button" hidden style="font-size:1.5rem;padding:18px 40px">Select</button></p>`);
  panel.querySelector("#tt_big").before(box);

  // ---- free voice ----
  let cap = null, wanted = false;
  const free = $("ta_free"), voices = $("ta_voice"), can = "speechSynthesis" in window;
  free.checked = can && keep("ta_free", "") === "1";
  free.disabled = !can;
  free.onchange = () => save("ta_free", free.checked ? "1" : "");
  const fill = () => {
    voices.replaceChildren(...speechSynthesis.getVoices().map((v) => new Option(`${v.name} (${v.lang})`, v.name)));
    voices.value = keep("ta_voice", voices.value);
  };
  if (can) { fill(); speechSynthesis.onvoiceschanged = fill; voices.onchange = () => save("ta_voice", voices.value); }
  function speak(words) {
    const u = new SpeechSynthesisUtterance(words);
    u.voice = speechSynthesis.getVoices().find((v) => v.name === voices.value) ?? null;
    cap?.abort(); // so the captions do not write down our own voice
    u.onend = u.onerror = () => { if (wanted) start(); };
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  }
  addEventListener("load", () => {
    const paid = globalThis.liveTyped;
    globalThis.liveTyped = (words) => (free.checked ? speak(words) : paid ? paid(words) : note("The voice could not start. Reload the page."));
  });

  $("ta_explain").onclick = () => {
    $("tt_type").value = "I can’t speak, so I type and a computer voice reads it. Please give me a moment to reply.";
    $("tt_send").click();
  };

  // ---- live captions from the microphone: someone beside you, or a call on speaker ----
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition) { $("ta_cap").disabled = true; $("ta_text").textContent = "Live captions are not supported in this browser. Try Chrome."; }
  function start() {
    const r = new Recognition();
    r.continuous = r.interimResults = true;
    r.lang = navigator.language;
    let line;
    r.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const text = e.results[i][0].transcript.trim();
        line ??= $("ta_text").appendChild(document.createElement("div"));
        line.textContent = text;
        if (e.results[i].isFinal) {
          line = undefined;
          if ($("ta_auto").checked && text) { $("tt_they").value = text; $("tt_ask").click(); }
        }
      }
      while ($("ta_text").children.length > 12) $("ta_text").firstChild.remove();
      $("ta_text").scrollTop = $("ta_text").scrollHeight;
    };
    r.onerror = (e) => { if (["not-allowed", "service-not-allowed", "audio-capture"].includes(e.error)) { stop(); note("Captions need permission to use the microphone."); } };
    r.onend = () => { if (wanted && cap === r && !(can && speechSynthesis.speaking)) setTimeout(() => wanted && start(), 300); };
    cap = r;
    r.start();
  }
  function stop() { wanted = false; cap?.abort(); $("ta_cap").setAttribute("aria-pressed", "false"); $("ta_cap").textContent = "Live captions"; }
  $("ta_cap").onclick = () => {
    if (wanted) return stop();
    wanted = true;
    $("ta_cap").setAttribute("aria-pressed", "true");
    $("ta_cap").textContent = "Stop captions";
    note("Captions are on. Your browser’s speech service turns the sound into words.");
    start();
  };

  // ---- scanning: buttons light up in turn; Space, Enter or the Select button chooses ----
  let timer, at = -1, lit;
  const targets = () => [...panel.querySelectorAll("#tt_sugg .pick, #tt_big button, #ta_explain")].filter((b) => !b.disabled);
  const unlight = () => { if (lit) lit.style.outline = ""; lit = null; };
  function step() {
    const list = targets();
    unlight();
    if (!list.length) return;
    lit = list[(at = (at + 1) % list.length)];
    lit.style.outline = "5px solid #f5b400";
    lit.scrollIntoView({ block: "nearest" });
  }
  function scan(on) {
    clearInterval(timer);
    timer = on ? setInterval(step, 1800) : undefined;
    at = -1;
    unlight();
    $("ta_pick").hidden = !on;
    $("ta_scan").setAttribute("aria-pressed", on);
    $("ta_scan").textContent = on ? "Stop scanning" : "Switch scanning";
  }
  const choose = () => { lit?.click(); at = -1; unlight(); clearInterval(timer); timer = setInterval(step, 1800); };
  $("ta_scan").onclick = () => scan(!timer);
  $("ta_pick").onclick = choose;
  addEventListener("keydown", (e) => {
    if (!timer) return;
    if (e.key === "Escape") return scan(false);
    if ((e.key === " " || e.key === "Enter") && !e.target.closest("textarea, input:not([type=checkbox])")) { e.preventDefault(); e.stopPropagation(); if (!e.repeat) choose(); }
  }, true);
})();

// Their own voice from an old recording (a voice note or a video), for people who can no longer record one.
// The recording stays on this device; it feeds the Voice tab's upload, which prepares it for each session.
(() => {
  const $ = (id) => document.getElementById(id), panel = $("tt");
  if (!panel || !$("voiceFile")) return;
  const box = document.createElement("div");
  box.innerHTML = `<p><label>My own voice: choose an old voice note or video of you <input id="ta_voiceFile" type="file" accept="audio/*,video/mp4,video/webm"></label></p>
<p><button id="ta_voiceUse" type="button" hidden>Use my saved voice</button> <button id="ta_voiceForget" type="button" hidden>Forget it</button></p>
<p id="ta_voiceNote" role="status" class="hint">Use a clear clip of only your voice, with no music. It is heard in your live stream or call, and uses credits.</p>`;
  panel.querySelector("#tt_big").before(box);
  const note = (t) => ($("ta_voiceNote").textContent = t);
  const store = (mode, run) => new Promise((done, fail) => {
    const open = indexedDB.open("my-voice", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("v");
    open.onerror = () => fail(open.error);
    open.onsuccess = () => {
      const t = open.result.transaction("v", mode), r = run(t.objectStore("v"));
      t.oncomplete = () => { open.result.close(); done(r.result); };
      t.onerror = () => fail(t.error);
    };
  });
  const saved = (has) => ($("ta_voiceUse").hidden = $("ta_voiceForget").hidden = !has);
  store("readonly", (s) => s.get("clip")).then((clip) => saved(Boolean(clip))).catch(() => {});

  async function use(file) {
    if ($("voiceRecord").disabled) return note("Your own voice is not available on this site yet.");
    const before = globalThis.liveVoiceClone?.sample(), files = new DataTransfer();
    files.items.add(file);
    $("voiceFile").files = files.files;
    note("Preparing your voice…");
    $("voiceNote").textContent = "";
    await $("voiceFile").onchange();
    const now = globalThis.liveVoiceClone?.sample();
    if (!now || now === before) return note($("voiceNote").textContent || "That recording could not be used.");
    $("voiceOn").checked = true;
    $("voiceOn").onchange();
    $("ta_free").checked = false; // the free device voice would replace theirs
    $("ta_free").onchange();
    await store("readwrite", (s) => s.put(file, "clip")).then(() => saved(true)).catch(() => {});
    note("Your voice is on. If you are already live, stop and go live again.");
  }
  $("ta_voiceFile").onchange = () => {
    const file = $("ta_voiceFile").files[0];
    $("ta_voiceFile").value = "";
    if (file) use(file).catch((e) => note(e.message));
  };
  $("ta_voiceUse").onclick = () => store("readonly", (s) => s.get("clip")).then(use).catch((e) => note(e.message));
  $("ta_voiceForget").onclick = () => store("readwrite", (s) => s.delete("clip")).then(() => { saved(false); note("Removed from this device."); });
})();
