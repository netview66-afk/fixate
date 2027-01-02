// Join clips and music into one video, then open it in the editor.
(() => {
  const note = (t) => ($("joinNote").textContent = t);
  let clips = [], audio, working = false;

  // Browser-recorded files often do not say how long they are until you seek past the end.
  const measure = (file) => new Promise((done, fail) => {
    const v = document.createElement("video");
    const finish = () => { if (Number.isFinite(v.duration)) { URL.revokeObjectURL(v.src); done(v.duration); } };
    v.onloadedmetadata = () => { if (v.duration === Infinity) v.currentTime = 1e9; else finish(); };
    v.ondurationchange = finish;
    v.onerror = () => fail(new Error(`Could not read ${file.name}.`));
    v.src = URL.createObjectURL(file);
  });

  function list() {
    $("clipList").replaceChildren(...clips.map((c, i) => {
      const li = Object.assign(document.createElement("li"), { textContent: `${c.file.name} (${c.seconds.toFixed(1)} s) ` });
      if (i) li.append(Object.assign(document.createElement("button"), { type: "button", textContent: "Move up",
        onclick: () => { [clips[i - 1], clips[i]] = [clips[i], clips[i - 1]]; list(); } }));
      return li;
    }));
  }
  $("clips").onchange = async () => {
    try {
      clips = [];
      for (const file of [...$("clips").files].slice(0, 10)) clips.push({ file, seconds: await measure(file) });
      note(`${clips.reduce((n, c) => n + c.seconds, 0).toFixed(1)} seconds in total.`);
    } catch (e) { clips = []; note(e.message); }
    list();
  };

  const ready = (el, file) => new Promise((done, fail) => {
    el.onloadeddata = done;
    el.onerror = () => fail(new Error(`Could not play ${file.name}.`));
    el.src = URL.createObjectURL(file);
  });

  $("join").onclick = async () => {
    if (working) return;
    if (!clips.length) return note("Choose your clips first.");
    if (clips.reduce((n, c) => n + c.seconds, 0) > 14400) return note("Keep the clips to 4 hours in total.");
    if (!window.MediaRecorder) return note("This browser cannot record video. Try Chrome.");
    working = true;
    $("join").disabled = true;
    let music;
    try {
      // Set up sound while the click is still fresh. One player is reused for every clip.
      if (!audio) {
        const c = new AudioContext(), to = c.createMediaStreamDestination();
        const player = Object.assign(document.createElement("video"), { playsInline: true });
        c.createMediaElementSource(player).connect(to);
        audio = { c, to, player };
      }
      await audio.c.resume();
      const { player, to } = audio, song = $("music").files[0];
      if (song) {
        music = new Audio();
        const level = audio.c.createGain();
        level.gain.value = 0.35; // quiet enough to hear speech over it
        audio.c.createMediaElementSource(music).connect(level).connect(to);
        await ready(music, song);
        music.loop = true;
      }
      await ready(player, clips[0].file);
      const k = Math.min(1, 1280 / Math.max(player.videoWidth, player.videoHeight));
      const c = Object.assign(document.createElement("canvas"), { width: (player.videoWidth * k) & ~1, height: (player.videoHeight * k) & ~1 });
      const x = c.getContext("2d"), stream = c.captureStream(30);
      for (const t of to.stream.getAudioTracks()) stream.addTrack(t);
      const type = ["video/mp4", "video/webm"].find((t) => MediaRecorder.isTypeSupported(t));
      const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 4e6 }), chunks = [];
      rec.ondataavailable = (e) => chunks.push(e.data);
      const stopped = new Promise((done) => (rec.onstop = done));
      // The previous clip's last picture is kept, to blend or slide into the next one.
      const last = Object.assign(document.createElement("canvas"), { width: c.width, height: c.height });
      const style = $("transition").value, BLEND = 0.5;
      let index = 0;
      const frame = () => { // fill the picture without stretching; other shapes are trimmed at the edges
        const s = Math.max(c.width / player.videoWidth, c.height / player.videoHeight);
        const w = player.videoWidth * s, h = player.videoHeight * s;
        const t = player.currentTime, k = Math.min(1, t / BLEND);
        const changing = index > 0 && k < 1;
        x.globalAlpha = 1;
        x.fillStyle = "#000";
        x.fillRect(0, 0, c.width, c.height);
        if (changing && style !== "black") x.drawImage(last, style === "slide" ? -c.width * k : 0, 0);
        if (style === "fade") x.globalAlpha = index ? k : 1;
        if (style === "black") x.globalAlpha = Math.max(0, Math.min(1, index ? t / BLEND : 1,
          index < clips.length - 1 ? (clips[index].seconds - t) / BLEND : 1));
        const slide = changing && style === "slide" ? c.width * (1 - k) : 0;
        x.drawImage(player, (c.width - w) / 2 + slide, (c.height - h) / 2, w, h);
        x.globalAlpha = 1;
      };
      rec.start();
      rec.pause();
      for (const [i, clip] of clips.entries()) {
        if (i) {
          last.getContext("2d").drawImage(c, 0, 0);
          await ready(player, clip.file);
        }
        index = i;
        note(`Joining clip ${i + 1} of ${clips.length}. Keep this tab open.`);
        await player.play();
        frame();
        rec.resume();
        await music?.play();
        await new Promise((done) => (function tick() { frame(); player.ended ? done() : requestAnimationFrame(tick); })());
        rec.pause(); // loading the next clip is left out of the recording
        music?.pause();
      }
      rec.stop();
      await stopped;
      const made = new File(chunks, `joined.${type.split("/")[1]}`, { type });
      const box = new DataTransfer();
      box.items.add(made);
      $("file").files = box.files;
      $("file").dispatchEvent(new Event("change"));
      note("Joined and opened below. Add your text and logo.");
    } catch (e) { note(e.message); }
    audio?.player.pause();
    music?.pause();
    working = false;
    $("join").disabled = false;
  };
})();
