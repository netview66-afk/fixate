// A 30-second clip of the live picture, with the product, price and order link drawn on it.
import { picture, voice } from "./output.js";

const $ = (id) => document.getElementById(id);
$("clip").onclick = async () => {
  const note = (t) => ($("clipNote").textContent = t);
  if (document.body.dataset.state !== "live") return note("Press Go live first.");
  const type = ["video/mp4", "video/webm;codecs=vp8,opus", "video/webm"].find((t) => window.MediaRecorder?.isTypeSupported(t));
  if (!type) return note("This browser cannot record.");
  $("clip").disabled = true;
  const box = $("ov_showItem"), shown = box.checked;
  let video, sound;
  try {
    if ($("ov_item").value && !shown) box.click();
    video = picture();
    sound = await voice($("castDelay"));
    const rec = new MediaRecorder(new MediaStream([video.track, sound.track]), { mimeType: type }), parts = [];
    rec.ondataavailable = (e) => parts.push(e.data);
    const done = new Promise((resolve) => (rec.onstop = resolve));
    rec.start(1000);
    for (let s = 30; s > 0 && document.body.dataset.state === "live"; s--) {
      note(`Recording clip: ${s} s left${sound.silent ? " (no microphone, so no sound)" : ""}`);
      await new Promise((r) => setTimeout(r, 1000));
    }
    rec.stop();
    await done;
    const url = URL.createObjectURL(new Blob(parts, { type }));
    Object.assign(document.createElement("a"), { href: url, download: `live-clip.${type.includes("mp4") ? "mp4" : "webm"}` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    note("Clip saved to your downloads.");
  } catch { note("The clip could not be recorded."); }
  video?.stop(); sound?.stop();
  if (box.checked !== shown) box.click();
  $("clip").disabled = false;
};
