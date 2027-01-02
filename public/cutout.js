// Replaces the background behind people in the open video. Free, and it stays on this device.
(() => {
  const note = (t) => ($("note").textContent = t);
  const BASE = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.1.1";
  const MODEL = "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite";
  // A player of its own, so recording never disturbs the editor's.
  const player = Object.assign(document.createElement("video"), { playsInline: true });
  const out = $("cutOut"), x = out.getContext("2d");
  const person = document.createElement("canvas"), px = person.getContext("2d");
  const mask = document.createElement("canvas"), mx = mask.getContext("2d");
  let segmenter, picture, audio, stamp = 0;

  async function setUp() {
    if (segmenter) return;
    const { FilesetResolver, ImageSegmenter } = await import(`${BASE}/vision_bundle.mjs`);
    segmenter = await ImageSegmenter.createFromOptions(await FilesetResolver.forVisionTasks(`${BASE}/wasm`),
      { baseOptions: { modelAssetPath: MODEL }, runningMode: "VIDEO", outputConfidenceMasks: true, outputCategoryMask: false });
  }
  function background() {
    const { width: W, height: H } = out, mode = $("cutMode").value;
    if (mode === "picture" && picture) { // fill the frame without stretching
      const k = Math.max(W / picture.width, H / picture.height);
      x.drawImage(picture, (W - picture.width * k) / 2, (H - picture.height * k) / 2, picture.width * k, picture.height * k);
    } else if (mode === "blur") { // shrinking and enlarging blurs in every browser
      const small = Object.assign(document.createElement("canvas"), { width: Math.ceil(W / 16), height: Math.ceil(H / 16) });
      small.getContext("2d").drawImage(player, 0, 0, small.width, small.height);
      x.drawImage(small, 0, 0, W, H);
    } else { x.fillStyle = $("cutColour").value; x.fillRect(0, 0, W, H); }
  }
  function frame() {
    stamp = Math.max(stamp + 1, performance.now()); // the model needs times that always increase
    segmenter.segmentForVideo(player, stamp, (result) => {
      const m = result.confidenceMasks.at(-1), values = m.getAsFloat32Array();
      if (mask.width !== m.width || mask.height !== m.height) Object.assign(mask, { width: m.width, height: m.height });
      const data = mx.createImageData(m.width, m.height);
      for (let i = 0; i < values.length; i++) data.data[i * 4 + 3] = Math.min(255, Math.max(0, (values[i] - 0.3) * 640));
      mx.putImageData(data, 0, 0);
    });
    px.globalCompositeOperation = "copy"; px.drawImage(mask, 0, 0, out.width, out.height);
    px.globalCompositeOperation = "source-in";
    const matte = $("cutMode").value === "matte";
    if (matte) { px.fillStyle = "#fff"; px.fillRect(0, 0, out.width, out.height); } else px.drawImage(player, 0, 0, out.width, out.height);
    if (matte) { x.fillStyle = "#000"; x.fillRect(0, 0, out.width, out.height); } else background();
    x.drawImage(person, 0, 0);
  }
  $("cutPicture").onchange = async () => {
    const f = $("cutPicture").files[0];
    picture = f && (await createImageBitmap(f).catch(() => (note("Could not open that picture."), undefined)));
    $("cutMode").value = "picture";
  };

  $("cutGo").onclick = async () => {
    if (busy) return;
    if (!file || !isVideo()) return note("Add a video first.");
    if (!window.MediaRecorder) return note("This browser cannot record video. Try Chrome.");
    const from = file, matte = $("cutMode").value === "matte";
    busy = true;
    update();
    $("cutGo").disabled = true;
    video.pause();
    try {
      // Sound is routed into the recording; this must be set up while the click is still fresh.
      if (!audio) {
        const c = new AudioContext(), to = c.createMediaStreamDestination();
        c.createMediaElementSource(player).connect(to);
        audio = { c, to };
      }
      await audio.c.resume();
      note("Loading the cut-out tool…");
      await setUp();
      await new Promise((done, fail) => {
        player.onloadeddata = done;
        player.onerror = () => fail(new Error("the video would not play"));
        player.src = URL.createObjectURL(from);
      });
      const k = Math.min(1, 1280 / Math.max(player.videoWidth, player.videoHeight));
      for (const c of [out, person]) Object.assign(c, { width: (player.videoWidth * k) & ~1, height: (player.videoHeight * k) & ~1 });
      out.hidden = false;
      const stream = out.captureStream(30);
      for (const t of matte ? [] : audio.to.stream.getAudioTracks()) stream.addTrack(t);
      const type = ["video/mp4", "video/webm"].find((t) => MediaRecorder.isTypeSupported(t));
      const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 4e6 }), chunks = [];
      rec.ondataavailable = (e) => chunks.push(e.data);
      const stopped = new Promise((done) => (rec.onstop = done));
      await player.play();
      frame();
      rec.start();
      note("Recording. Keep this tab open.");
      await new Promise((done, fail) => (function tick() {
        try { frame(); } catch (e) { return fail(e); }
        player.ended ? done() : requestAnimationFrame(tick);
      })());
      rec.stop();
      await stopped;
      if (file !== from) throw new Error("the video was changed while recording");
      const url = URL.createObjectURL(new Blob(chunks, { type }));
      if (matte) { // a helper file for pipeline.js, so it is saved rather than opened
        Object.assign(document.createElement("a"), { href: url, download: `matte.${type.includes("mp4") ? "mp4" : "webm"}` }).click();
        note("Matte saved. Use its file name as the mask in your recipe.");
      } else {
        show({ mime: type, url }, "video");
        note("Done. Play it, then keep it to carry on editing.");
      }
    } catch (e) { player.pause(); note(`Could not remove the background: ${e.message}`); }
    busy = false;
    $("cutGo").disabled = false;
    update();
  };
  if (location.hash === "#cutout") $("cutBox").open = true;
})();
