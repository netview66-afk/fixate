(() => {
  const $ = (id) => document.getElementById(id);
  const say = (t) => ($("iNote").textContent = t);
  const headers = (type) => ({ "Content-Type": type, "x-admin-key": $("key").value });
  async function check(r) {
    if (r.status === 404) throw new Error("That owner key was not accepted.");
    if (r.status === 413) throw new Error("That file is over 8 MB.");
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? "That did not work. Try again.");
  }
  async function jpeg(file) {
    const img = await createImageBitmap(file), k = Math.min(1, 1080 / Math.max(img.width, img.height));
    const c = Object.assign(document.createElement("canvas"), { width: Math.round(img.width * k), height: Math.round(img.height * k) });
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return new Promise((done) => c.toBlob(done, "image/jpeg", 0.85));
  }
  async function list() {
    const items = await (await fetch("/api/ideas")).json();
    $("iPast").replaceChildren(...items.map((i) => {
      const li = document.createElement("li"), remove = document.createElement("button");
      Object.assign(remove, { type: "button", textContent: "Remove", onclick: async () => {
        if (!(await askUser("Remove this idea?", { text: i.title, ok: "Remove idea", danger: true }))) return;
        try { await check(await fetch("/api/ideas/remove", { method: "POST", headers: headers("application/json"), body: JSON.stringify({ id: i.id }) })); await list(); say("Removed."); } catch (e) { say(e.message); }
      } });
      li.append(`${i.kind}: ${i.title}`, remove);
      return li;
    }));
  }
  $("iPublish").onclick = async () => {
    const [file] = $("iFile").files;
    if (!file) return say("Add a photo or video.");
    $("iPublish").disabled = true;
    say("Publishing…");
    try {
      const body = file.type.startsWith("image/") ? await jpeg(file) : file;
      const query = new URLSearchParams({ title: $("iTitle").value, kind: $("iKind").value, why: $("iWhy").value, prompt: $("iPrompt").value });
      await check(await fetch(`/api/ideas?${query}`, { method: "POST", headers: headers(body.type), body }));
      await list(); say("Published.");
    } catch (e) { say(e.message); }
    $("iPublish").disabled = false;
  };
  list().catch(() => say("Could not load ideas."));
})();
