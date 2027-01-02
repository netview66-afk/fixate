// One prompt box. The old second box stays hidden because other scripts still use it.
(() => {
  const $ = (id) => document.getElementById(id);
  const ask = $("ask"), box = $("prompt"), plan = $("askGo").onclick;
  const FOLLOW = /^(please )?((move|make|nudge) (it|them) )?(a (bit|little) )?(bigger|smaller|larger|higher|lower|up|down|(to the )?(left|right))[.!]?$/i;
  let request = "";

  $("askGo").onclick = async () => {
    const text = ask.value.trim();
    box.value = text;
    // Follow-ups move the outline or the layer. They are free.
    if (area.placed && placeWords.adjust(text)) {
      const message = locate();
      if (request) { ask.value = request; await plan(); } // plan again (free) for the new spot
      $("note").textContent = message;
      return;
    }
    if (FOLLOW.test(text) && layers.command(text)) { ask.value = ""; return; }
    request = "";
    await plan();
    // A named spot shows its outline before anything is paid for.
    if (!$("askPlan").hidden && $("askSteps").children.length === 1 && /^(please )?(add|put|place)\b/i.test(text) && placeWords.position(text)) {
      request = text;
      box.value = text;
      locate();
    }
  };
  $("askRun").addEventListener("click", () => (request = ""));

  // Video moments use the same box.
  for (const [id, at] of [["mark", () => $("video").currentTime], ["whole", () => null]]) {
    $(id).onclick = () => {
      box.value = ask.value.trim();
      const before = marks.length;
      add(at());
      if (marks.length > before) ask.value = "";
    };
  }
  const videoOnly = () => ($("markBox").hidden = !isVideo());
  $("video").addEventListener("loadedmetadata", videoOnly);
  $("photo").addEventListener("load", videoOnly);
  $("markBox").hidden = true;
})();
