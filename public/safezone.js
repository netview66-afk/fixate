// Shows where phone apps cover a tall ad, and names any layer sitting there.
// Margins are Meta's guidance for Reels ads: top 14%, bottom 35%, sides 6%. TikTok's vary by ad.
(() => {
  const $ = (id) => document.getElementById(id);
  const box = Object.assign(document.createElement("div"), { className: "safeBox", hidden: true });
  const label = document.createElement("span");
  box.append(label);
  document.body.append(box);
  let on = false;
  const button = Object.assign(document.createElement("button"), { type: "button", textContent: "Safe zones", className: "safeToggle", hidden: true });
  button.setAttribute("aria-pressed", "false");
  button.onclick = () => { on = !on; button.setAttribute("aria-pressed", on); draw(); };
  // On the preview, not the top bar, so the bar stays on one line. It appears for tall work only.
  document.querySelector(".view").append(button);

  function draw() {
    const media = [$("stage"), $("video"), $("pick")].find((m) => m.offsetHeight > 0);
    const r = media?.getBoundingClientRect();
    button.hidden = !r || r.height / r.width < 1.6;
    box.hidden = !on || button.hidden;
    if (box.hidden) return;
    Object.assign(box.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    const W = $("stage").width, H = $("stage").height, t = $("video").currentTime;
    const covered = $("stage").hidden ? [] : layers.timeline.layers().filter((l) => l.visible && !l.area && l.w < W * 0.98
      && ($("video").hidden && !$("video").src ? true : t >= l.start && t <= l.end)
      && (l.y < H * 0.14 || l.y > H * 0.65 || l.x - l.w / 2 < W * 0.05 || l.x + l.w / 2 > W * 0.95));
    label.textContent = covered.length ? `Move: ${covered.map((l) => l.name).join(", ")}` : "Keep words inside the dashed box";
  }
  setInterval(draw, 300);
  addEventListener("scroll", draw, true);
})();
