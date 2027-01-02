// Pause, say what to change, and only that scene is edited. Uses the editor's own upload and request helpers.
(() => {
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const video = $("video"), ask = $("ask");
  let at = 0, cuts = [0, 0], made = null, madeFrom = null;
  const prompt = el("textarea", { rows: 3, maxLength: 300, placeholder: "For example: make the cup red" });
  const length = el("select", {}, ...[["scene", "Just this scene"], ["rest", "From here to the end"], ["all", "The whole clip"]].map(([value, textContent]) => el("option", { value, textContent })));
  const say = el("p", { className: "hint" }); say.setAttribute("role", "status");
  const before = el("canvas"), after = el("img", { alt: "Preview of the change", hidden: true }), result = el("video", { controls: true, hidden: true });
  const peek = el("button", { type: "button" }), apply = el("button", { type: "button", className: "primary" }), keep = el("button", { type: "button", className: "primary", textContent: "Keep it", hidden: true });
  const close = el("button", { type: "button", textContent: "Close" });
  const dialog = el("dialog", { className: "fixer" }, el("div", { className: "fixView sceneView" }, before, after, result),
    el("div", { className: "fixSide" }, el("h2", { textContent: "Change this scene" }), el("label", {}, "What should change?", prompt), el("label", {}, "For how long", length), say, el("div", { className: "row" }, peek, apply, keep, close)));
  dialog.setAttribute("aria-label", "Change this scene");
  document.body.append(dialog);

  const range = () => {
    const [a, b] = length.value === "scene" ? cuts : length.value === "rest" ? [at, video.duration] : [0, video.duration];
    return [Math.round(a * 100) / 100, Math.round(b * 100) / 100];
  };
  function describe() {
    const [a, b] = range(), long = b - a > 10;
    apply.disabled = long || !prompt.value.trim();
    peek.disabled = !prompt.value.trim();
    say.textContent = long ? `That is ${(b - a).toFixed(0)} seconds. AI can change up to 10 at a time, so choose a shorter part.` : `Changes ${a.toFixed(1)} s to ${b.toFixed(1)} s. The preview shows the idea; the video may come out differently.`;
  }
  prompt.oninput = length.onchange = describe;

  // A scene ends where the picture changes sharply. Looks up to 5 seconds each way.
  async function findScene() {
    const c = el("canvas", { width: 32, height: 18 }), g = c.getContext("2d", { willReadFrequently: true }), v = el("video", { src: video.src, muted: true, preload: "auto" });
    await new Promise((done) => (v.onloadeddata = done));
    const look = async (t) => { await new Promise((done) => { v.onseeked = done; v.currentTime = t; }); g.drawImage(v, 0, 0, 32, 18); return g.getImageData(0, 0, 32, 18).data; };
    const edge = async (dir) => {
      let last = await look(at), t = at;
      while (Math.abs(t - at) < 4.9) {
        const next = t + dir * 0.2;
        if (next < 0 || next > video.duration - 0.05) return dir < 0 ? 0 : video.duration;
        const now = await look(next);
        let diff = 0; for (let i = 0; i < now.length; i += 4) diff += Math.abs(now[i] - last[i]) + Math.abs(now[i + 1] - last[i + 1]) + Math.abs(now[i + 2] - last[i + 2]);
        if (diff / (32 * 18 * 3) > 38) return dir < 0 ? t : next;
        last = now; t = next;
      }
      return t;
    };
    return [await edge(-1), await edge(1)];
  }

  peek.onclick = async () => {
    peek.disabled = apply.disabled = true;
    say.textContent = "Making a preview of this frame…";
    try {
      const out = await api("/api/studio/edit", { kind: "photo", mime: "image/jpeg", data: before.toDataURL("image/jpeg", 0.9).split(",")[1], prompt: prompt.value.trim() });
      after.src = source(out); after.hidden = false;
      describe();
    } catch (e) { describe(); say.textContent = e.message; }
  };
  apply.onclick = async () => {
    const [start, end] = range();
    apply.disabled = peek.disabled = length.disabled = true;
    say.textContent = "Changing the scene. This can take a few minutes. Keep this page open.";
    try {
      madeFrom = file;
      const out = await api("/api/studio/scene", { video: await upload(file), start, end, prompt: prompt.value.trim() });
      made = await (await fetch(source(out))).blob();
      Object.assign(result, { src: URL.createObjectURL(made), hidden: false, currentTime: start });
      before.hidden = after.hidden = true; keep.hidden = false;
      say.textContent = "Play it and check. Keep it, or close to stay with your original.";
    } catch (e) { describe(); say.textContent = e.message; }
    length.disabled = false;
  };
  keep.onclick = async () => {
    if (file !== madeFrom) return (say.textContent = "The open file changed, so this result was not applied.");
    if (layers.timeline.layers().length && !(await askUser("Replace your layers?", { text: "Keeping this new scene removes your current layers.", ok: "Keep new scene" }))) return;
    if (file !== madeFrom) return (say.textContent = "The open file changed, so this result was not applied.");
    history.push(file);
    open(new File([made], "scene.mp4", { type: "video/mp4" }));
    dialog.close();
  };
  close.onclick = () => dialog.close();

  const button = el("button", { type: "button", className: "sceneButton", textContent: "Change this scene", hidden: true, onclick: async () => {
    video.pause();
    at = video.currentTime;
    Object.assign(before, { width: video.videoWidth, height: video.videoHeight, hidden: false });
    before.getContext("2d").drawImage(video, 0, 0);
    after.hidden = result.hidden = keep.hidden = true;
    prompt.value = ask.value.trim().slice(0, 300);
    peek.textContent = `Preview (${info?.photo ?? 15} credits)`;
    apply.textContent = `Change the video (${info?.video ?? 150} credits)`;
    dialog.showModal();
    apply.disabled = peek.disabled = true;
    say.textContent = "Finding where this scene starts and ends…";
    cuts = await findScene();
    describe();
  } });
  document.querySelector(".ask")?.after(button);
  const sync = () => (button.hidden = !$("file").files[0]?.type.startsWith("video/"));
  $("file").addEventListener("change", sync); sync();
})();
