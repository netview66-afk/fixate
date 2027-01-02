// A small list of the last day's AI results, for when one did not arrive.
(() => {
  const box = document.createElement("details"), list = document.createElement("div"), title = document.createElement("summary");
  title.textContent = "Recent AI results";
  box.append(title, list);
  box.hidden = true;
  document.querySelector(".topbar")?.append(box);
  async function load() {
    const out = await fetch("/api/studio/recent").then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (!out) return;
    box.hidden = !out.files.length;
    list.replaceChildren(...out.files.map((name) => Object.assign(document.createElement("a"), {
      href: `/api/studio/recent/${name}`, textContent: `Download, made ${new Date(parseInt(name, 10)).toLocaleTimeString()}`, style: "display:block" })));
  }
  box.addEventListener("toggle", () => box.open && load());
  addEventListener("online", load);
  new MutationObserver(load).observe(document.getElementById("note"), { childList: true, characterData: true, subtree: true });
  load();
})();
