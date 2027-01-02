// Drag the bar above the layer tracks to make them taller or shorter. The height is remembered.
(() => {
  const studio = document.querySelector(".studio"), dock = document.querySelector(".dock");
  if (!dock) return;
  const bar = Object.assign(document.createElement("div"), { className: "grip", tabIndex: 0, title: "Drag to resize the layer tracks" });
  bar.setAttribute("role", "separator");
  bar.setAttribute("aria-orientation", "horizontal");
  bar.setAttribute("aria-label", "Resize the layer tracks");
  dock.prepend(bar);
  // Short screens start with lower tracks, leaving the room to the picture.
  let height = Math.max(96, Math.min(170, Math.round(innerHeight * 0.16)));
  const set = (value) => {
    height = Math.round(Math.min(Math.max(value, 70), Math.max(150, innerHeight - 420)));
    studio.style.setProperty("--dock", `${height}px`);
    bar.setAttribute("aria-valuenow", height);
  };
  try { set(Number(localStorage.getItem("dockHeight")) || height); } catch { set(height); }
  const save = () => { try { localStorage.setItem("dockHeight", height); } catch {} };
  bar.onpointerdown = (e) => {
    const from = e.clientY, start = dock.offsetHeight;
    bar.setPointerCapture(e.pointerId);
    bar.onpointermove = (m) => set(start + from - m.clientY);
    bar.onpointerup = bar.onpointercancel = () => { bar.onpointermove = null; save(); };
  };
  bar.onkeydown = (e) => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    set(height + (e.key === "ArrowUp" ? 20 : -20));
    save();
  };
})();
