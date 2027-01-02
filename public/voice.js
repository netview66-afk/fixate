// Records a short sample of the seller's own voice, has the server sign it (so no voice is stored
// there), and exposes it to output.js as globalThis.liveVoiceClone, read by voice() when live.
(() => {
  const $ = (id) => document.getElementById(id);
  const RECORD_MS = 8000;
  let sample; // { audio, exp, sig } once recorded and signed
  let recorder, timer;

  const note = (text) => { $("voiceNote").textContent = text; };

  async function checkReady() {
    try {
      const modes = await (await fetch("/api/modes")).json();
      // A booked session brings its own voice computer, so the shared one does not have to be set up.
      if (modes.voice === false && !new URLSearchParams(location.search).has("booking")) {
        $("voiceStatus").textContent = "AI voice is not available yet.";
        $("voiceRecord").disabled = true;
      } else {
        $("voiceStatus").textContent = sample ? "Your sample is ready." : "Not recorded yet.";
      }
    } catch {
      // Keep the button usable even if this check fails; /api/voice-token will say if it is really off.
    }
  }
  checkReady();

  function toDataUrl(blob) {
    return new Promise((ok, fail) => {
      const reader = new FileReader();
      reader.onload = () => ok(reader.result);
      reader.onerror = () => fail(reader.error);
      reader.readAsDataURL(blob);
    });
  }

  $("voiceRecord").onclick = async () => {
    if (recorder?.state === "recording") {
      recorder.stop();
      return;
    }
    let mic;
    try {
      mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      return note("Allow the microphone to record your voice.");
    }
    const chunks = [];
    recorder = new MediaRecorder(mic);
    recorder.ondataavailable = (e) => chunks.push(e.data);
    recorder.onstop = async () => {
      clearTimeout(timer);
      mic.getTracks().forEach((t) => t.stop());
      $("voiceRecord").textContent = "Record my voice";
      note("Checking…");
      try {
        const blob = new Blob(chunks, { type: recorder.mimeType });
        const audio = await toDataUrl(blob);
        const res = await fetch("/api/voice-sample", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ audio }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Could not save the sample.");
        sample = data;
        $("voicePlay").src = URL.createObjectURL(blob);
        $("voicePlay").hidden = false;
        $("voiceOn").disabled = false;
        $("voiceStatus").textContent = "Your sample is ready.";
        note("Recorded. Turn on \u201cUse my AI voice\u201d below.");
      } catch (err) {
        note(err.message);
      }
    };
    recorder.start();
    $("voiceRecord").textContent = "Stop (recording\u2026)";
    note(`Say a few sentences in your normal voice, up to ${RECORD_MS / 1000} seconds.`);
    timer = setTimeout(() => recorder.state === "recording" && recorder.stop(), RECORD_MS);
  };

  // Sends a sample to be signed, and makes it the voice for the next live session.
  async function use(blob, ready) {
    const res = await fetch("/api/voice-sample", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ audio: await toDataUrl(blob) }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Could not save the sample.");
    sample = data;
    $("voicePlay").src = URL.createObjectURL(blob);
    $("voicePlay").hidden = false;
    $("voiceOn").disabled = false;
    $("voiceStatus").textContent = ready;
  }

  // Any audio file becomes a short mono clip small enough to send: 6 seconds from the first sound.
  const RATE = 16000;
  async function trim(file) {
    const context = new OfflineAudioContext(1, 1, RATE);
    const sound = await context.decodeAudioData(await file.arrayBuffer()).catch(() => { throw new Error("That file has no sound this browser can read. Try MP3 or WAV."); });
    const all = sound.getChannelData(0), first = Math.max(0, all.findIndex((v) => Math.abs(v) > 0.02));
    const part = all.subarray(first, first + RATE * 6);
    if (part.length < RATE) throw new Error("The clip needs at least one second of sound.");
    const wav = new DataView(new ArrayBuffer(44 + part.length * 2));
    const text = (at, s) => [...s].forEach((c, i) => wav.setUint8(at + i, c.charCodeAt(0)));
    text(0, "RIFF"); wav.setUint32(4, 36 + part.length * 2, true); text(8, "WAVEfmt ");
    wav.setUint32(16, 16, true); wav.setUint16(20, 1, true); wav.setUint16(22, 1, true);
    wav.setUint32(24, RATE, true); wav.setUint32(28, RATE * 2, true); wav.setUint16(32, 2, true); wav.setUint16(34, 16, true);
    text(36, "data"); wav.setUint32(40, part.length * 2, true);
    part.forEach((v, i) => wav.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 32767, true));
    return new Blob([wav], { type: "audio/wav" });
  }

  $("voiceFile").onchange = async () => {
    const file = $("voiceFile").files[0];
    $("voiceFile").value = ""; // so the same file can be chosen again
    if (!file) return;
    if (file.size > 20e6) return note("Choose a file under 20 MB.");
    note("Checking…");
    try {
      await use(await trim(file), "Your character voice is ready.");
      note("Turn on \u201cUse my AI voice\u201d below. If you are already live, stop and start again.");
    } catch (err) {
      note(err.message);
    }
  };

  $("voiceOn").onchange = () => {
    if ($("voiceOn").checked && !sample) { $("voiceOn").checked = false; return note("Record or upload a voice first."); }
    if ($("voiceOn").checked) document.dispatchEvent(new Event("ai-voice-on"));
    note($("voiceOn").checked ? "On. Starting a live session will use your AI voice." : "Off.");
  };

  document.addEventListener("live-voice-status", (e) => note(e.detail));

  // A warning that stays on screen, whichever tab is open, until it is dismissed.
  document.addEventListener("ai-voice-failed", (e) => {
    document.getElementById("micAlarm")?.remove();
    const box = Object.assign(document.createElement("div"), { id: "micAlarm" });
    box.setAttribute("role", "alert");
    box.style.cssText = "position:fixed;left:12px;right:12px;top:12px;z-index:100;display:flex;gap:12px;align-items:center;padding:14px 16px;border-radius:10px;background:#b3001b;color:#fff;font-weight:700;box-shadow:0 6px 24px rgb(0 0 0/.35)";
    const text = Object.assign(document.createElement("span"), { textContent: `🔇 ${e.detail}` });
    text.style.flex = "1";
    box.append(text, Object.assign(document.createElement("button"), { type: "button", textContent: "Dismiss", onclick: () => box.remove() }));
    document.body.append(box);
    note(e.detail);
  });

  globalThis.liveVoiceClone = {
    enabled: () => $("voiceOn").checked,
    sample: () => sample,
  };
})();
