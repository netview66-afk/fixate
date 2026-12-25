// One box for any request: plan it, show previews and the cost, then run the steps in order.
(() => {
  let steps = [], started, working = false, recent = [], changedPicture = false, answer;
  const say = (t) => ($("note").textContent = t);
  const clear = () => { steps = []; $("askPlan").hidden = true; };
  const price = (s) => (s.type === "exact" ? info.exact : s.type === "add" ? info.photo : s.type === "edit" ? (isVideo() ? info.video : info.photo)
    : s.type === "place" && s.target ? info.locate
    : s.type === "select" && !layers.found(s.target) ? info.photo : 0);
  const words = (s) => s.type === "select" ? `Make the ${s.target} ${s.effect}`
    : s.type === "text" ? `Add the words “${s.command}”`
    : s.type === "place" ? (s.target ? `Put ${s.name} ${s.where} the ${s.target}${s.follow ? " and follow it" : ""}` : `Make ${s.name} follow what is under it`)
    : s.command;
  const label = (s) => words(s) + (price(s) ? ` (${price(s)} credits)` : " (free)");

  const isBase = (s) => s.type === "exact" || s.type === "edit";
  const isAI = (s) => ["edit", "add", "select"].includes(s.type);

  // Exact edits are shown before paying: the settings previewed here are the ones applied.
  async function prepare(todo) {
    if (!todo.some((s) => s.type === "exact")) return;
    const still = snapshot(isVideo() ? video : $("photo")).toDataURL("image/jpeg", 0.9).split(",")[1];
    const ops = [];
    let afterAI = false;
    for (const s of todo) {
      if (s.type === "edit") afterAI = true;
      if (s.type !== "exact") continue;
      const out = await api("/api/studio/plan", { prompt: s.command, kind: isVideo() ? "video" : "photo" });
      if (!out.ops.length) throw new Error(`“${s.command}” can’t be done as an exact edit. Try other words. Nothing was charged.`);
      s.ops = out.ops;
      ops.push(...out.ops);
      const look = await api("/api/studio/preview", { data: still, ops });
      s.preview = source(look);
      s.previewNote = [out.ops.some((o) => ["trim", "speed", "mute"].includes(o.op)) && "Timing and sound changes don’t show in a still.",
        afterAI && "Shown without the AI change above."].filter(Boolean).join(" ");
    }
  }
  function item(s) {
    const li = document.createElement("li");
    li.append(label(s));
    if (s.preview) li.append(Object.assign(document.createElement("img"), { src: s.preview, alt: `Preview: ${s.command}` }));
    if (s.previewNote) li.append(Object.assign(document.createElement("small"), { textContent: s.previewNote }));
    return li;
  }

  // Makes the result the working file, so the next step builds on it. "Undo" brings the old one back.
  async function keepResult() {
    const button = [...$("result").querySelectorAll("button")].find((b) => b.textContent === "Keep and continue editing");
    if (!button) return false;
    await button.onclick();
    for (let i = 0; i < 300; i++) {
      const ready = isVideo() ? video.readyState >= 2 && Number.isFinite(video.duration) : $("photo").complete && $("photo").naturalWidth;
      if (ready && file) { started = file; return true; }
      await new Promise((r) => setTimeout(r, 100));
    }
    return false;
  }

  async function step(s, chained) {
    if (s.type === "exact") {
      // Already previewed and approved with the price.
      last = pending = s.ops;
      await $("runPlan").onclick();
      if (!$("note").textContent.startsWith("Done")) return false;
      return chained ? keepResult() : true;
    }
    if (!(await layers.run(s))) return false;
    return chained && s.type === "edit" ? keepResult() : true;
  }

  // Waits for the person to look at an AI result before the next paid step.
  const check = (next) => new Promise((done) => {
    say("");
    $("checkText").textContent = `Check the result. Next: ${label(next)}`;
    $("checkBox").hidden = false;
    answer = (ok) => { answer = undefined; $("checkBox").hidden = true; done(ok); };
  });
  $("checkGo").onclick = () => answer?.(true);
  $("checkStop").onclick = () => answer?.(false);

  async function run() {
    if (working || busy || !steps.length) return;
    if (file !== started) return clear();
    working = true;
    const todo = steps, cautions = [];
    clear();
    let done = 0, stopped = false;
    try {
      for (const [i, s] of todo.entries()) {
        const cost = price(s);
        if (file !== started || !(await step(s, todo.length > 1))) break;
        if (layers.warning() && (s.type === "place")) cautions.push(layers.warning());
        changedPicture = isBase(s);
        done++;
        const next = todo.slice(i + 1).find((n) => price(n));
        if (next && cost && isAI(s) && $("pauseAI").checked && !(await check(todo[i + 1]))) { stopped = true; break; }
      }
      if (done === todo.length) {
        if (todo.length > 1 || !isBase(todo[0])) say(["Done. Type “undo” to step back.", ...cautions].join(" "));
      } else if (stopped) say(`Stopped after step ${done}. Later steps were not run or charged.`);
      else say(`Stopped at step ${done + 1}: ${label(todo[done])}. Later steps were not run or charged. ${$("note").textContent}`);
    } finally {
      working = false;
    }
  }

  $("askGo").onclick = async () => {
    if (working || busy) return;
    const prompt = $("ask").value.trim();
    // A request with more than one part goes to the planner, so nothing is dropped.
    const more = /\b(then|follow|put|place|crop|remove|trim|captions?|onto|on the)\b|,/i.test(prompt);
    // Brand kit requests are done here: free, and no sign-in needed.
    const panel = /\bbrand ads?\b/i.test(prompt) ? "brandBox" : /\b(other countries|locali[sz]e)\b/i.test(prompt) ? "locBox" : "";
    if (panel) { clear(); $(panel).open = true; $(panel).scrollIntoView(); return say("Fill in the details below."); }
    if (adTemplate.read(prompt)) return clear();
    if (layers.brand(prompt)) return clear();
    const look = textStyle.parse(prompt);
    if (look && file && !more) { clear(); changedPicture = false; return layers.restyle(look); }
    if (/^undo( that| it| the last (thing|change|step))?$/i.test(prompt)) {
      clear();
      // One step per "undo": the picture if that changed last, otherwise the layers.
      const picture = changedPicture && !$("undo").disabled;
      $(picture ? "undo" : "undoLayer").click();
      if (picture) changedPicture = false;
      return say("Undone.");
    }
    if (!info?.ready || !file) return say("Sign in and add a file first.");
    if (isVideo() && /^(please )?add( some| the| a)? (music|voice ?over|sound)$/i.test(prompt)) { clear(); $("soundBox").open = true; $("soundBox").scrollIntoView(); return say("Choose your sound below, then “Apply sound”."); }
    if (/^(please )?(add|create|make|generate)( the| some)? (captions|subtitles)$/i.test(prompt)) { clear(); return $("capMake").click(); }
    if (isVideo() && /^(please )?remove( the)? (video )?background$/i.test(prompt)) { clear(); $("cutBox").open = true; $("cutBox").scrollIntoView(); return say("Choose a new background below, then “Preview and record”. This finds people only."); }
    if (!prompt) return say("Type what to change.");
    clear();
    working = true;
    started = file;
    say("Planning…");
    try {
      const out = await api("/api/studio/assist", { prompt, kind: isVideo() ? "video" : "photo", recent, ...layers.context() });
      recent = [...recent, prompt].slice(-3);
      if (file !== started) return;
      if (!out.steps.length) return say(out.question);
      // Say so before anything is charged if an AI video edit cannot work on this file.
      if (isVideo() && out.steps.some((s) => s.type === "edit") && (video.duration > 10.5 || file.size > 18e6))
        return say("That needs an AI video edit, which works on up to 10 seconds and 18 MB. Trim first. Nothing was charged.");
      if (out.steps.some((s) => s.type === "exact")) say("Making previews…");
      await prepare(out.steps);
      if (file !== started) return;
      steps = out.steps;
      $("askSteps").replaceChildren(...steps.map(item));
      const total = steps.reduce((sum, s) => sum + price(s), 0);
      say(total ? `${total} credits in total. Nothing is charged until you run the steps.` : "");
      // Free plans run at once; anything that spends credits waits for a click.
      if (steps.every((s) => !price(s))) { working = false; return await run(); }
      $("askPlan").hidden = false;
    } catch (e) { say(e.message); }
    finally { working = false; }
  };
  $("askRun").onclick = run;
  $("ask").onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("askGo").click(); } };
  $("ask").oninput = clear;
  $("file").addEventListener("change", () => { recent = []; changedPicture = false; answer?.(false); clear(); });
})();
