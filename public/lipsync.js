// Finds how far the edited video runs behind the camera, by matching movement in the two pictures,
// and sets the voice delay to the same figure. It keeps checking while you are live.
const STEP = 33, MAX_LAG = 3000, WINDOW = 300; // about ten seconds of samples

// Returns the delay in ms, or null when there is too little movement to be sure.
export function estimate(camera, edited, step = STEP, maxLag = MAX_LAG) {
  const smooth = (a) => a.map((_, i) => { const s = a.slice(Math.max(0, i - 2), i + 3); return s.reduce((n, v) => n + v, 0) / s.length; });
  const x = smooth(camera), y = smooth(edited), lags = Math.round(maxLag / step);
  if (x.length < lags + 60) return null;
  const scores = [];
  for (let lag = 0; lag <= lags; lag++) {
    const a = x.slice(0, x.length - lag), b = y.slice(lag);
    const ma = a.reduce((n, v) => n + v, 0) / a.length, mb = b.reduce((n, v) => n + v, 0) / b.length;
    let top = 0, sa = 0, sb = 0;
    for (let i = 0; i < a.length; i++) { top += (a[i] - ma) * (b[i] - mb); sa += (a[i] - ma) ** 2; sb += (b[i] - mb) ** 2; }
    if (Math.sqrt(sa / a.length) < 0.6) return null; // sitting still
    scores.push(sb ? top / Math.sqrt(sa * sb) : 0);
  }
  const best = scores.indexOf(Math.max(...scores));
  // A second peak nearly as good means repeated movement, which could match the wrong one.
  const rival = Math.max(-1, ...scores.filter((_, i) => Math.abs(i - best) * step > 300));
  return scores[best] >= 0.5 && scores[best] - rival >= 0.08 ? Math.round(best * step) : null;
}

// `every` and `cancel` come from ticker.js, which keeps running in a background tab.
// Moves towards the target in small steps, so the voice never clicks or audibly changes pitch.
export const glide = (now, target, most = 8) => now + Math.max(-most, Math.min(most, target - now));

// Fixed delay: which waiting frame belongs on screen now. Frames that are not due stay in the queue.
export function due(queue, now, delay) {
  let frame = null;
  while (queue.length && now - queue[0].at >= delay) frame = queue.shift(); // older ones are skipped
  return frame && { ...frame, late: now - frame.at - delay > 150 };
}

// Picks the fixed delay from how old frames are when they arrive: long enough for nearly all of
// them, raised at once when needed, and lowered only after half a minute of clearly better timing.
export function tuner(start = 1500) {
  const ages = [];
  let delay = start, lowSince = null;
  return (age, now) => {
    ages.push([now, age]);
    while (now - ages[0][0] > 15000) ages.shift();
    if (ages.length < 30) return delay;
    const sorted = ages.map((a) => a[1]).sort((a, b) => a - b);
    const want = Math.max(500, Math.min(4000, Math.ceil((sorted[Math.floor(sorted.length * 0.98)] + 150) / 50) * 50));
    if (want > delay) { delay = want; lowSince = null; }
    else if (delay - want < 300) lowSince = null;
    else if ((lowSince ??= now) <= now - 30000) { delay = want; lowSince = null; }
    return delay;
  };
}

export function watchSync(cameraStream, editedVideo, { every, cancel }) {
  const $ = (id) => document.getElementById(id);
  const camera = Object.assign(document.createElement("video"), { muted: true, playsInline: true, srcObject: cameraStream });
  camera.play().catch(() => {});
  const tracker = (video) => {
    const c = Object.assign(document.createElement("canvas"), { width: 48, height: 27 }).getContext("2d", { willReadFrequently: true });
    let before;
    return () => {
      if (!video.videoWidth) return 0;
      c.drawImage(video, 0, 0, 48, 27);
      const now = c.getImageData(0, 0, 48, 27).data;
      let sum = 0;
      if (before) for (let i = 1; i < now.length; i += 4) sum += Math.abs(now[i] - before[i]); // green is close to brightness
      before = now;
      return sum / (48 * 27);
    };
  };
  const a = tracker(camera), b = tracker(editedVideo), x = [], y = [], found = [];
  let ticks = 0, timed = null, timedAt = -Infinity, moved = null, held = false;
  const apply = (wanted, threshold) => {
    for (const id of ["callDelay", "castDelay"]) {
      if (Math.abs(Number($(id).value) - wanted) < threshold) continue;
      $(id).value = Math.round(wanted);
      $(id).dispatchEvent(new Event("change"));
    }
  };
  const trimmed = (ms) => Math.max(0, Math.min(5000, ms + (Number($("syncTrim").value) || 0)));
  // Stamps are believed only while they agree with what the movement shows.
  const useStamps = () => timed !== null && performance.now() - timedAt < 2000 && (moved === null || Math.abs(timed - moved) < 400);
  const say = (text) => ($("syncNote").textContent = text);
  say("To match your voice, move your head or wave a few times.");
  const timer = every(() => {
    x.push(a());
    y.push(b());
    if (x.length > WINDOW) { x.shift(); y.shift(); }
    ticks++;
    if (held || !$("syncAuto").checked) return; // steady sync sets the delay itself
    if (ticks % 6 === 0 && useStamps()) { // about five times a second
      const current = Number($("callDelay").value) || 0, next = glide(current, trimmed(timed));
      apply(next, 1);
      say(`Frame timing: video is ${Math.round(timed)} ms behind. Voice delayed ${Math.round(next)} ms.`);
    }
    if (ticks % 60) return;
    const ms = estimate(x, y);
    if (ms === null) return;
    found.push(ms);
    if (found.length > 3) found.shift();
    if (found.length < 2) return;
    moved = [...found].sort((p, q) => p - q)[found.length >> 1];
    if (useStamps()) return;
    const wanted = trimmed(moved);
    say(`Video is about ${moved} ms behind. Voice delayed ${wanted} ms.`);
    apply(wanted, 60); // tiny changes would only make clicks
  }, STEP);
  const stopWatching = () => { cancel(timer); camera.srcObject = null; say(""); };
  stopWatching.frame = (ms) => { // how old the frame on screen is
    timed = timed === null || performance.now() - timedAt > 2000 ? ms : timed + (ms - timed) * 0.2;
    timedAt = performance.now();
  };
  // Steady sync: the voice stays at one figure. Pass null to hand control back.
  stopWatching.hold = (ms, note) => {
    held = ms !== null;
    if (!held) return;
    apply(trimmed(ms), 1);
    say(note);
  };
  return stopWatching;
}

// Picture quality for the frames sent to the server. Each frame is a JPEG, so on a slow upload (a phone, shared wifi)
// frames pile up in the browser and every one of them adds delay. When data is waiting, send smaller frames; when
// the line is clear again, go back up slowly. `waiting` is the socket's bufferedAmount in bytes.
export const QUALITY = { best: 0.7, worst: 0.4, step: 0.05, backlog: 40000 };
export function adaptQuality(quality, waiting, clearSince, now) {
  if (waiting > QUALITY.backlog) return { quality: Math.max(QUALITY.worst, +(quality - QUALITY.step).toFixed(2)), clearSince: null };
  if (waiting > 0) return { quality, clearSince: null };
  clearSince ??= now;
  if (now - clearSince >= 2000 && quality < QUALITY.best) return { quality: Math.min(QUALITY.best, +(quality + QUALITY.step).toFixed(2)), clearSince: now };
  return { quality, clearSince };
}
