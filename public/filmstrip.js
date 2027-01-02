// Pictures of the video's frames, listed under it. Tap one to edit that frame.
(() => {
  const video = document.getElementById("video"), box = document.getElementById("filmstrip");
  const [seconds, frames] = box.querySelectorAll(".strip"), label = box.querySelector("p");
  const FPS = 30; // the same step the ◀ Frame and Frame ▶ buttons use
  let loaded = "", reader, queue = Promise.resolve(), version = 0, chosen = -1;

  const once = (el, name) => new Promise((done, fail) => {
    el.addEventListener(name, done, { once: true });
    el.addEventListener("error", fail, { once: true });
  });
  // A second, hidden player takes the pictures, so the one on screen does not jump about.
  async function picture(time) {
    if (Math.abs(reader.currentTime - time) > 0.001) { const found = once(reader, "seeked"); reader.currentTime = time; await found; }
    const c = document.createElement("canvas");
    c.height = 72;
    c.width = Math.max(1, Math.round((72 * reader.videoWidth) / reader.videoHeight));
    c.getContext("2d").drawImage(reader, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.7);
  }
  function fill(strip, times, name, open, stale) {
    const buttons = times.map((time) => {
      const button = document.createElement("button");
      Object.assign(button, { type: "button", onclick: () => { video.pause(); video.currentTime = time; open?.(time); } });
      button.dataset.time = time;
      button.append(document.createElement("img"), name(time));
      return button;
    });
    strip.replaceChildren(...buttons);
    // One picture at a time; work for an earlier video or second is dropped.
    queue = queue.then(async () => {
      for (const button of buttons) {
        if (stale()) return;
        const img = button.firstChild;
        img.src = await picture(Number(button.dataset.time));
        img.alt = `Frame at ${button.lastChild.textContent}`;
      }
    }).catch(() => {});
  }
  function everyFrame(second) {
    if (second === chosen) return;
    chosen = second;
    const mine = version, times = [];
    for (let i = 0; i < FPS; i++) { const t = second + (i + 0.5) / FPS; if (t < video.duration) times.push(t); }
    label.textContent = `Every frame from ${second} s to ${second + 1} s`;
    fill(frames, times, (t) => `${t.toFixed(2)} s`, null, () => mine !== version || second !== chosen);
  }
  function mark() {
    for (const strip of [seconds, frames]) for (const button of strip.children) {
      const gap = video.currentTime - Number(button.dataset.time);
      const here = strip === frames ? Math.abs(gap) < 0.5 / FPS : Math.floor(video.currentTime) === Math.floor(Number(button.dataset.time));
      button.setAttribute("aria-current", String(here));
    }
  }
  async function build() {
    if (!video.src || video.src === loaded || !Number.isFinite(video.duration)) return;
    loaded = video.src;
    const mine = ++version;
    chosen = -1;
    seconds.replaceChildren();
    frames.replaceChildren();
    const next = Object.assign(document.createElement("video"), { muted: true, preload: "auto", src: loaded });
    await once(next, "loadeddata");
    // Some recordings do not know their length until the end has been read.
    if (next.duration === Infinity) { const known = once(next, "seeked"); next.currentTime = 1e9; await known; }
    if (mine !== version) return;
    reader = next;
    const times = Array.from({ length: Math.min(Math.ceil(video.duration), 61) }, (_, s) => s + 0.5 / FPS).filter((t) => t < video.duration);
    fill(seconds, times, (t) => `${Math.floor(t)} s`, (t) => everyFrame(Math.floor(t)), () => mine !== version);
    everyFrame(0);
    mark();
  }
  for (const name of ["loadeddata", "durationchange"]) video.addEventListener(name, () => build().catch(() => (label.textContent = "Could not make frame pictures for this video.")));
  for (const name of ["seeked", "timeupdate"]) video.addEventListener(name, mark);
})();
