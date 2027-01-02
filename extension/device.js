// Runs inside the call page. Adds "Live Studio" to its camera and microphone lists.
(() => {
  const media = navigator.mediaDevices;
  if (!media) return;
  const VIDEO = "live-studio-camera", AUDIO = "live-studio-voice";
  const NAMES = { [VIDEO]: "Live Studio virtual camera", [AUDIO]: "Live Studio voice" };
  const realList = media.enumerateDevices.bind(media), realGet = media.getUserMedia.bind(media);
  const device = (deviceId, kind) => {
    const d = { deviceId, kind, label: NAMES[deviceId], groupId: "live-studio" };
    return Object.assign(Object.create(window.InputDeviceInfo?.prototype ?? Object.prototype, Object.fromEntries(Object.entries(d).map(([k, v]) => [k, { value: v, enumerable: true }]))), { toJSON: () => d, getCapabilities: () => ({ deviceId }) });
  };
  // In automatic mode Live Studio is listed first, which most call pages take as the default.
  media.enumerateDevices = async () => {
    const real = await realList(), ours = [device(VIDEO, "videoinput"), device(AUDIO, "audioinput")];
    return auto ? [...ours, ...real] : [...real, ...ours];
  };

  const chosen = (c, id) => [c?.deviceId, c?.deviceId?.exact, c?.deviceId?.ideal].flat().includes(id);

  let asked = 0, auto = false;
  const waiting = new Map();
  window.addEventListener("message", ({ source, data }) => {
    if (source !== window || data?.from !== "live-studio-bridge") return;
    if ("auto" in data) return void (auto = data.auto);
    waiting.get(data.id)?.(data);
    waiting.delete(data.id);
  });

  // Tell Live Studio when a call stops using it, so it can switch the microphone off.
  const open = new Set();
  const hangUp = (call) => { if (open.delete(call)) window.postMessage({ from: "live-studio-device", bye: call }, location.origin); };
  window.addEventListener("pagehide", () => [...open].forEach(hangUp));

  async function studioTracks() {
    const pc = new RTCPeerConnection();
    const video = pc.addTransceiver("video", { direction: "recvonly" }), audio = pc.addTransceiver("audio", { direction: "recvonly" });
    await pc.setLocalDescription(await pc.createOffer());
    await gathered(pc);
    const id = `${Date.now()}-${++asked}`;
    const reply = await new Promise((ok) => {
      waiting.set(id, ok);
      setTimeout(() => ok({ error: "Live Studio did not answer." }), 8000);
      window.postMessage({ from: "live-studio-device", id, sdp: pc.localDescription.sdp }, location.origin);
    });
    if (reply.error) { pc.close(); throw new DOMException(reply.error, "NotReadableError"); }
    open.add(id);
    await pc.setRemoteDescription({ type: "answer", sdp: reply.sdp });
    // Both ends are on this computer, so ask for no playback buffer.
    for (const { receiver } of [video, audio]) {
      if ("jitterBufferTarget" in receiver) receiver.jitterBufferTarget = 0;
      if ("playoutDelayHint" in receiver) receiver.playoutDelayHint = 0;
    }
    return { pc, id, silent: reply.silent, [VIDEO]: video.receiver.track, [AUDIO]: audio.receiver.track };
  }

  media.getUserMedia = async (constraints = {}) => {
    // Automatic mode applies only when the page named no device, so a camera you pick yourself is kept.
    const unnamed = (c) => auto && !!c && !c.deviceId;
    const wantVideo = chosen(constraints.video, VIDEO) || unnamed(constraints.video);
    const wantAudio = chosen(constraints.audio, AUDIO) || unnamed(constraints.audio);
    const picked = chosen(constraints.video, VIDEO) || chosen(constraints.audio, AUDIO);
    if (!wantVideo && !wantAudio) return realGet(constraints);
    const rest = { video: wantVideo ? false : constraints.video ?? false, audio: wantAudio ? false : constraints.audio ?? false };
    const stream = rest.video || rest.audio ? await realGet(rest) : new MediaStream();
    let got, micBack = false;
    try {
      got = await studioTracks();
      // Never swap in a silent microphone the person did not pick themselves.
      micBack = wantAudio && got.silent && !chosen(constraints.audio, AUDIO);
    } catch (err) {
      stream.getTracks().forEach((t) => t.stop());
      if (!picked) return realGet(constraints); // Live Studio is not live: use the normal camera
      throw err;
    }
    if (micBack) {
      got[AUDIO].stop();
      (await realGet({ audio: constraints.audio })).getAudioTracks().forEach((t) => stream.addTrack(t));
    }
    const wanted = [wantVideo && VIDEO, wantAudio && !micBack && AUDIO].filter(Boolean);
    let left = wanted.length;
    for (const id of wanted) {
      const track = got[id], settings = track.getSettings.bind(track), stop = track.stop.bind(track);
      let stopped = false;
      Object.defineProperty(track, "label", { value: NAMES[id] });
      track.getSettings = () => ({ ...settings(), deviceId: id, groupId: "live-studio" });
      track.stop = () => { if (stopped) return; stopped = true; stop(); if (!--left) { got.pc.close(); hangUp(got.id); } };
      stream.addTrack(track);
    }
    return stream;
  };

  function gathered(pc) {
    return new Promise((ok) => {
      if (pc.iceGatheringState === "complete") return ok();
      pc.addEventListener("icegatheringstatechange", () => pc.iceGatheringState === "complete" && ok());
      setTimeout(ok, 2000);
    });
  }
})();
