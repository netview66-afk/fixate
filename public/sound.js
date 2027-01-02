(() => {
  const el = (id) => document.getElementById(id);
  let recorder, recorded;
  const note = (t) => (el("note").textContent = t);

  el("record").onclick = async () => {
    if (recorder?.state === "recording") return recorder.stop();
    try {
      const mic = await navigator.mediaDevices.getUserMedia({ audio: true }), parts = [];
      recorder = new MediaRecorder(mic);
      recorder.ondataavailable = (e) => parts.push(e.data);
      recorder.onstop = () => {
        mic.getTracks().forEach((t) => t.stop());
        recorded = new Blob(parts, { type: recorder.mimeType });
        el("voiceFile").value = "";
        el("record").textContent = "Record again";
        video.pause();
        video.muted = false;
        note("Voiceover recorded. Choose “Apply sound”.");
      };
      el("voiceAt").value = video.currentTime.toFixed(1);
      video.muted = true; // so the speakers are not recorded
      recorder.start();
      video.play();
      el("record").textContent = "Stop recording";
      video.addEventListener("ended", () => recorder.state === "recording" && recorder.stop(), { once: true });
    } catch { note("Could not use the microphone."); }
  };
  el("voiceFile").onchange = () => (recorded = undefined);

  el("applySound").onclick = async () => {
    if (busy || !file || !isVideo()) return note("Add a video first.");
    const music = el("musicFile").files[0], voice = el("voiceFile").files[0] ?? recorded;
    if ([music, voice].some((f) => f?.size > 20e6)) return note("Use sound files under 20 MB.");
    busy = true;
    update();
    note("Mixing the sound…");
    try {
      const value = (id) => Number(el(id).value) / 100;
      show(await api("/api/studio/sound", {
        video: await upload(file), music: music && (await upload(music)), voice: voice && (await upload(voice)),
        levels: { original: value("volOriginal"), music: value("volMusic"), voice: value("volVoice") },
        voiceAt: Number(el("voiceAt").value), duck: el("duck").checked,
      }), "video");
      note("Done. Play it, then keep it to carry on editing.");
    } catch (e) { note(e.message); }
    busy = false;
    update();
  };
  el("file").addEventListener("change", () => { recorded = undefined; el("record").textContent = "Record voiceover"; el("musicFile").value = el("voiceFile").value = ""; });
})();
