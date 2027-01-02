(() => {
  const el = (id) => document.getElementById(id);
  let lines = [], forFile;
  const note = (t) => (el("note").textContent = t);

  function draw() {
    el("capList").replaceChildren(...lines.map((line) => {
      const li = document.createElement("li"), input = document.createElement("input");
      input.value = line.text;
      input.maxLength = 90;
      input.setAttribute("aria-label", `Caption at ${line.start.toFixed(1)} seconds`);
      input.oninput = () => (line.text = input.value);
      input.onfocus = () => { video.currentTime = line.start + 0.05; };
      li.append(`${line.start.toFixed(1)}–${line.end.toFixed(1)}s `, input);
      return li;
    }));
    el("capBurnBox").hidden = !lines.length;
  }

  async function work(message, job) {
    if (busy) return;
    if (!file || !isVideo()) return note("Captions work on videos with speech.");
    busy = true;
    update();
    note(message);
    try { await job(file); } catch (e) { note(e.message); }
    busy = false;
    update();
  }

  el("capMake").onclick = () => work("Listening to your video…", async (from) => {
    const out = await api("/api/studio/captions", { data: await upload(from) });
    if (file !== from) return;
    lines = out.lines;
    forFile = from;
    draw();
    note("Read through the captions and fix any wrong words, then add them to the video.");
  });
  el("capBurn").onclick = () => work("Adding captions…", async (from) => {
    if (from !== forFile) throw new Error("This is a different video. Create captions for it first.");
    show(await api("/api/studio/burn", { data: await upload(from), lines, style: el("capStyle").value, position: el("capPos").value }), "video");
    note("Done. Play it to check, then keep it to carry on editing.");
  });
  el("file").addEventListener("change", () => { lines = []; draw(); });
})();
