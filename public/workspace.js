// Arranges the editor as one screen. It only moves existing elements, so every tool keeps working.
(() => {
  const $ = (id) => document.getElementById(id), q = (s) => document.querySelector(s);
  const studio = q(".studio"), tools = q(".tools"), canvas = q(".canvas"), video = $("video");
  const make = (cls, ...kids) => { const d = document.createElement("div"); d.className = cls; d.append(...kids.filter(Boolean)); return d; };
  const button = (text, run) => Object.assign(document.createElement("button"), { type: "button", textContent: text, onclick: run });
  const known = new Set([$("drop"), video.parentElement, $("frames"), $("spotToggle"), $("areaBox"), $("choose").parentElement, $("layerBox"), $("result"), $("bar")]);
  const starters = [...canvas.children].filter((c) => !known.has(c)); // the guide and ad templates

  const pane = {}, rail = make("rail");
  // Simple line icons, drawn here so nothing extra has to load.
  const icons = { Edit: "M6 2v16h16M2 6h16v16",
    Picture: "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M9 9h.01", Text: "M5 6V4h14v2M12 4v16M9 20h6",
    Audio: "M9 18V5l10-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0M19 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
    Captions: "M3 5h18v14H3zM6 14h5M14 14h4M6 10h3M12 10h6",
    Ads: "M3 10v4l11 5V5zM17 9a4 4 0 0 1 0 6M6 15l1 5h3l-1-4",
  };
  rail.setAttribute("role", "tablist");
  // pressed: the person chose a tool, so it gets the whole column. Tools opened by a typed request keep the chat in view.
  function open(name, pressed) {
    studio.classList.toggle("toolOnly", Boolean(name && pressed));
    for (const [key, p] of Object.entries(pane)) {
      p.hidden = key !== name;
      p.tab.setAttribute("aria-selected", key === name);
    }
  }
  const add = (name, ...kids) => {
    const back = button("Back to chat", () => open(null));
    back.className = "backToChat";
    pane[name] = make("pane", back, Object.assign(document.createElement("h2"), { textContent: name }), ...kids);
    tools.append(pane[name]);
    pane[name].tab = button(name, () => open(pane[name].hidden ? name : null, true)); // press again to close
    pane[name].tab.setAttribute("role", "tab");
    if (name === "Audio" || name === "Captions") {
      pane[name].tab.dataset.video = "";
      pane[name].tab.title = `${name} needs a video`;
    }
    pane[name].tab.insertAdjacentHTML("afterbegin", `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[name]}"/></svg>`);
    rail.append(pane[name].tab);
  };
  const inTool = (el) => el && (el.classList.add("videoTool"), el);
  const needsVideo = () => Object.assign(document.createElement("p"), { className: "needsVideo", textContent: "Open a video to use these tools." });
  const captions = $("capMake").closest("details"), shapes = $("size-square").closest("details");
  captions.open = $("soundBox").open = true;

  // The prompt is the heart of the editor: it stays at the top whichever tool is open.
  const prompter = make("prompter");
  tools.append(prompter);
  prompter.append(q(".ask"), $("account"), $("manual"), $("insert"), $("choose").parentElement, $("spotToggle"));
  $("manual").querySelector("summary").textContent = "More prompt options: frames, area and exact edits";
  // Text holds only text. Your own pictures and colour adjustments have their own tab,
  // and the old "type a change" box is put away because the prompt box does the same job.
  const addbar = q(".addbar"), pictureRow = $("ownImage").closest(".row");
  $("commandText").parentElement.hidden = true;
  // Crop, rotate, flip, trim and speed share the Edit tab, so the space under the video stays free for layers.
  const needsFile = Object.assign(document.createElement("p"), { className: "needsFile", textContent: "Add a photo or video to use these tools." });
  add("Edit", needsFile, $("quick"));
  add("Text", addbar);
  // Removing the background changes the picture, so it lives here and not under Captions.
  add("Picture", pictureRow, inTool($("cutBox")));
  add("Audio", needsVideo(), inTool($("soundBox")));
  add("Captions", needsVideo(), inTool(captions));
  add("Ads", ...starters, q("details.start"), $("brandBox"), $("locBox"));
  document.querySelector(".moreAds").hidden = true;
  // Less used tools are folded together, and unfold by themselves if something opens one of them.
  const extra = [q("details.start"), $("locBox")], more = document.createElement("details");
  more.className = "moreTools";
  more.innerHTML = "<summary>More: slideshows and other languages</summary>";
  extra[0].before(more);
  more.append(...extra);
  for (const box of extra) box.addEventListener("toggle", () => box.open && (more.open = true));

  // Playback sits directly under the picture.
  const play = button("Play", () => (video.paused ? video.play() : video.pause()));
  play.id = "play";
  video.addEventListener("play", () => (play.textContent = "Pause"));
  video.addEventListener("pause", () => (play.textContent = "Play"));
  const framesButton = button("Every frame", () => framesButton.setAttribute("aria-pressed", studio.classList.toggle("everyFrame")));
  framesButton.classList.add("everyFrameBtn");
  const transport = make("transport", play, $("frames"), framesButton);
  // The frame strip is on from the start; the button hides it for a bigger preview.
  studio.classList.add("showFrames");
  framesButton.setAttribute("aria-pressed", "false");
  video.controls = false;
  video.addEventListener("click", () => play.click());
  addEventListener("keydown", (e) => {
    if (e.code !== "Space" || !video.src || video.hidden || e.target.closest("input,textarea,select,button,summary,a")) return;
    e.preventDefault();
    play.click();
  });

  // AI and tool results open over the picture, and can be closed.
  const result = make("results", $("result"));
  result.prepend(button("Close result", () => $("result").replaceChildren()));
  const view = make("view", video.parentElement, $("areaBox"), $("stageWrap"), result);
  const top = make("topbar", $("drop"), q(".toolbar"));
  // Sizes and sharing sit beside Download, where people look when the design is finished.
  shapes.className = "sizesMenu";
  shapes.open = false;
  shapes.querySelector("summary").textContent = "Sizes and sharing";
  const menu = document.createElement("div");
  menu.append(...[...shapes.children].filter((c) => c.tagName !== "SUMMARY"));
  shapes.append(menu);
  top.querySelector(".toolbar").append(shapes);
  addEventListener("pointerdown", (e) => { if (shapes.open && !shapes.contains(e.target)) shapes.open = false; });
  const dock = make("dock", $("timeline"));
  canvas.append(top, view, make("under", transport, $("bar")), dock, $("layerBox"));
  $("layerBox").append(q(".inspector"));
  studio.prepend(rail);
  studio.classList.add("ws");

  // A tool opened by a typed request brings its tab forward.
  tools.addEventListener("toggle", (e) => {
    if (!e.target.open || !e.isTrusted) return;
    const hit = Object.entries(pane).find(([, p]) => p.contains(e.target));
    if (hit && !["Audio", "Captions"].includes(hit[0])) open(hit[0]);
  }, true);
  const wanted = { adBox: "Ads", soundBox: "Audio" };
  new MutationObserver((all) => all.forEach((m) => m.target.open && wanted[m.target.id] && !studio.dataset.first && open(wanted[m.target.id])))
    .observe(tools, { subtree: true, attributeFilter: ["open"] });
  // Captions made from a typed request appear in their own panel.
  new MutationObserver(() => $("capList").children.length && open("Captions")).observe($("capList"), { childList: true });
  open(null);
})();
