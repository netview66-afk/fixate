// Drag a file onto the work area to open it.
(() => {
  const drop = document.getElementById("drop"), input = document.getElementById("file"), area = document.querySelector(".canvas");
  const files = (e) => [...e.dataTransfer.types].includes("Files");
  area.addEventListener("dragover", (e) => { if (!files(e)) return; e.preventDefault(); drop.classList.add("over"); });
  area.addEventListener("dragleave", (e) => { if (!area.contains(e.relatedTarget)) drop.classList.remove("over"); });
  area.addEventListener("drop", (e) => {
    // Other drop targets on the page keep working.
    if (!files(e) || e.target.closest("input[type=file]")) return;
    e.preventDefault();
    drop.classList.remove("over");
    const file = e.dataTransfer.files[0];
    if (!file || input.disabled || !input.accept.split(",").includes(file.type)) return;
    const list = new DataTransfer();
    list.items.add(file);
    input.files = list.files;
    input.dispatchEvent(new Event("change"));
  });
})();
