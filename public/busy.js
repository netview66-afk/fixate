// While a request runs, Create becomes Stop, and a line under the chat says what is happening.
(() => {
  const $ = (id) => document.getElementById(id), go = $("askGo"), note = $("note"), ask = $("ask");
  const STOPPED = "Stopped.";
  // Requests that belong to the work on screen. Saving projects and the results list carry on.
  const WORK = /^\/api\/studio\/(?!recent|info)/;
  const send = window.fetch.bind(window);
  let stopper = new AbortController(), flying = 0, on = false, since = 0, label = "", steps = [];

  window.fetch = async (url, options = {}) => {
    if (!WORK.test(String(url))) return send(url, options);
    flying++;
    try { return await send(url, { ...options, signal: options.signal ?? stopper.signal }); }
    finally { flying--; }
  };
  const working = () => flying > 0 || Boolean(window.isWorking?.());

  const box = Object.assign(document.createElement("div"), { className: "say them progress", hidden: true });
  box.setAttribute("role", "status");
  box.style.whiteSpace = "pre-line";
  const thread = document.querySelector(".thread");
  if (thread) thread.append(box);
  else note.after(box);
  // It stands in for the latest reply while that reply is still being worked on.
  let covered;
  const cover = (bubble) => {
    if (covered !== bubble) { if (covered) covered.hidden = false; covered = bubble; }
    if (covered) covered.hidden = true;
  };

  function tick() {
    const now = working();
    if (now && !on) { on = true; since = Date.now(); label = go.textContent; steps = []; }
    if (!now && on) { on = false; go.textContent = label; box.hidden = true; cover(null); stopper = new AbortController(); }
    if (!on) return;
    if (go.textContent !== "Stop") go.textContent = "Stop";
    // Only what the editor itself reports is listed: each new "…" message is a step.
    const said = note.textContent.trim();
    if (/…|\.\.\./.test(said) && steps.at(-1) !== said) steps.push(said);
    const waited = Math.round((Date.now() - since) / 1000), dots = ".".repeat(1 + (Math.floor(Date.now() / 400) % 3));
    const now_ = (steps.at(-1) ?? "Working").replace(/(…|\.\.\.).*$/, "");
    box.hidden = false;
    if (thread) {
      if (thread.lastChild !== box) { thread.append(box); thread.scrollTop = thread.scrollHeight; }
      cover(box.previousElementSibling?.classList.contains("them") ? box.previousElementSibling : null);
    }
    box.textContent = [...steps.slice(0, -1).map((s) => `✓ ${s.replace(/(…|\.\.\.).*$/, "")}`), `${now_}${dots} (${waited}s)`,
      waited > 20 ? "Still waiting. Videos can take a few minutes. Keep this page open." : ""].filter(Boolean).join("\n");
  }
  setInterval(tick, 200);

  function stop() {
    stopper.abort(new Error(STOPPED));
    window.stopWaiting?.(); // a plan that is waiting for "keep or undo"
    note.textContent = "Stopped. No further steps will run. A paid step already sent may still finish and be charged: look in Recent AI results before trying again.";
    const last = note.textContent;
    // Late messages from the stopped request must not replace this one.
    setTimeout(() => (note.textContent = last), 300);
  }
  // Before every other handler, so a press while working only stops.
  document.addEventListener("click", (e) => {
    if (e.target !== go || !e.isTrusted || !working()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (Date.now() - since > 700) stop(); // a double click on Create does not cancel it
  }, true);
  // Enter never stops a request by accident.
  document.addEventListener("keydown", (e) => {
    if (e.target === ask && e.key === "Enter" && !e.shiftKey && working()) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
})();
