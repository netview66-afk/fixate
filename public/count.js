// Counts each step once per editor visit, to show where people stop.
(() => {
  const $ = (id) => document.getElementById(id), seen = new Set();
  const count = (step) => {
    if (seen.has(step)) return;
    seen.add(step);
    fetch("/api/count", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ step }), keepalive: true }).catch(() => {});
  };
  count("visit");
  $("file").addEventListener("change", () => $("file").files.length && count("upload"));
  new MutationObserver(() => ($("undoLayer").disabled === false || document.querySelector(".plan li.did")) && count("edit"))
    .observe(document.body, { subtree: true, attributes: true, attributeFilter: ["disabled", "class"] });
  document.addEventListener("click", (e) => /^(Export|Download ad)/.test(e.target.closest("button")?.textContent ?? "") && count("export"), true);
})();
