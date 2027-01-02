// Check the microphone, and hear the AI voice, before going live.
import { startAiVoice } from "./output.js";

const $ = (id) => document.getElementById(id), say = (t) => ($("micNote").textContent = t);
const booked = new URLSearchParams(location.search).has("booking");
const live = () => document.body.dataset.state === "live";

// Free and private: the recording stays in this browser.
$("micTest").onclick = async () => {
  $("micTest").disabled = true;
  let mic, audio, timer;
  try {
    mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    audio = new AudioContext();
    const meter = audio.createAnalyser(), data = new Float32Array(meter.fftSize), chunks = [];
    audio.createMediaStreamSource(mic).connect(meter);
    let loudest = 0;
    $("micLevel").hidden = false;
    timer = setInterval(() => {
      meter.getFloatTimeDomainData(data);
      const peak = data.reduce((n, v) => Math.max(n, Math.abs(v)), 0);
      loudest = Math.max(loudest, peak);
      $("micLevel").value = peak;
    }, 100);
    const rec = new MediaRecorder(mic);
    rec.ondataavailable = (e) => chunks.push(e.data);
    const done = new Promise((ok) => (rec.onstop = ok));
    say("Speak now. Recording for 5 seconds…");
    rec.start();
    await new Promise((ok) => setTimeout(ok, 5000));
    rec.stop();
    await done;
    $("micPlay").src = URL.createObjectURL(new Blob(chunks, { type: rec.mimeType }));
    $("micPlay").hidden = false;
    say(loudest < 0.05 ? "Very quiet. Check that the right microphone is selected and move closer."
      : loudest > 0.98 ? "Too loud and may crackle. Move back a little." : "Your microphone works. Press play to hear it.");
  } catch {
    say("Allow the microphone, then try again.");
  } finally {
    clearInterval(timer);
    mic?.getTracks().forEach((t) => t.stop());
    audio?.close();
    $("micLevel").hidden = true;
    $("micTest").disabled = false;
  }
};

// The AI voice needs a voice computer, so it is offered inside a paid booking only, at no extra charge.
let running;
const stop = () => {
  if (!running) return;
  clearTimeout(running.timer);
  running.ai.stop();
  running.audio.close();
  running = null;
  $("aiTest").textContent = "Hear my AI voice";
};
$("aiTest").hidden = !booked;
$("aiTest").onclick = async () => {
  if (running) return stop(), say("Test stopped.");
  if (live()) return say("Stop going live before testing.");
  const sample = globalThis.liveVoiceClone?.sample();
  if (!sample) return say("Record your voice sample first.");
  $("aiTest").disabled = true;
  const audio = new AudioContext();
  try {
    say("Connecting…");
    const ai = await startAiVoice(audio, audio.destination, sample);
    running = { ai, audio, timer: setTimeout(() => { stop(); say("Test ended."); }, 30_000) };
    $("aiTest").textContent = "Stop test";
    say("Wear headphones and speak. You will hear the AI voice after a short delay. This stops after 30 seconds.");
  } catch (e) {
    audio.close();
    say(e.message);
  }
  $("aiTest").disabled = false;
};
// The voice computer takes one connection, so the test ends as soon as anything else is pressed.
document.addEventListener("click", (e) => { if (running && e.target.closest("button") && e.target.id !== "aiTest") stop(); }, true);
addEventListener("pagehide", stop);
