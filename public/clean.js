// Two views of one editor: a simple chat page layered over the full editor.
// Nothing reloads on switching, so the file, prompt and layers stay exactly as they were.
// Everything the simple view changes is put back when the full editor opens.
(() => {
  const $ = (id) => document.getElementById(id), q = (s) => document.querySelector(s);
  const studio = q(".studio"), view = q(".view"), prompter = q(".prompter"), ask = $("ask"), askBox = q(".prompter .ask");
  const sheet = q('link[href="clean.css"]');
  const make = (tag, props) => Object.assign(document.createElement(tag), props);
  const simple = () => studio.classList.contains("simple"); // polish.js owns and remembers this
  const show = (wantSimple) => { if (simple() !== wantSimple) q(".simpleToggle").click(); };

  // ---- pieces only the simple view shows ----
  const head = make("div", { className: "adHead", innerHTML: "<h1>What ad are you making?</h1><p>Just tell us what you want and we do it for you. Add your photo or video, or describe something new.</p>" });
  const add = make("button", { type: "button", className: "addFirst", innerHTML: "Add a photo or video<small>or drop it here</small>", onclick: () => $("file").click() });
  view.prepend(head, add);
  // Takes the open file away and returns to the blank canvas. The hidden #removeFile does the work and asks first.
  view.append(make("button", { type: "button", className: "removeHere", textContent: "✕ Remove file", onclick: () => $("removeFile").click() }));
  $("file").after(make("button", { type: "button", className: "changeFile", textContent: "Change file", onclick: () => $("file").click() }));

  // The way to the hands-on tools.
  const more = make("p", { className: "hint toFull", textContent: "Want to edit it yourself? Everything is in the " });
  more.append(make("button", { type: "button", textContent: "Full editor", onclick: () => show(false) }), ".");
  view.append(more);

  // ---- things the simple view moves, with a marker left where the full editor keeps them ----
  const moved = [];
  const move = (el, place) => {
    if (!el) return;
    const mark = document.createComment("");
    el.before(mark);
    moved.push({ el, mark, place });
  };
  move([...prompter.querySelectorAll("button")].find((b) => /^New here/.test(b.textContent)), (el) => add.after(el));
  move(q(".tries"), (el) => askBox.before(el));

  // ---- wording ----
  const tries = [...document.querySelectorAll(".tries button")];
  const full = { placeholder: ask.placeholder, go: $("askGo").textContent, tries: tries.map((b) => b.textContent) };
  const IDEAS = { photo: ["add the price $8 in big letters", "add SALE at the top", "make it square"], video: ["add captions", "trim to the first 15 seconds", "add the price at the end"] };
  const signedOut = () => Boolean($("account").querySelector("a"));
  const words = () => {
    const on = simple();
    ask.placeholder = on ? "Describe your ad, for example: add the price $8 and make it square" : full.placeholder;
    $("askGo").textContent = on ? (signedOut() ? "Sign in to continue" : "Create") : full.go;
    tries.forEach((b, i) => (b.textContent = on ? IDEAS[isVideo() ? "video" : "photo"][i] : full.tries[i]));
  };
  $("video").addEventListener("loadedmetadata", words);
  $("photo").addEventListener("load", words);
  new MutationObserver(words).observe($("account"), { childList: true });

  // Signed out in the simple view: go to sign-in and keep what was typed.
  const kept = "editorAsk";
  try { ask.value ||= sessionStorage.getItem(kept) || ""; sessionStorage.removeItem(kept); } catch {}
  document.addEventListener("click", (e) => {
    if (e.target !== $("askGo") || !simple() || !signedOut()) return;
    e.stopImmediatePropagation();
    try { sessionStorage.setItem(kept, ask.value); } catch {}
    location.href = "signin.html?next=editor.html";
  }, true);

  // ---- the header switch ----
  const choice = (textContent, wantSimple) => make("button", { type: "button", textContent, onclick: () => show(wantSimple) });
  const toSimple = choice("Simple chat", true), toFull = choice("Full editor", false);
  const bar = make("div", { className: "viewSwitch" });
  bar.setAttribute("role", "group");
  bar.setAttribute("aria-label", "Editor view");
  bar.append(toSimple, toFull);
  const mount = () => q(".appbar .me")?.before(bar); // nav.js builds the header
  if (document.readyState !== "loading") mount();
  else addEventListener("DOMContentLoaded", mount);

  let current;
  const apply = () => {
    const on = simple();
    if (on === current) return;
    current = on;
    sheet.disabled = !on;
    more.hidden = !on;
    document.body.classList.toggle("cleanMode", on);
    toSimple.setAttribute("aria-pressed", on);
    toFull.setAttribute("aria-pressed", !on);
    $("file").classList.toggle("plainFile", on);
    for (const { el, mark, place } of moved) {
      if (!el.isConnected) continue; // "New here?" removes itself once used
      if (on) place(el);
      else mark.after(el);
    }
    // The simple view starts with no tool panel open.
    if (on) q('.rail [aria-selected="true"]')?.click();
    words();
  };
  new MutationObserver(apply).observe(studio, { attributeFilter: ["class"] });
  apply();
})();

// Less on the simple page: the controls stay in the full editor.
(() => {
  const view = document.querySelector(".view"), bar = document.querySelector(".layerBar");
  // Position controls appear only once there is a spot or box to remove.
  const spot = () => document.body.classList.toggle("hasArea", Boolean(area.box || area.point));
  view.addEventListener("pointerup", () => setTimeout(spot));
  setInterval(spot, 400);
  // Under a tapped item: change its words. A logo has no words, so it keeps Delete.
  if (bar) new MutationObserver(() => {
    const buttons = [...bar.querySelectorAll("button")], words = buttons.some((b) => b.textContent === "Edit words");
    for (const b of buttons) b.classList.toggle("extra", /^(Smaller|Bigger|More editing|Show less)/.test(b.textContent) || (words && b.textContent === "Delete"));
  }).observe(bar, { childList: true });
})();
