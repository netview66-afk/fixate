// Faster bulk ads: paste names and prices in one go, then download every ad as one zip.
(() => {
  const $ = (id) => document.getElementById(id);
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

  // One line per photo, in order. "Rice, ₦5,000": the comma inside a price has no space after it.
  const text = el("textarea", { rows: 4, placeholder: "Rice 5kg, $12\nBeans 2kg, $8" });
  const hint = el("p", { className: "hint" });
  hint.setAttribute("role", "status");
  const fill = el("button", { type: "button", textContent: "Fill in names and prices", onclick: () => {
    const lines = text.value.split("\n").map((l) => l.trim()).filter(Boolean);
    const rows = [...$("products").children];
    if (!rows.length) return (hint.textContent = "Add your product photos first.");
    let done = 0;
    rows.forEach((row, i) => {
      const found = lines[i]?.match(/^(.+?)(?:\t|\s*\|\s*|,\s+|\s+-\s+)(.+)$/);
      if (!found) return;
      const inputs = row.querySelectorAll("input");
      [inputs[0].value, inputs[1].value] = [found[1].slice(0, 40), found[2].slice(0, 20)];
      for (const input of inputs) input.dispatchEvent(new Event("input"));
      done++;
    });
    hint.textContent = `Filled ${done} of ${rows.length} products.${lines.length > rows.length ? " The extra lines were left out." : ""}`;
  } });
  $("products").after(el("details", {}, el("summary", { textContent: "Paste a list of names and prices" }),
    el("label", {}, "One line for each photo, in the same order", text), fill, hint));

  // A plain zip with no compression (JPEGs are already small).
  const table = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc = (bytes) => (bytes.reduce((c, b) => table[(c ^ b) & 255] ^ (c >>> 8), 0xffffffff) ^ 0xffffffff) >>> 0;
  const record = (...fields) => { const v = new DataView(new ArrayBuffer(fields.reduce((n, f) => n + f[0], 0))); let at = 0;
    for (const [size, value] of fields) { v[size === 2 ? "setUint16" : "setUint32"](at, value, true); at += size; } return v.buffer; };
  async function zip(files) {
    const body = [], index = [];
    let offset = 0;
    for (const [i, f] of files.entries()) {
      const data = new Uint8Array(await f.blob.arrayBuffer()), name = new TextEncoder().encode(`${i + 1}-${f.name}`);
      const shared = [[2, 20], [2, 0x800], [2, 0], [2, 0], [2, 33], [4, crc(data)], [4, data.length], [4, data.length], [2, name.length], [2, 0]];
      body.push(record([4, 0x04034b50], ...shared), name, data);
      index.push(record([4, 0x02014b50], [2, 20], ...shared, [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]), name);
      offset += 30 + name.length + data.length;
    }
    const size = index.reduce((n, part) => n + (part.byteLength ?? part.length), 0);
    return new Blob([...body, ...index, record([4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, offset], [2, 0])], { type: "application/zip" });
  }

  const all = el("button", { type: "button", textContent: "Download all ads", hidden: true, onclick: async () => {
    const links = [...$("ads").querySelectorAll("a[download]")];
    const files = await Promise.all(links.map(async (a) => ({ name: a.download, blob: await (await fetch(a.href)).blob() })));
    const url = URL.createObjectURL(await zip(files));
    el("a", { href: url, download: "my-ads.zip" }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  } });
  $("ads").before(all);
  // Offered once the whole batch is made.
  new MutationObserver(() => (all.hidden = !$("ads").children.length || $("make").disabled))
    .observe($("make").parentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ["disabled"] });
})();
