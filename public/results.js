// The Results panel: every finished picture or video, kept on this device for the signed-in account.
(() => {
  const $ = (id) => document.getElementById(id);
  const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
  const button = (textContent, onclick, props = {}) => el("button", { type: "button", textContent, onclick, ...props });
  const LIMIT = 40;
  let owner = null, items = [];
  const urls = new Map(); // item id -> preview address

  // ---- storage ----
  const store = (mode, run) => new Promise((done, fail) => {
    const open = indexedDB.open("studio-results", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("items", { keyPath: "id" });
    open.onerror = () => fail(open.error);
    open.onsuccess = () => {
      const db = open.result, t = db.transaction("items", mode), r = run(t.objectStore("items"));
      t.oncomplete = () => { db.close(); done(r?.result); };
      t.onerror = t.onabort = () => { db.close(); fail(t.error); };
    };
  });

  // ---- panel ----
  const list = el("ol", { className: "resultsList" });
  const count = el("span", { className: "resultsCount", hidden: true });
  const warn = el("p", { className: "resultsWarn", hidden: true });
  const all = button("Download all", async () => {
    for (const item of items) { save(item); await new Promise((r) => setTimeout(r, 400)); }
  });
  const panel = el("aside", { className: "resultsPanel", hidden: true },
    el("header", {}, el("h2", { textContent: "Results" }), all, button("Close", () => choose(false))), warn, list);
  panel.setAttribute("aria-label", "Finished pictures and videos");
  const toggle = button("Results", () => choose(panel.hidden), { className: "resultsToggle" });
  toggle.setAttribute("aria-expanded", "false");
  toggle.append(count);
  function show(yes) {
    panel.hidden = !yes;
    document.body.classList.toggle("resultsOpen", yes);
    toggle.setAttribute("aria-expanded", yes);
  }
  // Closed until asked for. Opening or closing it in Simple chat is remembered.
  const wanted = () => { try { return localStorage.getItem("resultsClosed") === "0"; } catch { return false; } };
  function choose(yes) {
    try { localStorage.setItem("resultsClosed", yes ? "0" : "1"); } catch {}
    show(yes);
  }
  const simple = () => document.body.classList.contains("cleanMode");
  let wasSimple;
  const follow = () => {
    if (!owner || simple() === wasSimple) return;
    wasSimple = simple();
    show(wasSimple && innerWidth >= 1100 && wanted()); // the full editor keeps its own right panel
  };
  new MutationObserver(follow).observe(document.body, { attributeFilter: ["class"] });
  addEventListener("keydown", (e) => { if (e.key === "Escape" && !panel.hidden && !e.target.closest?.("dialog") && !(simple() && innerWidth >= 1100)) show(false); });

  // A large look at one result.
  const viewer = el("dialog", { className: "resultsView" });
  viewer.setAttribute("aria-label", "Result");
  viewer.onclose = () => viewer.replaceChildren();
  function view(item) {
    const src = urls.get(item.id);
    viewer.replaceChildren(item.blob.type.startsWith("video/") ? el("video", { src, controls: true, autoplay: true, playsInline: true }) : el("img", { src, alt: item.title }),
      el("div", { className: "resultsActions" }, button("Download", () => save(item), { className: "primary" }), button("Close", () => viewer.close())));
    viewer.showModal();
  }

  const save = (item) => {
    const a = el("a", { href: urls.get(item.id), download: item.name });
    document.body.append(a);
    a.click();
    a.remove();
  };
  async function reuse(item) {
    if ($("file").disabled) return;
    if (!$("removeFile").hidden && !(await askUser("Open this result in the editor?", { text: "It replaces what is open now.", ok: "Open result" }))) return;
    if ($("file").disabled) return;
    const dt = new DataTransfer();
    dt.items.add(new File([item.blob], item.name, { type: item.blob.type }));
    $("file").files = dt.files;
    $("file").dispatchEvent(new Event("change"));
    if (innerWidth < 1100) show(false);
  }
  async function remove(item) {
    if (!(await askUser("Delete this result?", { text: "Download it first if you still need it.", ok: "Delete result", danger: true }))) return;
    items = items.filter((i) => i !== item);
    URL.revokeObjectURL(urls.get(item.id));
    urls.delete(item.id);
    draw();
    await store("readwrite", (s) => s.delete(item.id)).catch(() => {});
  }
  function card(item) {
    const video = item.blob.type.startsWith("video/"), url = urls.get(item.id);
    const media = video ? el("video", { src: url, controls: true, preload: "metadata", playsInline: true }) : el("img", { src: url, alt: item.title });
    const when = new Date(item.at).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    return el("li", {}, media,
      el("strong", { textContent: item.title, title: item.title }),
      el("small", { textContent: `${video ? "Video" : "Picture"}, ${when}` }),
      el("div", { className: "resultsActions" }, button("Download", () => save(item), { className: "primary" }), button("View", () => view(item)), button("Edit", () => reuse(item)), button("Delete", () => remove(item))));
  }
  function draw() {
    count.hidden = !items.length;
    count.textContent = items.length;
    all.hidden = items.length < 2;
    list.replaceChildren(...(items.length ? items.map(card) : [el("li", { className: "resultsEmpty", textContent: "Your finished pictures and videos appear here. Make a change or download something to add the first one." })]));
  }

  // ---- collecting ----
  const fingerprint = async (blob) => {
    const bytes = await blob.arrayBuffer();
    if (!crypto.subtle) return `${blob.size}`;
    return [...new Uint8Array(await crypto.subtle.digest("SHA-1", bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");
  };
  let queue = Promise.resolve();
  function keep(source, name, title) { // source: a Blob, or a promise of one
    queue = queue.then(async () => {
      const blob = await source;
      if (!owner || !blob || !/^(image|video)\//.test(blob.type)) return;
      const id = `${owner}:${await fingerprint(blob)}`;
      if (items.some((i) => i.id === id)) return;
      const item = { id, owner, name, title: title || name, at: Date.now(), blob };
      items.unshift(item);
      urls.set(id, URL.createObjectURL(blob));
      const old = items.splice(LIMIT);
      draw();
      try {
        await store("readwrite", (s) => { old.forEach((i) => s.delete(i.id)); return s.put(item); });
      } catch {
        warn.hidden = false;
        warn.textContent = "This browser could not save the latest result. Download it before you leave.";
      }
    }).catch(() => {});
  }
  const read = (url) => fetch(url).then((r) => (r.ok ? r.blob() : null)).catch(() => null);
  const asked = () => [...document.querySelectorAll(".thread .me")].at(-1)?.textContent ?? "";

  // 1. Results the editor shows with a Download link (AI edits, exports, other sizes).
  const seen = new WeakSet();
  new MutationObserver(() => {
    for (const a of $("result").querySelectorAll("a[download]")) {
      if (seen.has(a)) continue;
      seen.add(a);
      keep(read(a.href), a.download, a.textContent === "Download" ? $("prompt").value.trim() || asked() : a.textContent.replace(/^Download /, ""));
    }
  }).observe($("result"), { childList: true, subtree: true });
  // 2. Files the editor downloads straight away, without showing a link.
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (!this.isConnected && this.download && /^(blob|data):/.test(this.href)) keep(read(this.href), this.download, "");
    return click.call(this);
  };
  // 3. Each finished change to a photo made from the chat box.
  new MutationObserver(() => {
    if (!/^Done[.:] /.test($("note").textContent) || !$("video").hidden) return;
    const title = asked();
    setTimeout(() => {
      const c = layers.composite?.();
      if (c) keep(new Promise((done) => c.toBlob(done, "image/png")), "edited.png", title);
    }, 250); // let the new layer finish drawing
  }).observe($("note"), { childList: true, characterData: true, subtree: true });

  // ---- start ----
  const mount = () => { q(); document.body.append(panel, viewer); };
  const q = () => document.querySelector(".appbar .me")?.before(toggle);
  if (document.readyState !== "loading") mount();
  else addEventListener("DOMContentLoaded", mount);
  queue = fetch("/api/me").then((r) => (r.ok ? r.json() : null)).then(async (me) => {
    owner = me?.email ?? null;
    if (!owner) return (toggle.hidden = true);
    items = ((await store("readonly", (s) => s.getAll())) ?? []).filter((i) => i.owner === owner).sort((a, b) => b.at - a.at);
    for (const i of items) urls.set(i.id, URL.createObjectURL(i.blob));
    draw();
    follow();
  }).catch(() => draw());
})();
