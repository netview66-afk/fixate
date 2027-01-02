// Right-click menu and keyboard shortcuts for the selected layer. They press the editor's own buttons, so undo and locks behave the same.
(() => {
  const $ = (id) => document.getElementById(id), stage = $("stage");
  const full = () => !document.body.classList.contains("cleanMode");
  const press = (id) => { const b = $(id); if (b && !b.disabled && layers.selectedLayer()) b.click(); };
  // [words, shortcut, what it does]. The words can depend on the layer, and an entry that does not apply is left out.
  const picked = () => layers.timeline.layers().find((l) => l.id === layers.timeline.selected());
  const ACTIONS = [
    // With several selected, only the actions that make sense for all of them.
    ...[["Duplicate", "duplicate"], ["Show or hide", "hide"], ["Lock or unlock", "lock"], ["Delete", "delete"]]
      .map(([words, action]) => [() => `${words} ${layerGroup.size()} layers`, "", () => layerGroup.together(action), () => true, "group"]),
    ["Clear selection", "", () => layerGroup.clear(), () => true, "group"],
    ["Select several", "", () => layerGroup.start(), () => layerGroup.size() < 2 && !$("timeline").hidden && !matchMedia("(pointer: fine)").matches],
    ["Rename", "F2", () => renameLayer(picked().id), () => !$("timeline").hidden && !picked().locked],
    ["Split at playhead", "", () => press("split"), () => isVideo() && !picked().locked],
    ["Duplicate", "Ctrl+D", () => press("dup")],
    ["Bring forward", "]", () => press("front")],
    ["Send backward", "[", () => press("back")],
    ["Flip", "F", () => press("flipLayer"), () => !picked().audio],
    [() => (picked().visible ? "Hide" : "Show"), "", () => { const l = picked(); l.visible = !l.visible; layers.timeline.commit(); }],
    [() => (picked().locked ? "Unlock" : "Lock"), "L", () => press("lockLayer")],
    ["Delete", "Del", () => press("del"), () => !picked().locked],
  ];

  const menu = document.createElement("div");
  menu.className = "layerMenu";
  menu.setAttribute("role", "menu");
  menu.hidden = true;
  document.body.append(menu);

  function open(x, y) {
    if (!layers.selectedLayer() || !picked()) return;
    menu.replaceChildren(...ACTIONS.filter((a) => (a[4] === "group") === layerGroup.size() > 1 && (!a[3] || a[3]())).map(([words, key, act]) => {
      const b = document.createElement("button"), hint = document.createElement("kbd");
      b.type = "button";
      b.setAttribute("role", "menuitem");
      hint.textContent = matchMedia("(pointer: fine)").matches ? key : "";
      b.append(typeof words === "function" ? words() : words, hint);
      b.onclick = () => { menu.hidden = true; act(); };
      return b;
    }));
    menu.hidden = false;
    menu.style.left = `${Math.max(8, Math.min(x, innerWidth - menu.offsetWidth - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(y, innerHeight - menu.offsetHeight - 8))}px`;
    menu.firstChild.focus();
  }

  stage.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    stage.onpointerup?.(e); // the menu swallows the release, so end any drag now
    open(e.clientX, e.clientY);
  });

  // The timeline rows open the same menu: by right-click, the menu key, or a long press on a touch screen.
  const rows = $("rows");
  function openRow(target, x, y) {
    const line = target.closest(".line[data-id]");
    const layer = line && layers.timeline.layers().find((l) => String(l.id) === line.dataset.id);
    if (!layer) return false;
    line.querySelector(".track")?.onpointerup?.(); // end a drag the press may have started
    layers.timeline.select(layer.id);
    open(x, y);
    return true;
  }
  rows.addEventListener("contextmenu", (e) => {
    if (e.target.closest("input")) return;
    const box = e.target.getBoundingClientRect();
    if (openRow(e.target, e.clientX || box.left, e.clientY || box.bottom)) e.preventDefault();
  });
  let press_;
  const drop = () => clearTimeout(press_?.timer);
  addEventListener("pointerdown", () => (globalThis.longPressed = false), true);
  rows.addEventListener("pointerdown", (e) => {
    drop();
    if (e.pointerType !== "touch" || e.target.closest("input, .layerIcon")) return;
    const { target, clientX: x, clientY: y } = e;
    press_ = { x, y, timer: setTimeout(() => { globalThis.longPressed = true; openRow(target, x, y); }, 500) };
  }, true);
  addEventListener("pointermove", (e) => { if (press_ && Math.hypot(e.clientX - press_.x, e.clientY - press_.y) > 8) drop(); }, true);
  for (const type of ["pointerup", "pointercancel"]) addEventListener(type, drop, true);
  addEventListener("pointerdown", (e) => { if (!menu.contains(e.target)) menu.hidden = true; }, true);
  menu.addEventListener("keydown", (e) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key], items = [...menu.children];
    if (!step) return;
    e.preventDefault();
    items[(items.indexOf(document.activeElement) + step + items.length) % items.length].focus();
  });

  addEventListener("keydown", (e) => {
    if (e.key === "Escape") return void (menu.hidden = true);
    if (e.key === "F2" && full() && layers.selectedLayer() && !$("timeline").hidden) { e.preventDefault(); return renameLayer(picked().id); }
    if (!full() || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.("input, textarea, select, [contenteditable]")) return;
    const id = { "]": "front", "[": "back", f: "flipLayer", l: "lockLayer" }[e.key.toLowerCase()];
    if (id && layers.selectedLayer()) { e.preventDefault(); press(id); }
  });

  // Switching views must never leave the prompt box out of sight.
  new MutationObserver(() => requestAnimationFrame(() => $("ask")?.scrollIntoView({ block: "nearest" })))
    .observe(document.body, { attributeFilter: ["class"] });
})();
