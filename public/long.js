const $ = (id) => document.getElementById(id);
const player = $("player"), note = (t) => ($("note").textContent = t);
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
let parts = [], open = null, project, version = 0;

function list() {
  $("parts").replaceChildren(...parts.map(([a, b], i) => {
    const li = document.createElement("li");
    li.append(`${clock(a)} to ${clock(b)} `, Object.assign(document.createElement("button"), { type: "button", textContent: "Remove", onclick: () => { parts.splice(i, 1); list(); } }));
    return li;
  }));
}
$("start").onclick = () => { open = player.currentTime; note(`Part starts at ${clock(open)}.`); };
$("end").onclick = () => {
  if (open === null || player.currentTime - open < 0.1) return note("Start a part first, then play past it.");
  parts.push([open, player.currentTime]);
  open = null;
  note("");
  list();
};

// Up to 40 pictures spread across the video. Tap one to jump there, then play or mark.
$("file").onchange = async () => {
  const file = $("file").files[0];
  if (!file) return;
  const mine = ++version, url = URL.createObjectURL(file);
  parts = []; open = project = null; list(); $("strip").replaceChildren(); $("save").hidden = true;
  player.src = url;
  const reader = Object.assign(document.createElement("video"), { muted: true, preload: "auto", src: url });
  const once = (name) => new Promise((done, fail) => { reader.addEventListener(name, done, { once: true }); reader.addEventListener("error", fail, { once: true }); });
  try {
    await once("loadeddata");
    if (!Number.isFinite(reader.duration)) return;
    const count = Math.min(40, Math.ceil(reader.duration));
    for (let i = 0; i < count && mine === version; i++) {
      const time = (reader.duration * (i + 0.5)) / count, found = once("seeked");
      reader.currentTime = time;
      await found;
      const c = Object.assign(document.createElement("canvas"), { height: 60, width: Math.round((60 * reader.videoWidth) / reader.videoHeight) });
      c.getContext("2d").drawImage(reader, 0, 0, c.width, c.height);
      const button = Object.assign(document.createElement("button"), { type: "button", onclick: () => { player.pause(); player.currentTime = time; } });
      button.append(Object.assign(new Image(), { src: c.toDataURL("image/jpeg", 0.7), alt: "" }), clock(time));
      $("strip").append(button);
    }
  } catch { note("This browser cannot preview that file. You can still export it."); }
};

async function api(path, options) {
  const r = await fetch(path, options);
  const data = await r.json().catch(() => ({}));
  if (!r.ok && r.status !== 409) throw new Error(r.status === 401 ? "Sign in on Live studio first." : data.error ?? "The server did not answer.");
  return data;
}
async function upload(id, part, file) {
  let at = 0, failures = 0;
  while (at < file.size) {
    note(`Uploading ${part}: ${Math.round((at / file.size) * 100)}%. Keep this page open.`);
    try {
      at = (await api(`/api/long/${id}/${part}?offset=${at}`, { method: "PUT", headers: { "Content-Type": "application/octet-stream" }, body: file.slice(at, at + 8e6) })).size;
      failures = 0;
    } catch (e) {
      if (++failures > 4) throw e;
      await new Promise((r) => setTimeout(r, failures * 2000));
    }
  }
}
// Text and logo are drawn here as pictures, so any language and script works.
async function overlays() {
  const width = Math.min(1920, player.videoWidth || 1280), out = [], text = $("text").value.trim();
  await brandKit.ready;
  const kit = brandKit.load();
  if (text) {
    await brandKit.font(kit).catch(() => {});
    const size = Math.max(24, Math.round(width / 22)), c = document.createElement("canvas"), g = c.getContext("2d");
    const font = `bold ${size}px "${kit.font}", sans-serif`;
    g.font = font;
    c.width = Math.min(width, Math.ceil(g.measureText(text).width) + size);
    c.height = Math.ceil(size * 1.6);
    g.fillStyle = "rgba(0,0,0,.65)"; g.fillRect(0, 0, c.width, c.height);
    Object.assign(g, { font, fillStyle: "#fff", textAlign: "center", textBaseline: "middle" });
    g.fillText(text, c.width / 2, c.height / 2, c.width - size / 2);
    out.push({ png: c.toDataURL("image/png"), x: 0.5, y: 0.92, from: $("from").value, to: $("to").value });
  }
  if ($("logo").checked) {
    if (!kit.logo) throw new Error("No logo in your brand kit yet. Add one under Brand ads.");
    const img = new Image();
    img.src = kit.logo;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = Math.round(width * 0.18);
    c.height = Math.round((c.width * img.height) / img.width);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    out.push({ png: c.toDataURL("image/png"), x: 0.03, y: 0.03 });
  }
  return out;
}
$("go").onclick = async () => {
  const file = $("file").files[0], music = $("music").files[0];
  if (!file) return note("Choose a video first.");
  $("go").disabled = true; $("file").disabled = true; $("save").hidden = true;
  try {
    const edit = { keep: parts, overlays: await overlays() };
    // Uploaded once: changing the edit and exporting again does not send the video again.
    const key = `${version}:${music?.name}:${music?.size}`;
    if (project?.key !== key) {
      const { id } = await api("/api/long", { method: "POST" });
      await upload(id, "video", file);
      if (music) await upload(id, "music", music);
      project = { id, key };
    }
    let job = await api(`/api/long/${project.id}/export`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(edit) });
    while (job.status === "working") {
      note(`Exporting: ${job.progress}%`);
      await new Promise((r) => setTimeout(r, 3000));
      job = await api(`/api/long/${project.id}`);
    }
    if (job.status !== "done") { project = null; throw new Error("The export failed. Check the video file and try again."); }
    Object.assign($("save"), { href: `/api/long/${project.id}/file`, hidden: false });
    note("Your video is ready.");
  } catch (e) { note(e.message); }
  $("go").disabled = false; $("file").disabled = false;
};
