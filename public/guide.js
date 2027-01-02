// Guided first ad: pick a photo or video, add an offer, export. Free, and it can be skipped.
(() => {
  const $ = (id) => document.getElementById(id);
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const button = (textContent, onclick, className = "") => el("button", { type: "button", textContent, onclick, className });
  const KEY = "firstAdDone";
  const box = el("section", { className: "card guide", hidden: true });
  box.setAttribute("aria-label", "Make your first ad");
  const reopen = button("Guide me through an ad", () => { box.hidden = false; reopen.hidden = true; show(); });
  $("drop").before(reopen, box);

  const close = () => { box.hidden = true; reopen.hidden = false; try { localStorage.setItem(KEY, "1"); } catch {} };
  const hasFile = () => /^(image|video)\//.test($("file").files[0]?.type ?? "");

  // A plain drawn picture, so someone without a photo can still try.
  function sample() {
    if ($("file").disabled) return;
    const c = el("canvas", { width: 1080, height: 1080 }), g = c.getContext("2d");
    const fill = (colour, draw) => { g.fillStyle = colour; g.beginPath(); draw(); g.fill(); };
    fill("#2f3cdb", () => g.rect(0, 0, 1080, 1080));
    fill("#222cb0", () => g.rect(0, 760, 1080, 320));
    fill("#ffc233", () => g.ellipse(540, 790, 270, 55, 0, 0, 7));
    fill("#ffffff", () => g.roundRect(380, 450, 320, 330, [20, 20, 140, 140]));
    g.strokeStyle = "#ffffff"; g.lineWidth = 36; g.beginPath(); g.arc(710, 580, 75, -1.5, 1.5); g.stroke();
    c.toBlob((blob) => {
      const list = new DataTransfer();
      list.items.add(new File([blob], "sample.png", { type: "image/png" }));
      $("file").files = list.files;
      $("file").dispatchEvent(new Event("change"));
    });
  }

  function add(words) {
    if ($("layerBox").hidden) return ($("note").textContent = "Your file is still opening. Tap again in a moment.");
    $("textValue").value = words;
    $("addText").click();
  }

  let shown; // rebuild only on a change, so a half-typed offer survives
  function show() {
    const ready = hasFile(), added = ready && !($("exportPhoto").hidden && $("exportVideo").hidden);
    if (shown === `${ready} ${added}`) return;
    shown = `${ready} ${added}`;
    const own = el("input", { maxLength: 30, placeholder: "Or type your own offer", ariaLabel: "Your own offer" });
    const step = (title, open, ...kids) => el("li", { className: open ? "" : "later" }, el("strong", { textContent: title }), ...(open ? kids : []));
    box.replaceChildren(
      el("h2", { textContent: "Make your first ad" }),
      el("p", { className: "hint", textContent: "Three steps. Works with a photo or a video." }),
      el("ol", {},
        step("Choose a photo or video", true, el("div", { className: "row" },
          button(ready ? "Change file" : "Upload a photo or video", () => $("file").click(), ready ? "" : "primary"), button("Use a sample photo", sample),
          button("Start from a template", () => { const t = $("adTemplates"); t.open = true; t.scrollIntoView(); }))),
        step("Add your offer", ready,
          // Shown only once a logo is saved in the brand kit.
          ...(window.brandKit?.load().logo ? [button("Add our logo", () => layers.brand("add our logo"))] : []),
          el("div", { className: "row" }, ...["SALE", "30% off", "Order today"].map((w) => button(w, () => add(w)))),
          el("div", { className: "row" }, own, button("Add", () => own.value.trim() && add(own.value.trim()))),
          el("p", { className: "hint", textContent: "Drag the words to move them." })),
        step("Check it, then export", added, el("div", { className: "row" },
          button("Export my ad", () => { $($("exportPhoto").hidden ? "exportVideo" : "exportPhoto").click(); close(); }, "primary"),
          button("Undo last change", () => $("undoLayer").click())))),
      button("Skip guide", close));
  }

  // Follow what the editor is doing.
  $("file").addEventListener("change", () => setTimeout(() => box.hidden || show()));
  new MutationObserver(() => box.hidden || show()).observe($("layerBox"), { subtree: true, attributes: true, attributeFilter: ["hidden"] });

  let done = false;
  try { done = localStorage.getItem(KEY) === "1"; } catch {}
  box.hidden = done;
  reopen.hidden = !done;
  if (!done) show();
})();
