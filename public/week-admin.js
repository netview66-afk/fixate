(() => {
  const $ = (id) => document.getElementById(id);
  const say = (t) => ($("note").textContent = t);
  const send = async (path, body) => {
    const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json", "x-admin-key": $("key").value }, body: JSON.stringify(body) });
    if (r.status === 404) throw new Error("That owner key was not accepted.");
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? "Publishing failed. Try smaller photos.");
  };
  // Shrink to a light JPEG before sending.
  async function small(file) {
    const img = await createImageBitmap(file), k = Math.min(1, 1080 / Math.max(img.width, img.height));
    const c = Object.assign(document.createElement("canvas"), { width: Math.round(img.width * k), height: Math.round(img.height * k) });
    const g = c.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.85).split(",")[1];
  }
  async function list() {
    const items = await (await fetch("/api/week")).json();
    $("past").replaceChildren(...items.map((w) => {
      const li = document.createElement("li"), remove = document.createElement("button");
      Object.assign(remove, { type: "button", textContent: "Remove", onclick: async () => {
        if (!(await askUser("Remove this from the landing page?", { text: w.prompt, ok: "Remove", danger: true }))) return;
        try { await send("/api/week/remove", { id: w.id }); await list(); say("Removed."); } catch (e) { say(e.message); }
      } });
      li.append(`${w.day}: ${w.prompt}`, remove);
      return li;
    }));
  }
  $("publish").onclick = async () => {
    const [before] = $("before").files, [after] = $("after").files;
    if (!before || !after || !$("prompt").value.trim()) return say("Add both pictures and the prompt.");
    $("publish").disabled = true;
    say("Publishing…");
    try {
      await send("/api/week", { prompt: $("prompt").value, before: await small(before), after: await small(after) });
      await list(); say("Published. It is on the landing page now.");
    } catch (e) { say(e.message); }
    $("publish").disabled = false;
  };
  list().catch(() => say("Could not load past weeks."));
})();
