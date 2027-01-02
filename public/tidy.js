// Full editor: the chat column holds only the conversation and the prompt box.
// The tools for the open video or picture (marking moments, choosing an area, changing a scene) live in the Edit tab.
(() => {
  const $ = (id) => document.getElementById(id), edit = $("quick")?.parentElement, marking = $("markBox");
  if (!edit || !marking) return;
  const hint = marking.querySelector(".hint");
  if (hint) hint.textContent = "For video: type a change in the box below, then mark up to 3 moments and apply.";
  for (const el of [marking, document.querySelector(".sceneButton"), $("choose")?.parentElement, $("spotToggle")]) if (el) edit.append(el);
})();
