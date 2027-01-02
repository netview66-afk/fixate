// The prompt reads as a conversation: what you asked, what happened, and what it is about.
(() => {
  const $ = (id) => document.getElementById(id);
  const ask = document.querySelector(".ask"), video = $("video"), note = $("note");
  const make = (className, textContent = "") => Object.assign(document.createElement("div"), { className, textContent });
  const log = make("thread"), about = make("about"), undo = Object.assign(document.createElement("button"), { type: "button", textContent: "Undo last change", className: "chatUndo", hidden: true });
  log.setAttribute("aria-live", "polite");
  const chips = make("chips");
  chips.append(undo, ask.querySelector(".tries"));
  ask.before(log, chips, about);
  const hide = Object.assign(document.createElement("button"), { type: "button", textContent: "Hide settings" });
  hide.onclick = () => (hide.textContent = document.querySelector(".studio").classList.toggle("noLayers") ? "Show settings" : "Hide settings");
  document.querySelector(".toolbar").append(hide);
  let reply;

  // Each project keeps its own conversation: the last 100 messages, as plain text.
  window.chatLog = {
    get: () => [...log.children].filter((b) => !b.classList.contains("progress")).slice(-100).map((b) => [b.classList.contains("me") ? "me" : "them", b.textContent.slice(0, 1000)]),
    set(saved) {
      const list = (Array.isArray(saved) ? saved : []).slice(-100).filter((m) => Array.isArray(m) && typeof m[1] === "string");
      reply = null;
      log.replaceChildren(...list.map(([who, text]) => make(`say ${who === "me" ? "me" : "them"}`, /…$/.test(text) ? "This was not finished. Check Results before you pay for it again." : text)));
      log.scrollTop = log.scrollHeight;
      document.dispatchEvent(new CustomEvent("chatloaded", { detail: list }));
    },
  };

  // Capture, so the request is noted before the editor answers it.
  $("askGo").addEventListener("click", () => {
    const text = $("ask").value.trim();
    if (!text) return;
    reply = make("say them", "Working…");
    log.append(make("say me", text), reply);
    log.scrollTop = log.scrollHeight;
  }, true);

  // The editor reports on the status line; show that report once, as the reply.
  new MutationObserver(() => {
    if (!reply || !note.textContent) return;
    reply.textContent = note.textContent;
    undo.hidden = $("undoLayer").disabled && !/^Done: .* as (music|voiceover)/.test(note.textContent);
    log.scrollTop = log.scrollHeight;
  }).observe(note, { childList: true, characterData: true, subtree: true });
  undo.onclick = () => { if (!window.undoMessage?.()) $("undoLayer").click(); undo.hidden = true; };

  function subject() {
    const layer = !$("props").hidden && $("layerList").querySelector("[aria-pressed=true]")?.textContent;
    const parts = [layer && `layer “${layer}”`, video.src && !video.hidden && `the frame at ${video.currentTime.toFixed(2)} s`,
      !$("areaBox").hidden && (area.box ? "your marked area" : area.point && "your marked spot"),
      document.querySelector(".attached")?.textContent.includes("Spot") && "your tapped spot"].filter(Boolean);
    const text = parts.length ? `About: ${parts.join(", ")}` : "";
    if (about.textContent !== text) about.textContent = text;
  }
  setInterval(subject, 300);
})();

// The guide and templates live under Ads; point a first-time visitor there.
(() => {
  let done = false;
  try { done = localStorage.getItem("firstAdDone") === "1"; } catch {}
  if (done) return;
  const tab = [...document.querySelectorAll(".rail button")].find((b) => b.textContent === "Ads");
  const start = Object.assign(document.createElement("button"), { type: "button", textContent: "New here? Make your first ad" });
  start.onclick = () => {
    if (tab.getAttribute("aria-selected") !== "true") tab.click();
    document.querySelector(".guide").scrollIntoView();
    start.remove();
  };
  document.querySelector(".prompter").prepend(start);
})();

// A prompt picked on the landing page is waiting in the box.
try {
  const picked = localStorage.getItem("tryPrompt");
  if (picked) { document.getElementById("ask").value = picked; localStorage.removeItem("tryPrompt"); }
} catch {}

// Another file or project starts a clean conversation, and "+ New project" keeps this one first.
(() => {
  const $ = (id) => document.getElementById(id);
  window.freshChat = () => {
    document.querySelector(".thread")?.replaceChildren();
    $("ask").value = "";
    $("note").textContent = "";
    const undo = document.querySelector(".chatUndo");
    if (undo) undo.hidden = true;
    // Attachments and a tapped spot belonged to the old file.
    for (const b of document.querySelectorAll(".attached button")) b.click();
  };
  $("file").addEventListener("change", window.freshChat);
  const start = Object.assign(document.createElement("button"), { type: "button", textContent: "+ New project", className: "newProject retired" }); // pressed by the one in the Projects menu
  start.onclick = async () => {
    start.disabled = true;
    try { await window.saveProject?.(); } catch {
      if (!(await askUser("Project not saved", { text: "This project could not be saved. Start a new one anyway?", ok: "Start new project", cancel: "Stay here", danger: true }))) return (start.disabled = false);
    }
    location.assign("editor.html");
  };
  document.querySelector(".prompter").prepend(start);
})();

// The prompt box grows with what is typed, in both views, then scrolls once it is tall enough.
(() => {
  const box = document.getElementById("ask");
  let seen;
  function fit() {
    if (!box.offsetWidth) return;
    seen = `${box.value}|${box.offsetWidth}|${document.body.className}|${innerHeight}`;
    const set = (name, value) => box.style.setProperty(name, value, "important"); // some layouts fix the height
    set("height", "0px"); // measure the words alone; each layout's min-height still applies
    const need = box.scrollHeight + box.offsetHeight - box.clientHeight, most = Math.round(Math.min(220, innerHeight * (innerWidth <= 900 ? 0.15 : 0.3)));
    set("height", `${Math.min(need, most)}px`);
    set("overflow-y", need > most ? "auto" : "hidden");
    set("resize", "none");
  }
  box.addEventListener("input", fit);
  // Also covers text put there by a menu or an example, sent messages that clear it, and switching views.
  setInterval(() => { if (seen !== `${box.value}|${box.offsetWidth}|${document.body.className}|${innerHeight}`) fit(); }, 150);
  fit();
})();
