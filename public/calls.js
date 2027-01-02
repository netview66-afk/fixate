// Answers the Live Studio browser extension, which shows this picture and voice as a camera in calls.
import { picture, voice } from "./output.js";

const note = (text) => (document.getElementById("extNote").textContent = text);
const input = document.getElementById("callDelay");
const calls = new Map(); // call id -> connection
let shared; // made once for all calls, closed when the last one ends
// A new delay applies to calls already running.
input.addEventListener("change", () => shared?.then(([, sound]) => sound.update()));

function close(id) {
  const pc = calls.get(id);
  if (!calls.delete(id)) return;
  pc.close();
  if (calls.size || !shared) return;
  shared.then(([video, sound]) => { video.stop(); sound.stop(); });
  shared = undefined;
  note("Extension connected. No call is using it.");
}

async function answer(id, sdp) {
  shared ??= Promise.all([picture(), voice(input)]);
  const pc = new RTCPeerConnection();
  calls.set(id, pc);
  try {
    const [video, sound] = await shared;
    await pc.setRemoteDescription({ type: "offer", sdp });
    for (const t of pc.getTransceivers()) {
      t.direction = "sendonly";
      await t.sender.replaceTrack(t.receiver.track.kind === "video" ? video.track : sound.track);
    }
    await pc.setLocalDescription(await pc.createAnswer());
    // Both ends are on this computer, so keep the full picture instead of starting small.
    const sender = pc.getSenders().find((s) => s.track?.kind === "video");
    const settings = sender.getParameters();
    settings.degradationPreference = "maintain-resolution";
    for (const e of settings.encodings) e.maxBitrate = 6_000_000;
    await sender.setParameters(settings);
    await new Promise((ok) => {
      if (pc.iceGatheringState === "complete") return ok();
      pc.addEventListener("icegatheringstatechange", () => pc.iceGatheringState === "complete" && ok());
      setTimeout(ok, 2000);
    });
    // The call page closing its side does not always tell us, so a lost link counts as ended.
    pc.onconnectionstatechange = () => ["failed", "closed"].includes(pc.connectionState) && close(id);
    note(sound.silent ? "In a call, without sound: allow the microphone on this page." : "A call is using your Live Studio picture and voice.");
    return pc.localDescription.sdp;
  } catch (err) {
    close(id);
    throw err;
  }
}

// Ask for the microphone while this tab is in front, not later when a call is waiting behind it.
let connected = false, asked = false;
async function askMic() {
  if (asked || !connected || document.body.dataset.state !== "live" || globalThis.liveTypingOnly) return;
  asked = true;
  try { (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach((t) => t.stop()); } catch {}
}
new MutationObserver(askMic).observe(document.body, { attributeFilter: ["data-state"] });

window.addEventListener("message", async ({ source, data }) => {
  if (source !== window || data?.from !== "live-studio-extension") return;
  if (data.bye) return close(data.bye);
  if (data.connected) return (connected = true), askMic(), note("Extension connected. In your call, choose Live Studio as camera and microphone.");
  const reply = (body) => window.postMessage({ from: "live-studio-app", id: data.id, ...body }, location.origin);
  if (document.body.dataset.state !== "live") return reply({ error: "Press Go live in Live Studio first." });
  try { reply({ sdp: await answer(data.call, data.sdp), silent: (await shared)?.[1].silent }); } catch (err) { reply({ error: err.message }); }
});
input.addEventListener("change", () => shared?.then(([, sound]) => sound.update()));
