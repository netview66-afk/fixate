// Subtitles on the live picture: what you say, or what you type. Both are part of the video that streams and calls see.
(() => {
  const HOLD = 6000; // how long words stay after the last change

  // The newest words that fit on two lines; a sentence keeps rolling, so older words drop off the front.
  function lines(text, fits, most = 2) {
    const out = [];
    let line = "";
    for (let word of String(text).split(/\s+/).filter(Boolean)) {
      while (word.length > 1 && !fits(word)) { // a very long word is cut, not run off the picture
        let n = word.length - 1;
        while (n > 1 && !fits(word.slice(0, n))) n--;
        if (line) out.push(line);
        out.push(word.slice(0, n));
        word = word.slice(n); line = "";
      }
      const next = line ? `${line} ${word}` : word;
      if (line && !fits(next)) { out.push(line); line = word; } else line = next;
    }
    if (line) out.push(line);
    return out.slice(-most);
  }
  // A clip ends at a pause, or after seven seconds of talking without one.
  const cut = (seconds, quiet) => (seconds >= 2.5 && quiet >= 0.4) || seconds >= 7;
  function wav(parts, rate) {
    const n = parts.reduce((sum, p) => sum + p.length, 0), out = new Uint8Array(44 + n * 2), v = new DataView(out.buffer);
    const word = (at, t) => [...t].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
    word(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); word(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); word(36, "data"); v.setUint32(40, n * 2, true);
    let at = 44;
    for (const p of parts) for (const s of p) { v.setInt16(at, Math.max(-1, Math.min(1, s)) * 32767, true); at += 2; }
    return out;
  }
  // A wrong number is the one mistake that can cost a sale or start a dispute, so a price-looking
  // word is never burned onto the shared picture — the real price always lives on the product card.
  const PRICE = /(?:[₦$£€¢]\s?\d[\d,.]*[km]?\b)|(?:\b\d[\d,.]*[km]?\s?(?:naira|dollars?|pounds?|sterling|euros?|cedis?|shillings?|rand|kobo|bucks?|quid)\b)/gi;
  const guardPrice = (t, on = true) => (on ? String(t).replace(PRICE, "(price \u2014 see product card)") : String(t));
  globalThis.subtitles = { lines, cut, wav, guardPrice };
  if (typeof document === "undefined") return;

  const $ = (id) => document.getElementById(id);
  Object.assign($("sub_phrases").style, { display: "flex", flexWrap: "wrap", gap: "6px" });
  let text = "", until = 0, typed = 0;
  const show = (words) => { text = words; until = Date.now() + HOLD; };
  const note = (t) => ($("sub_note").textContent = t);

  const maskPrice = (t) => guardPrice(t, $("sub_hide_price").checked);
  try { $("sub_hide_price").checked = localStorage.getItem("sub_hide_price") !== "0"; } catch {}
  $("sub_hide_price").onchange = () => { try { localStorage.setItem("sub_hide_price", $("sub_hide_price").checked ? "1" : "0"); } catch {} };

  globalThis.liveSubtitles = (c, w, h) => {
    if (!text || Date.now() > until) return;
    const size = Math.max(16, Math.round(h / (Number($("sub_size").value) || 16)));
    c.save();
    c.font = `700 ${size}px sans-serif`;
    c.textAlign = "center";
    const rows = lines(text, (t) => c.measureText(t).width <= w * 0.86);
    // Lifted above the name and product cards when one of them is showing.
    const state = globalThis.liveScenes?.state, card = state && (state.showName || state.showItem);
    let y = h - (card ? h * 0.34 : h * 0.06) - (rows.length - 1) * size * 1.35;
    for (const row of rows) {
      const wide = c.measureText(row).width + size;
      c.fillStyle = "rgba(0,0,0,.82)";
      c.fillRect((w - wide) / 2, y - size, wide, size * 1.35);
      c.fillStyle = "#fff";
      c.fillText(row, w / 2, y);
      y += size * 1.35;
    }
    c.restore();
  };

  // The languages offered to the browser. It says so if it cannot write one of them.
  const CODES = ("en-NG en-GB en-US en-GH en-KE en-ZA en-IN af-ZA am-ET ar-SA ar-EG az-AZ bg-BG bn-BD bn-IN ca-ES cs-CZ da-DK de-DE el-GR es-ES es-MX es-US et-EE eu-ES fa-IR " +
    "fi-FI fil-PH fr-FR gl-ES gu-IN ha-NG he-IL hi-IN hr-HR hu-HU hy-AM id-ID ig-NG is-IS it-IT ja-JP jv-ID ka-GE kk-KZ km-KH kn-IN ko-KR lo-LA lt-LT lv-LV mk-MK ml-IN " +
    "mn-MN mr-IN ms-MY my-MM nb-NO ne-NP nl-NL pa-IN pl-PL pt-BR pt-PT ro-RO ru-RU rw-RW si-LK sk-SK sl-SI so-SO sq-AL sr-RS su-ID sv-SE sw-KE sw-TZ ta-IN te-IN th-TH " +
    "tr-TR uk-UA ur-PK uz-UZ vi-VN yo-NG zh-CN zh-TW yue-Hant-HK zu-ZA").split(" ");
  const names = new Intl.DisplayNames(["en"], { type: "language" });
  const named = CODES.map((code) => [names.of(code), code]);
  // Every language by name, starting on the one this device is set to, wherever the person is.
  $("sub_lang").append(...named.sort((a, b) => a[0].localeCompare(b[0])).map(([name, code]) => new Option(name, code)));
  const device = navigator.language || "en-US";
  $("sub_lang").value = CODES.find((c) => c === device) ?? CODES.find((c) => c.split("-")[0] === device.split("-")[0]) ?? "en-US";

  $("sub_to").append(...[...$("sub_lang").options].map((o) => new Option(o.text, o.value)));
  $("sub_lang").append(new Option("Another language (AI finds it)", "auto"));

  // ---- typed words ----
  let speaking = false;
  // loud: spoken even when "Speak my typed messages" is off (the typing-only panel always speaks).
  function send(words = $("sub_type").value.trim(), loud = false) {
    words = String(words).trim().slice(0, 140);
    if (!words) return;
    show(words);
    typed = Date.now();
    $("sub_type").value = "";
    if (loud || $("sub_aloud").checked) speak(words);
  }
  globalThis.liveTyped = (words) => send(words, true);
  // ---- one-tap phrases, kept on this device ----
  let phrases = ["Hello", "Yes", "No", "Please wait", "Thank you", "Can you say that again?"], removing = false;
  try { const saved = JSON.parse(localStorage.getItem("sub_phrases")); if (Array.isArray(saved)) phrases = saved.filter((p) => typeof p === "string").slice(0, 24); } catch {}
  const store = () => { try { localStorage.setItem("sub_phrases", JSON.stringify(phrases)); } catch {} };
  function drawPhrases() {
    $("sub_phrases").replaceChildren(...phrases.map((phrase, i) => Object.assign(document.createElement("button"), {
      type: "button", textContent: removing ? `Remove “${phrase}”` : phrase,
      onclick: () => {
        if (removing) { phrases.splice(i, 1); store(); return drawPhrases(); }
        $("sub_type").value = phrase;
        send();
      },
    })));
  }
  $("sub_keep").onclick = () => {
    const words = $("sub_type").value.trim();
    if (!words) return note("Type the words first, then save them.");
    if (phrases.length >= 24) return note("You have 24 phrases. Remove one first.");
    if (!phrases.includes(words)) phrases.push(words);
    $("sub_type").value = ""; store(); drawPhrases();
  };
  $("sub_edit").onclick = () => { removing = !removing; $("sub_edit").setAttribute("aria-pressed", removing); $("sub_edit").textContent = removing ? "Done removing" : "Remove phrases"; drawPhrases(); };
  drawPhrases();
  try { $("sub_aloud").checked = localStorage.getItem("sub_aloud") === "1"; } catch {}
  $("sub_aloud").onchange = () => { try { localStorage.setItem("sub_aloud", $("sub_aloud").checked ? "1" : ""); } catch {} };
  // Speech already made is used again: a repeated phrase is quicker and is not charged twice.
  const made = new Map();

  // The device's own voice. Only people near the device can count on hearing it.
  function deviceVoice(words, why) {
    if (why) note(`${why} Using this device's voice, which your stream or call may not hear.`);
    if (!window.speechSynthesis) return;
    const voice = new SpeechSynthesisUtterance(words);
    voice.lang = $("sub_lang").value === "auto" ? "" : $("sub_lang").value;
    speaking = true; // so the computer's own voice is not written out again
    voice.onend = voice.onerror = () => setTimeout(() => (speaking = false), 500);
    speechSynthesis.cancel();
    speechSynthesis.speak(voice);
  }
  async function speak(words) {
    try {
      let out = made.get(words);
      if (!out) {
        const r = await fetch("/api/speak", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: words }) });
        out = await r.json().catch(() => ({}));
        if (!r.ok) return deviceVoice(words, out.error || "Sign in to send your voice.");
        made.set(words, out);
        if (made.size > 30) made.delete(made.keys().next().value);
      }
      const raw = Uint8Array.from(atob(out.audio), (c) => c.charCodeAt(0));
      const pcm = new Int16Array(raw.buffer, String.fromCharCode(...raw.subarray(0, 4)) === "RIFF" ? 44 : 0);
      const samples = Float32Array.from(pcm, (v) => v / 0x8000);
      const speakers = globalThis.liveSpeakers;
      if (speakers?.size) {
        for (const say of speakers) say(samples, out.rate);
        return note(globalThis.liveVoiceClone?.enabled?.() ? "Sent in your AI voice." : "Sent to your stream or call. Switch on your AI voice to send it in your own voice.");
      }
      // Nothing is listening yet: play it here so it can be checked.
      const audio = new AudioContext(), buffer = audio.createBuffer(1, samples.length, out.rate);
      buffer.getChannelData(0).set(samples);
      const node = audio.createBufferSource();
      node.buffer = buffer;
      node.connect(audio.destination);
      speaking = true;
      node.onended = () => { speaking = false; audio.close(); };
      node.start();
      note("Played on this device. Start a stream or call to send it, in your AI voice if that is on.");
    } catch { deviceVoice(words, "Could not reach the site."); }
  }
  $("sub_send").onclick = () => send();
  $("sub_type").onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); send(); } };

  // ---- spoken words ----
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  const on = $("sub_on");
  let listener = null, started = 0, quick = 0;
  if (!Speech) $("sub_engine").value = "ai";
  // ---- the AI listener: sends short clips, shows what comes back ----
  let ai = null;
  const stopAi = () => { const a = ai; ai = null; a?.node.disconnect(); a?.audio.close(); a?.mic.getTracks().forEach((t) => t.stop()); };
  async function listenAi() {
    const mine = (ai = { node: { disconnect() {} }, audio: { close() {} }, mic: { getTracks: () => [] } });
    let mic;
    try { mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch { if (ai === mine) give("Allow the microphone in your browser, then switch subtitles on again."); return; }
    if (ai !== mine) return mic.getTracks().forEach((t) => t.stop());
    const audio = new AudioContext({ sampleRate: 16000 }), node = audio.createScriptProcessor(4096, 1, 1);
    Object.assign(mine, { mic, audio, node });
    let parts = [], seconds = 0, quiet = 0, voiced = 0, queue = Promise.resolve(), waiting = 0;
    node.onaudioprocess = (e) => {
      // Credits are used while you are live, and also during an explicit 30-second test — both run the real thing.
      if ((document.body.dataset.state !== "live" && !testing) || speaking) { parts = []; seconds = quiet = voiced = 0; return; }
      const heard = new Float32Array(e.inputBuffer.getChannelData(0)), long = heard.length / audio.sampleRate;
      const loud = Math.sqrt(heard.reduce((sum, s) => sum + s * s, 0) / heard.length) > 0.012;
      parts.push(heard); seconds += long; quiet = loud ? 0 : quiet + long; if (loud) voiced += long;
      if (!cut(seconds, quiet)) return;
      const file = wav(parts, audio.sampleRate), spoke = voiced >= 0.3;
      parts = []; seconds = quiet = voiced = 0;
      if (!spoke || waiting >= 2) return; // silence costs nothing; a slow line skips rather than falls behind
      waiting++;
      queue = queue.then(() => hear(file, mine)).finally(() => waiting--);
    };
    audio.createMediaStreamSource(mic).connect(node);
    node.connect(audio.destination);
    note("AI subtitles start when you are live. They appear a few seconds after you speak.");
  }
  async function hear(file, mine) {
    let data = "";
    for (let i = 0; i < file.length; i += 8192) data += String.fromCharCode(...file.subarray(i, i + 8192));
    try {
      const r = await fetch("/api/subtitles", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ data: btoa(data), from: $("sub_lang").value, to: $("sub_to").value }) });
      const out = await r.json().catch(() => ({}));
      if (ai !== mine) return;
      if ([401, 402, 503].includes(r.status)) return give(out.error || "Sign in to use AI subtitles.");
      if (!r.ok) return note(out.error || "AI subtitles did not work just now.");
      if (out.text && Date.now() - typed >= 3000) show(maskPrice(out.text));
    } catch { if (ai === mine) note("Subtitles need the internet."); }
  }
  const stop = () => { const l = listener; listener = null; l?.abort(); stopAi(); };
  const give = (why) => { on.checked = false; stop(); note(why); };
  function listen() {
    const r = new Speech();
    Object.assign(r, { lang: $("sub_lang").value, continuous: true, interimResults: true });
    r.onresult = (e) => {
      if (speaking || Date.now() - typed < 3000) return; // leave a typed message up long enough to read
      let words = "";
      for (let i = e.resultIndex; i < e.results.length; i++) words += `${e.results[i][0].transcript} `;
      if (words.trim()) { quick = 0; show(maskPrice(words.trim())); }
    };
    r.onerror = (e) => {
      if (["not-allowed", "service-not-allowed", "audio-capture"].includes(e.error)) give("Allow the microphone in your browser, then switch subtitles on again.");
      else if (e.error === "language-not-supported") give("This browser cannot write that language. Choose another.");
      else if (e.error === "network") note("Subtitles need the internet. Trying again.");
    };
    // The browser stops listening after a while, so it is started again. Repeated instant stops mean it cannot work here.
    r.onend = () => {
      if (listener !== r) return;
      quick = Date.now() - started < 1500 ? quick + 1 : 0;
      if (quick > 5) return give("Subtitles keep stopping. Check your internet and microphone, then switch them on again.");
      setTimeout(() => { if (listener === r) listen(); }, quick * 500);
    };
    listener = r;
    started = Date.now();
    try { r.start(); note("Listening. Your words appear on the video."); } catch { give("Subtitles did not start. Try again."); }
  }
  // Translating, or an unnamed language, is beyond the browser.
  function startEngine() {
    if (!Speech || $("sub_to").value || $("sub_lang").value === "auto") $("sub_engine").value = "ai";
    if ($("sub_engine").value === "ai") listenAi(); else listen();
  }
  on.onchange = () => {
    stop(); quick = 0; testing = false; $("sub_test").textContent = "Test for 30 seconds";
    if (!on.checked) { text = ""; note(""); return; }
    startEngine();
  };
  const again = () => { if (on.checked) on.onchange(); };

  // Lets a seller check, before going live, how well this actually writes what they say — with
  // real prices and product names — instead of only finding out once viewers are watching.
  let testing = false, testTimer;
  const endTest = () => {
    testing = false;
    $("sub_test").textContent = "Test for 30 seconds";
    if (document.body.dataset.state !== "live") { on.checked = false; stop(); text = ""; note(""); }
  };
  $("sub_test").onclick = () => {
    clearTimeout(testTimer);
    if (testing) return endTest();
    if (document.body.dataset.state === "live") return note("You are already live \u2014 subtitles are already running for real.");
    stop(); quick = 0; testing = true; on.checked = true;
    note(($("sub_engine").value === "ai" ? "Testing with AI \u2014 billed the normal credits. " : "Testing \u2014 free, nothing leaves this browser. ")
      + "Speak the way you would actually sell, with prices and product names.");
    startEngine();
    $("sub_test").textContent = "Stop test";
    testTimer = setTimeout(() => testing && endTest(), 30_000);
  };
  $("sub_to").onchange = () => { if ($("sub_to").value) $("sub_engine").value = "ai"; again(); };
  $("sub_engine").onchange = () => {
    if ($("sub_engine").value === "browser") { $("sub_to").value = ""; if ($("sub_lang").value === "auto") $("sub_lang").value = "en-US"; }
    again();
  };
  $("sub_lang").onchange = () => { try { localStorage.setItem("sub_lang", $("sub_lang").value); } catch {} again(); };
  try { const saved = localStorage.getItem("sub_lang"); if (saved) $("sub_lang").value = saved; } catch {}
})();
