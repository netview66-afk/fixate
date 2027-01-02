// Scenes and overlays, drawn onto the live picture so streams, calls and recordings all carry them.
(() => {
  const SCENES = { live: "Camera", product: "Product", share: "Screen or video", soon: "Starting soon", break: "Be right back" };
  const state = { scene: "live", name: "", title: "", item: "", price: "", link: "", showName: false, showItem: false, showLogo: false, logo: "", shareSmall: false };

  // "show the red bag for $25", "hide the product", "be right back", "back to camera"
  function parse(text) {
    const t = String(text).trim().replace(/[.!]+$/, ""), l = t.toLowerCase();
    let m;
    if (/^(be right back|brb|take a break)$/.test(l)) return { scene: "break" };
    if (/^(starting soon|show starting soon)$/.test(l)) return { scene: "soon" };
    if (/^(back to (the )?camera|show (the )?camera|i'?m back)$/.test(l)) return { scene: "live" };
    if (/^hide (the )?(product|price)$/.test(l)) return { showItem: false, scene: "live" };
    if (/^hide (my |the )?name$/.test(l)) return { showName: false };
    if (/^(show|hide) (my |the )?logo$/.test(l)) return { showLogo: l.startsWith("show") };
    if (/^show (my |the )?name$/.test(l)) return { showName: true };
    if ((m = t.match(/^show (?:the )?(?:price of )?(.+?) (?:for|at) (\S*\d\S*)$/i))) return { item: m[1], price: m[2], showItem: true };
    if (/^show (the )?(product|price)$/.test(l)) return { showItem: true };
    if ((m = l.match(/^show (the )?product (full|big)$/))) return { scene: "product" };
    if (/^(show|share) (my |the )?(screen|video|photo)$/.test(l)) return { scene: "share" };
    if ((m = l.match(/^(?:make )?(?:the )?(?:screen|video|photo) (small|big|full)$/))) return { scene: "share", shareSmall: m[1] === "small" };
    return null;
  }
  globalThis.liveScenes = { SCENES, state, parse };
  if (!globalThis.document) return;

  const $ = (id) => document.getElementById(id);
  const image = (src) => { const i = new Image(); i.src = src; return i; };
  let logo, product, shared, sound, muted = false; // shared: the screen, video or photo on show
  try { Object.assign(state, JSON.parse(localStorage.getItem("liveScenes")) ?? {}, { scene: "live", showName: false, showItem: false, showLogo: false }); } catch {}
  if (state.logo) logo = image(state.logo);
  const keep = () => { try { localStorage.setItem("liveScenes", JSON.stringify(state)); } catch {} };

  const fit = (c, img, x, y, w, h) => {
    const iw = img.videoWidth || img.width, ih = img.videoHeight || img.height;
    if (!iw || !ih) return;
    const k = Math.min(w / iw, h / ih);
    c.drawImage(img, x + (w - iw * k) / 2, y + (h - ih * k) / 2, iw * k, ih * k);
  };
  function card(c, x, y, lines, u, right) {
    c.font = `700 ${u * 1.5}px sans-serif`;
    let w = c.measureText(lines[0]).width;
    c.font = `600 ${u}px sans-serif`;
    w = Math.max(w, ...lines.slice(1).map((s) => c.measureText(s).width)) + u * 2;
    const h = u * (1.4 + lines.filter(Boolean).length * 1.5), left = right ? x - w : x;
    c.fillStyle = "rgba(10,12,22,.82)";
    c.fillRect(left, y - h, w, h);
    c.fillStyle = "#ffc233";
    c.fillRect(left, y - h, u * 0.3, h);
    lines.filter(Boolean).forEach((s, i) => {
      c.font = i ? `600 ${u}px sans-serif` : `700 ${u * 1.5}px sans-serif`;
      c.fillStyle = i ? "#ffc233" : "#fff";
      c.fillText(s, left + u, y - h + u * (1.7 + i * 1.5));
    });
  }

  globalThis.liveOverlay = (canvas, c, w, h) => {
    const u = h / 30;
    c.save();
    c.textAlign = "left";
    c.textBaseline = "alphabetic";
    if (state.scene === "soon" || state.scene === "break") {
      // Covers the whole picture, so the camera really is hidden.
      c.fillStyle = "#0b0d18";
      c.fillRect(0, 0, w, h);
      c.fillStyle = "#fff";
      c.textAlign = "center";
      c.font = `700 ${u * 2.4}px sans-serif`;
      c.fillText(SCENES[state.scene], w / 2, h * 0.58);
      if (logo?.width) fit(c, logo, w * 0.35, h * 0.16, w * 0.3, h * 0.28);
    } else {
      const big = state.scene === "product" ? product : state.scene === "share" && !state.shareSmall ? shared : null;
      if (big?.videoWidth || big?.width) {
        const small = Object.assign(document.createElement("canvas"), { width: w, height: h });
        small.getContext("2d").drawImage(canvas, 0, 0);
        c.fillStyle = "#0b0d18";
        c.fillRect(0, 0, w, h);
        fit(c, big, w * 0.01, h * 0.05, w * 0.71, h * 0.9);
        c.drawImage(small, w * 0.73, h * 0.05, w * 0.24, h * 0.24);
        // The small camera makes its label unreadable, so it is written again at full size.
        if ($("mode")?.value === "decart") {
          c.font = `600 ${u * 1.2}px sans-serif`;
          c.fillStyle = "#fff";
          c.fillText("AI-edited", u, h - u * 1.4);
        }
      }
      if (state.scene === "share" && state.shareSmall && shared) fit(c, shared, w * 0.62, h * 0.04, w * 0.36, h * 0.36);
      if (state.showLogo && logo?.width) fit(c, logo, u, u, u * 6, u * 4);
      // The bottom left corner below these cards is left for the AI-edited label.
      if (state.showName && (state.name || state.title)) card(c, u, h - u * 4, [state.name, state.title].filter(Boolean), u);
      if (state.showItem && state.item) {
        card(c, w - u, h - u * 1.5, [state.item, state.price, state.link], u, true);
        if (state.scene === "live" && product?.width) fit(c, product, w - u * 9, h - u * 16, u * 8, u * 8);
      }
    }
    c.restore();
  };

  function apply(change) {
    Object.assign(state, change);
    for (const k of ["name", "title", "item", "price", "link"]) $(`ov_${k}`).value = state[k];
    $("ov_showName").checked = state.showName;
    $("ov_showItem").checked = state.showItem;
    $("ov_showLogo").checked = state.showLogo;
    for (const b of document.querySelectorAll("[data-scene]")) b.setAttribute("aria-pressed", String(b.dataset.scene === state.scene));
    // A break or "starting soon" also silences the microphone on streams and calls.
    // A shared video plays, and is heard, only while its scene is on.
    if (shared?.src) state.scene === "share" ? shared.play().catch(() => {}) : shared.pause();
    $("ov_shareSmall").checked = state.shareSmall;
    mute(muted);
    keep();
  }
  function mute(on) {
    muted = on;
    globalThis.liveMuted = on || state.scene === "soon" || state.scene === "break";
    document.dispatchEvent(new Event("live-mute"));
    $("ov_mute").textContent = muted ? "Unmute microphone" : "Mute microphone";
    $("ov_sound").textContent = globalThis.liveMuted ? "Microphone muted on streams and calls." : "Microphone on.";
  }

  function unshare() {
    shared?.srcObject?.getTracks().forEach((t) => t.stop());
    if (shared?.src?.startsWith("blob:")) { shared.pause?.(); URL.revokeObjectURL(shared.src); }
    shared = sound = null;
    document.dispatchEvent(new Event("live-share"));
    $("ov_stopShare").disabled = true;
  }
  function show(media, stream) {
    shared = media;
    sound = stream;
    $("ov_stopShare").disabled = false;
    apply({ scene: "share" });
    document.dispatchEvent(new Event("live-share"));
  }
  // The sound that goes out with the shared screen or video, only while it is on show.
  globalThis.liveShareSound = () => (state.scene === "share" ? sound : null);
  const video = () => Object.assign(document.createElement("video"), { playsInline: true, loop: true });
  $("ov_screen").hidden = !navigator.mediaDevices?.getDisplayMedia; // phone browsers cannot share a screen
  $("ov_screen").onclick = async () => {
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      unshare();
      const v = Object.assign(video(), { muted: true, srcObject: stream });
      await v.play();
      stream.getVideoTracks()[0].onended = () => { if (shared === v) { unshare(); apply({ scene: "live" }); } };
      show(v, stream);
    } catch { $("ov_note").textContent = "Screen sharing did not start."; }
  };
  $("ov_media").onchange = async () => {
    const f = $("ov_media").files[0];
    if (!f) return;
    unshare();
    const src = URL.createObjectURL(f);
    if (!f.type.startsWith("video/")) return show(image(src), null);
    const v = Object.assign(video(), { src });
    try { await v.play(); show(v, (v.captureStream ?? v.mozCaptureStream)?.call(v) ?? null); }
    catch { $("ov_note").textContent = "This browser cannot play that video. Try an MP4."; }
    $("ov_media").value = "";
  };
  $("ov_stopShare").onclick = () => { unshare(); apply({ scene: "live" }); };
  $("ov_shareSmall").onchange = () => apply({ shareSmall: $("ov_shareSmall").checked });

  for (const k of ["name", "title", "item", "price", "link"]) $(`ov_${k}`).oninput = () => apply({ [k]: $(`ov_${k}`).value });
  for (const k of ["showName", "showItem", "showLogo"]) $(`ov_${k}`).onchange = () => apply({ [k]: $(`ov_${k}`).checked });
  for (const b of document.querySelectorAll("[data-scene]")) b.onclick = () => apply({ scene: b.dataset.scene });
  $("ov_mute").onclick = () => mute(!muted);
  const read = (input, done) => {
    const f = input.files[0];
    if (!f) return;
    if (f.size > 1e6) return ($("ov_note").textContent = "Use a picture under 1 MB.");
    const r = new FileReader();
    r.onload = () => done(r.result);
    r.readAsDataURL(f);
  };
  $("ov_logo").onchange = () => read($("ov_logo"), (src) => { logo = image(src); apply({ logo: src, showLogo: true }); });
  $("ov_product").onchange = () => read($("ov_product"), (src) => { product = image(src); });
  const run = () => {
    if (globalThis.livePin?.($("ov_say").value)) return;
    const change = parse($("ov_say").value);
    $("ov_note").textContent = change ? "Done." : "Try “show Red bag for $25”, “be right back” or “back to camera”.";
    if (change) { apply(change); $("ov_say").value = ""; }
  };
  $("ov_go").onclick = run;
  $("ov_say").onkeydown = (e) => { if (e.key === "Enter") run(); };
  apply({});
})();
