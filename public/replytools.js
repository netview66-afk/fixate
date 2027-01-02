// Simple chat: the quick edits sit under the latest reply. Each one presses the real (hidden) button.
(() => {
  const $ = (id) => document.getElementById(id), studio = document.querySelector(".studio"), thread = document.querySelector(".thread");
  if (!thread || !$("quick")) return;
  const make = (tag, props = {}) => Object.assign(document.createElement(tag), props);
  const box = make("div", { className: "replyTools", hidden: true });
  const hello = make("p", { textContent: "File added. What would you like to change?" });
  const main = make("div"), more = make("div"), trim = make("div");
  const times = [...$("quickVideo").children].slice(0, 3); // start, end, trim or cut
  box.append(hello, main, more, trim, $("quickNote"));
  thread.after(box);

  let open = "";
  const proxy = (label, real) => {
    const b = make("button", { type: "button", textContent: label });
    b.onclick = () => { open = ""; real().click(); show(); };
    b.real = real;
    return b;
  };
  const toggle = (label, name) => {
    const b = make("button", { type: "button", textContent: label });
    b.onclick = () => { open = open === name ? "" : name; show(); };
    b.name = name;
    return b;
  };
  const find = (selector) => () => document.querySelector(selector);
  const op = (key, value) => find(`[data-op*='"${key}":${value}']`);

  const crop = toggle("Crop", "crop"), cut = toggle("Trim", "trim");
  const video = [cut, proxy("Mute", op("op", '"mute"')), proxy("Slower", op("factor", "0.5")), proxy("Faster", op("factor", "1.5"))];
  main.append(crop, proxy("Rotate", op("op", '"rotate"')), proxy("Flip", op("op", '"flip"')), ...video, proxy("Undo file edit", () => $("quickUndo")));
  const ratios = ["1:1", "4:5", "9:16", "16:9"].map((r) => proxy(r, op("aspect", `"${r}"`)));
  const drag = proxy("Drag to crop", () => $("dragCrop")), apply = proxy("Apply crop", () => $("applyCrop")), cancel = proxy("Cancel", () => $("cancelCrop"));
  more.append(...ratios, drag, apply, cancel);

  function show() {
    const simple = studio.classList.contains("simple");
    // The time boxes move here in Simple chat and go back home in the full editor.
    if (simple && times[0].parentNode !== trim) trim.append(...times);
    if (!simple && times[0].parentNode === trim) $("quickVideo").prepend(...times);
    if (!simple && $("quickNote").parentNode === box) $("quickVideo").after($("quickNote"));
    if (simple && $("quickNote").parentNode !== box) box.append($("quickNote"));
    box.hidden = !simple || $("quick").hidden;
    const isVideo = !$("quickVideo").hidden, cropping = !$("cancelCrop").hidden;
    if (!isVideo && open === "trim") open = "";
    hello.hidden = thread.childElementCount > 0;
    for (const b of video) b.hidden = !isVideo;
    more.hidden = open !== "crop" && !cropping;
    trim.hidden = open !== "trim";
    for (const b of [crop, cut]) b.setAttribute("aria-expanded", String(open === b.name));
    main.lastElementChild.hidden = $("quickUndo").disabled; // nothing to undo yet
    apply.hidden = $("applyCrop").hidden;
    cancel.hidden = !cropping;
    for (const b of box.querySelectorAll("button")) if (b.real) b.disabled = Boolean(b.real()?.disabled);
  }
  setInterval(show, 300);
  show();
})();
