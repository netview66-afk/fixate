// The finished picture and the delayed voice, shared by platform streaming and browser calls.
export const seconds = (input) => Math.min(5, Math.max(0, Number(input.value) / 1000 || 0));

// What the preview shows (with its label) on a 1280x720 track that keeps running in a background tab.
export function picture() {
  const canvas = Object.assign(document.createElement("canvas"), { width: 1280, height: 720 });
  const ctx = canvas.getContext("2d");
  const track = canvas.captureStream(0).getVideoTracks()[0];
  const from = document.getElementById("preview");
  const draw = () => {
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, 1280, 720);
    if (document.body.dataset.state === "live") {
      const scale = Math.min(1280 / from.width, 720 / from.height), w = from.width * scale, h = from.height * scale;
      ctx.drawImage(from, (1280 - w) / 2, (720 - h) / 2, w, h);
    } else {
      // The camera session ended while others are still watching.
      ctx.fillStyle = "#fff";
      ctx.font = "48px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("Be right back", 640, 360);
    }
    track.requestFrame();
  };
  draw();
  // Copy each picture the moment the preview has it.
  from.addEventListener("painted", draw);
  return { track, stop: () => { from.removeEventListener("painted", draw); track.stop(); } };
}

// Turns microphone sound into 16 kHz whole numbers. Each output sample is the average of the input samples it
// covers, which removes the high sounds that would otherwise fold back into the voice. It carries on exactly
// where the last chunk stopped, so nothing is lost or repeated at the joins.
export function downsampler(rateIn, rateOut = 16000) {
  // Positions are kept as whole numbers (in 1/rateOut of an input sample), so the result never depends on rounding.
  let carry = new Float32Array(0), at = 0;
  const run = (input) => {
    const buf = new Float32Array(carry.length + input.length);
    buf.set(carry);
    buf.set(input, carry.length);
    const out = [];
    while (at + rateIn <= buf.length * rateOut) {
      const a = Math.floor(at / rateOut), b = Math.max(a + 1, Math.floor((at + rateIn) / rateOut));
      let sum = 0;
      for (let k = a; k < b; k++) sum += buf[k];
      const v = Math.max(-1, Math.min(1, sum / (b - a)));
      out.push(v < 0 ? v * 0x8000 : v * 0x7fff);
      at += rateIn;
    }
    const used = Math.floor(at / rateOut);
    carry = buf.slice(used);
    at -= used * rateOut;
    return Int16Array.from(out);
  };
  run.reset = () => { carry = new Float32Array(0); at = 0; };
  return run;
}

// Captures the microphone at 16kHz mono (plenty for voice) and sends it to the AI voice worker in
// small chunks.
function startMicCapture(audio, mic, onChunk, chunkMs) {
  const src = audio.createMediaStreamSource(mic);
  const IN_RATE = 16000;
  // ScriptProcessorNode is deprecated but needs no extra module file to load; an AudioWorklet
  // would be the modern, lower-latency replacement if this is worth revisiting later.
  // Smaller chunks mean less delay but more work for the page. Only these sizes are allowed; 4096 is about 85 ms.
  const sizes = [256, 512, 1024, 2048, 4096, 8192, 16384];
  const wanted = chunkMs ? (chunkMs / 1000) * audio.sampleRate : 4096;
  const size = sizes.reduce((best, n) => (Math.abs(Math.log(n / wanted)) < Math.abs(Math.log(best / wanted)) ? n : best));
  const proc = audio.createScriptProcessor(size, 1, 1);
  const down = downsampler(audio.sampleRate, IN_RATE);
  proc.onaudioprocess = (e) => {
    if (globalThis.liveMuted) return down.reset(); // sound from before a mute is not joined to sound after it
    onChunk(down(e.inputBuffer.getChannelData(0)).buffer);
  };
  const sink = audio.createGain();
  sink.gain.value = 0; // a processor node only runs once it reaches a real destination
  src.connect(proc).connect(sink).connect(audio.destination);
  return { inRate: IN_RATE, stop: () => { proc.disconnect(); src.disconnect(); sink.disconnect(); } };
}

// Plays back PCM chunks from the AI voice worker one after another, with no gaps, as they arrive.
function startPcmPlayer(audio, destNode, sampleRate) {
  let nextTime = 0;
  const playing = new Set();
  return {
    push: (buffer) => {
      const pcm = new Int16Array(buffer);
      const buf = audio.createBuffer(1, pcm.length, sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 0x8000;
      const node = audio.createBufferSource();
      node.buffer = buf;
      node.connect(destNode);
      const at = Math.max(audio.currentTime, nextTime);
      node.start(at);
      nextTime = at + buf.duration;
      playing.add(node);
      node.onended = () => playing.delete(node);
    },
    stop: () => { for (const n of playing) { try { n.stop(); } catch {} } },
  };
}

// Your voice, re-spoken in your cloned AI voice, live. Needs a recorded sample (public/voice.js)
// and a GPU worker (see gpu/README.md and VOICE_WORKER_URL); throws if either is missing or the
// worker cannot be reached. The caller then stays muted: the plain microphone is never used instead.
// noMic: typing only. Nothing is recorded, so the microphone is never opened; only typed words go through the voice.
export async function startAiVoice(audio, destGate, sample, { noMic = false } = {}) {
  // The mic permission prompt comes first, before any credits are spent on a worker session.
  const mic = noMic ? null : await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  try {
    // A booked session has its own computer and is already paid for.
    const booking = new URLSearchParams(globalThis.location?.search).get("booking");
    const res = await fetch(booking ? `/api/bookings/${encodeURIComponent(booking)}/voice` : "/api/voice-token", { method: "POST" });
    const token = await res.json();
    if (!res.ok) throw new Error(token.error || "AI voice is not available.");
    const ws = new WebSocket(token.url);
    ws.binaryType = "arraybuffer";
    await new Promise((ok, fail) => {
      ws.onopen = ok;
      ws.onerror = () => fail(new Error("The AI voice is not available right now. Try again in a moment."));
      setTimeout(() => fail(new Error("The AI voice is taking too long. Try again in a moment.")), 6000);
    });
    let typing = false, stopped = false, line = Promise.resolve();
    const put = (chunk) => ws.readyState === 1 && ws.send(chunk);
    const capture = mic ? startMicCapture(audio, mic, (chunk) => { if (!typing) put(chunk); }, token.chunkMs) : { inRate: 16000, stop() {} };
    // Typed words go through the same converter, in place of the microphone and at talking speed.
    const say = (samples, rate) => (line = line.then(async () => {
      const pcm = downsampler(rate)(samples), all = new Int16Array(pcm.length + 12000); // quiet at the end pushes the last word out
      all.set(pcm);
      typing = true;
      for (let i = 0; i < all.length && !stopped; i += 4096) {
        put(all.slice(i, i + 4096).buffer);
        await new Promise((done) => setTimeout(done, 256));
      }
      typing = false;
    }));
    ws.send(JSON.stringify({ token: token.token, sample, inRate: capture.inRate }));
    const player = startPcmPlayer(audio, destGate, token.sampleRate || 22050);
    ws.onmessage = (e) => player.push(e.data);
    ws.onclose = () => { if (!stopped) warnMuted("The AI voice stopped."); };
    return {
      say,
      stop: () => { stopped = true; ws.close(); capture.stop(); player.stop(); mic?.getTracks().forEach((t) => t.stop()); },
    };
  } catch (err) {
    mic?.getTracks().forEach((t) => t.stop());
    throw err;
  }
}

// Shown wherever the person is on the page (see public/voice.js).
const warnMuted = (why) => document.dispatchEvent(new CustomEvent("ai-voice-failed", { detail: `${why} Your microphone is MUTED and your real voice is not being sent.` }));

// Your microphone, delayed — or, if you recorded one and turned it on, your voice spoken in your
// own AI clone instead (see public/voice.js for the "Voice" tab that records the sample and the
// toggle). Silence if neither works, so the other side still gets a sound track.
export async function voice(input) {
  const audio = new AudioContext();
  const out = audio.createMediaStreamDestination();
  const silence = audio.createConstantSource();
  silence.offset.value = 0;
  silence.connect(out);
  silence.start();
  const gate = audio.createGain();
  const setGate = () => (gate.gain.value = globalThis.liveMuted ? 0 : 1);
  setGate();
  document.addEventListener("live-mute", setGate);
  gate.connect(out);

  let mic, delay, ai;
  // Typing only: no microphone is opened, and what is typed is spoken into the stream or call.
  const typedOnly = globalThis.liveTypingOnly === true;
  const clone = globalThis.liveVoiceClone;
  // With AI voice switched on, the plain microphone is never a fallback.
  if (clone?.enabled?.()) {
    try {
      if (!clone.sample?.()) throw new Error("No voice sample is recorded.");
      ai = await startAiVoice(audio, gate, clone.sample(), { noMic: typedOnly });
    } catch (err) {
      warnMuted(err.message);
    }
  } else if (!typedOnly) {
    try {
      mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      delay = audio.createDelay(5);
      delay.delayTime.value = seconds(input);
      audio.createMediaStreamSource(mic).connect(delay).connect(gate);
    } catch {}
  }
  // Switching AI voice on during a session cuts the plain microphone at once.
  const cutPlain = () => {
    if (!mic) return;
    mic.getTracks().forEach((t) => t.stop());
    delay?.disconnect();
    mic = undefined;
    warnMuted("AI voice starts with your next session, so stop and start again.");
  };
  document.addEventListener("ai-voice-on", cutPlain);
  // Sound from a shared screen or video goes out undelayed and unconverted, because its picture is not delayed either.
  let extra;
  const share = () => {
    extra?.disconnect();
    extra = undefined;
    const stream = globalThis.liveShareSound?.();
    if (!stream) return;
    const connect = () => {
      if (!extra && stream.getAudioTracks().length) (extra = audio.createMediaStreamSource(stream)).connect(out);
    };
    stream.addEventListener?.("addtrack", () => { if (globalThis.liveShareSound?.() === stream) connect(); }, { once: true });
    connect();
  };
  // A typed message that has been turned into speech, for this stream or call.
  const say = (samples, rate) => {
    if (ai) return ai.say(samples, rate);
    const buffer = audio.createBuffer(1, samples.length, rate);
    buffer.getChannelData(0).set(samples);
    const node = audio.createBufferSource();
    node.buffer = buffer;
    node.connect(gate);
    node.start();
  };
  (globalThis.liveSpeakers ??= new Set()).add(say);
  document.addEventListener("live-share", share);
  document.addEventListener("live-mute", share); // scene changes arrive with this event
  share();
  await audio.resume();
  return {
    track: out.stream.getAudioTracks()[0],
    silent: !mic && !ai && !typedOnly, // typed speech is the sound, so a call must not fall back to a real microphone
    update: () => { if (delay) delay.delayTime.value = seconds(input); },
    stop: () => {
      document.removeEventListener("live-share", share);
      document.removeEventListener("live-mute", share);
      document.removeEventListener("live-mute", setGate);
      document.removeEventListener("ai-voice-on", cutPlain);
      globalThis.liveSpeakers.delete(say);
      mic?.getTracks().forEach((t) => t.stop());
      ai?.stop();
      audio.close();
    },
  };
}
