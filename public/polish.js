// One Undo, simpler controls, and a last look before export.
(() => {
  const $ = (id) => document.getElementById(id);
  const studio = document.querySelector(".studio"), view = document.querySelector(".view");
  const make = (props) => Object.assign(document.createElement("button"), { type: "button", ...props });
  const state = () => JSON.stringify(layers.timeline.layers());

  // ---- one Undo: the last message, else a new version of the picture or video, else the last layer change ----
  let seen, kept = 0, inside = false, redoing = false;
  let done = [], undone = []; // new versions of the picture or video: what can be undone, and redone
  const top = (list) => list.at(-1);
  const fits = (mark) => Boolean(mark) && mark.on === file && mark.state === state();
  const canUndo = () => history.length > 0 && fits(top(done));
  const canRedo = () => fits(top(undone));
  function watch() {
    if (file !== seen) {
      if (history.length > kept) { done.push({ on: file, state: state() }); if (!redoing) undone = []; }
      else if (!history.length) done = undone = [];
      seen = file;
      kept = history.length;
      redoing = false;
    }
    if (canUndo()) $("undoLayer").disabled = false;
    if (canRedo()) $("redoLayer").disabled = false;
  }
  setInterval(watch, 150);
  function undoPicture() {
    const current = file;
    $("undo").click();
    done.pop();
    seen = file;
    kept = history.length;
    undone.push({ on: file, state: state(), next: current });
  }
  function redoPicture() {
    const { next } = undone.pop();
    redoing = true;
    history.push(file);
    open(next); // editor.js
  }
  document.addEventListener("click", (e) => {
    const undo = e.target === $("undoLayer"), redo = e.target === $("redoLayer");
    if ((!undo && !redo) || inside) return;
    watch();
    inside = true; // the undo below may press this button itself
    const handled = undo ? window.undoMessage?.() || (canUndo() && (undoPicture(), true)) : canRedo() && (redoPicture(), true);
    inside = false;
    if (handled) e.stopImmediatePropagation();
  }, true);
  // Ctrl+Z and Ctrl+Y reach picture changes too.
  addEventListener("keydown", (e) => {
    const key = e.key.toLowerCase();
    if (!(e.ctrlKey || e.metaKey) || e.target.closest?.("input, textarea, dialog")) return;
    const redo = key === "y" || (key === "z" && e.shiftKey);
    watch();
    if (redo ? !canRedo() : key !== "z" || !canUndo()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    $(redo ? "redoLayer" : "undoLayer").click();
  }, true);

  // ---- check before export ----
  const check = Object.assign(document.createElement("div"), { className: "exportCheck", hidden: true });
  check.setAttribute("role", "alertdialog");
  view.append(check);
  function problems() {
    const W = $("stage").width, H = $("stage").height, list = layers.timeline.layers().filter((l) => l.visible && !l.area);
    const words = list.filter((l) => l.words), out = [];
    if (H / W >= 1.6) {
      const covered = list.filter((l) => l.w < W * 0.98 && (l.y < H * 0.14 || l.y > H * 0.65 || l.x - l.w / 2 < W * 0.05 || l.x + l.w / 2 > W * 0.95));
      if (covered.length) out.push(`App buttons may cover: ${covered.map((l) => l.name).join(", ")}.`);
    }
    const small = words.filter((l) => l.w / W / l.words.length < 0.02);
    if (small.length) out.push(`May be too small to read on a phone: ${small.map((l) => l.name).join(", ")}.`);
    if (words.length && !words.some((l) => /\b(order|book|call|visit|shop|buy|whatsapp|message|dm|join|sign up|try|come|tap|click)\b|\d[\d ]{6,}/i.test(l.words)))
      out.push("Nothing tells people what to do next, such as “Order today”.");
    return out;
  }
  let allowed = false;
  document.addEventListener("click", (e) => {
    const button = e.target.closest?.("#exportVideo, #exportPhoto");
    if (!button || allowed) return;
    const found = problems();
    check.hidden = !found.length;
    if (!found.length) return;
    e.stopImmediatePropagation();
    check.replaceChildren(
      Object.assign(document.createElement("strong"), { textContent: "Check before you export" }),
      ...found.map((t) => Object.assign(document.createElement("p"), { textContent: t })),
      make({ textContent: "Go back and fix", onclick: () => (check.hidden = true) }),
      make({ textContent: "Export anyway", onclick: () => { check.hidden = true; allowed = true; button.click(); allowed = false; } }));
  }, true);
  $("file").addEventListener("change", () => (check.hidden = true));
})();

// A first visit shows only what is needed: upload, the prompt box, the picture and Export.
(() => {
  const studio = document.querySelector(".studio");
  const make = (textContent, className) => Object.assign(document.createElement("button"), { type: "button", textContent, className });
  let simple = true;
  // A new name on purpose: the old "allTools" was also set by the earlier "Show all tools" button, not by choosing a view.
  try { simple = localStorage.getItem("editorView") !== "full"; } catch {}
  const toggle = make("", "simpleToggle"), guided = make("Make a guided ad", "guidedStart");
  const show = () => {
    studio.classList.toggle("simple", simple);
    toggle.textContent = simple ? "Show all tools" : "Show fewer tools";
  };
  toggle.onclick = () => {
    simple = !simple;
    try { localStorage.setItem("editorView", simple ? "simple" : "full"); } catch {}
    show();
  };
  // The Ads tab is hidden in the simple view, so this opens it; the tabs then show while it is open.
  guided.onclick = () => {
    const tab = [...document.querySelectorAll(".rail button")].find((b) => b.textContent.trim() === "Ads");
    if (tab?.getAttribute("aria-selected") !== "true") tab?.click();
    const box = document.getElementById("adBox");
    box.parentElement.open = box.open = true;
    box.scrollIntoView({ block: "nearest" });
  };
  const row = document.createElement("p");
  row.className = "simpleRow";
  row.append(guided, toggle);
  document.querySelector(".prompter .ask").after(row);
  show();
})();

// Simple view: tap a word or logo and a small bar offers what an owner is likely to need.
(() => {
  const $ = (id) => document.getElementById(id);
  const studio = document.querySelector(".studio"), view = document.querySelector(".view"), t = layers.timeline;
  const make = (textContent, onclick) => Object.assign(document.createElement("button"), { type: "button", textContent, onclick });
  const bar = Object.assign(document.createElement("div"), { className: "layerBar", hidden: true });
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", "Selected item");
  // Laptop: in the empty middle of the top bar, leaving the space below for layers. Phone: docked at the bottom.
  const narrow = matchMedia("(max-width:900px)");
  const home = () => {
    const top = document.querySelector(".topbar");
    if (!narrow.matches && top) top.insertBefore(bar, top.querySelector(".toolbar"));
    else document.querySelector(".under").prepend(bar);
  };
  narrow.addEventListener("change", home);
  home();
  let shownFor = null;
  const picked = () => t.layers().find((l) => l.id === t.selected());
  const resize = (by) => {
    const l = picked();
    if (!l) return;
    l.w *= by;
    l.keys?.forEach((k) => (k.w *= by)); // animated items keep their movement at the new size
    t.commit();
  };
  const colour = () => {
    const input = Object.assign(document.createElement("input"), { type: "color", className: "barInk", value: picked()?.color ?? "#ffffff" });
    input.onchange = () => layers.restyle({ color: input.value });
    const label = Object.assign(document.createElement("label"), { textContent: "Colour " });
    label.append(input);
    return label;
  };
  const buttons = (l) => bar.replaceChildren(...[
    l.words && colour(),
    l.words && make("Edit words", () => {
      const input = Object.assign(document.createElement("input"), { value: picked()?.words ?? "", maxLength: 80 });
      input.setAttribute("aria-label", "Words");
      const save = async () => {
        const words = input.value.trim();
        if (words && picked()) await t.retype(words);
        shownFor = null;
      };
      input.onkeydown = (e) => { if (e.key === "Enter") save(); if (e.key === "Escape") shownFor = null; };
      bar.replaceChildren(input, make("Save", save), make("Cancel", () => (shownFor = null)));
      input.select();
    }),
    !l.area && make("Smaller", () => resize(0.85)),
    !l.area && make("Bigger", () => resize(1.18)),
    make("Delete", () => $("del").click()),
    make("More editing ▾", () => {
      // On a phone the settings open further down the page, so bring them into view.
      if (studio.classList.toggle("layerPanel") && innerWidth <= 900) document.querySelector(".inspector").scrollIntoView({ block: "nearest", behavior: "smooth" });
    }),
  ].filter(Boolean));
  setInterval(() => {
    const l = studio.classList.contains("simple") && !$("stage").hidden ? picked() : null;
    bar.hidden = !l;
    if (!l) { studio.classList.remove("layerPanel"); shownFor = null; return; }
    if (shownFor !== l.id) { shownFor = l.id; buttons(l); }
    const ink = bar.querySelector(".barInk");
    if (ink && l.color && document.activeElement !== ink) ink.value = l.color; // follows undo and typed changes
    // The same button closes what it opened.
    const toggle = [...bar.querySelectorAll("button")].find((b) => /[▾▴]$/.test(b.textContent));
    const label = studio.classList.contains("layerPanel") ? "Show less ▴" : "More editing ▾";
    if (toggle && toggle.textContent !== label) toggle.textContent = label;
  }, 150);
  // Tapping the space around the picture closes the bar.
  view.addEventListener("pointerdown", (e) => { if (e.target === view || e.target === $("stageWrap")) t.select(null); });
})();
