// Receipts and invoices, made on this device from the saved products.
(() => {
  const $ = (id) => document.getElementById(id);
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const say = (t) => ($("billNote").textContent = t);
  const saved = () => new Promise((done, fail) => {
    const open = indexedDB.open("sell", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("kv");
    open.onerror = () => fail(open.error);
    open.onsuccess = () => {
      const r = open.result.transaction("kv").objectStore("kv").get("products");
      r.onsuccess = () => done(r.result ?? []);
      r.onerror = () => fail(r.error);
    };
  });
  // Amounts are counted in kobo. Anything that is not a plain amount is refused, never guessed.
  const kobo = (t) => /^(₦|NGN|N)?\s*(\d+|\d{1,3}(,\d{3})+)(\.\d{1,2})?$/i.test(t.trim()) ? Math.round(Number(t.replace(/[^\d.]/g, "")) * 100) : null;
  const naira = (k) => `₦${(k / 100).toLocaleString("en-NG", { maximumFractionDigits: 2 })}`;

  $("bill").ontoggle = async () => {
    if (!$("bill").open) return;
    const had = Object.fromEntries([...$("billItems").querySelectorAll("input")].map((i) => [i.dataset.name, i.value]));
    const products = (await saved().catch(() => [])).filter((p) => p.name.trim() && p.price.trim());
    $("billItems").replaceChildren(...products.map((p) => {
      const qty = el("input", { type: "number", min: 0, step: 1, inputMode: "numeric", placeholder: "0", value: had[p.name] ?? "" });
      Object.assign(qty.dataset, { name: p.name, price: p.price });
      return el("label", {}, `How many: ${p.name} (${p.price})`, qty);
    }));
    say(products.length ? "" : "Add products with a name and price above, then open this again.");
  };

  $("billMake").onclick = async () => {
    $("billOut").replaceChildren();
    const lines = [];
    for (const i of $("billItems").querySelectorAll("input")) {
      const n = Number(i.value);
      if (!n) continue;
      const each = kobo(i.dataset.price);
      if (!Number.isInteger(n) || n < 0) return say("Use whole numbers for how many.");
      if (each === null) return say(`Write the price of ${i.dataset.name} as a number, such as 5,000, then open this again.`);
      lines.push({ name: i.dataset.name, n, sum: each * n });
    }
    if (!lines.length) return say("Enter how many of at least one product.");
    const total = lines.reduce((t, l) => t + l.sum, 0);
    const paid = $("billPaid").value.trim() ? kobo($("billPaid").value) : 0;
    if (paid === null) return say("Write the amount paid as a number, or leave it empty.");
    if (paid > total) return say(`The amount paid is more than the total of ${naira(total)}.`);
    const title = paid ? "Receipt" : "Invoice";
    const now = new Date(), number = now.toISOString().replace(/\D/g, "").slice(2, 14);
    const shop = $("shopName").value.trim(), phone = $("phone").value.trim(), customer = $("billName").value.trim();
    await document.fonts.load("700 40px Bricolage", "₦" + shop + customer);
    const c = el("canvas", { width: 1080, height: 620 + lines.length * 110 }), g = c.getContext("2d");
    g.fillStyle = "#ffffff"; g.fillRect(0, 0, c.width, c.height);
    const text = (t, x, y, max, size = 36, align = "left") => {
      Object.assign(g, { fillStyle: "#151826", textAlign: align, font: `700 ${size}px Bricolage, system-ui, sans-serif` });
      g.fillText(t, x, y, max);
    };
    text(shop || title, 60, 100, 960, 64);
    text(`${shop ? title : ""} ${number}`.trim(), 60, 165, 960);
    text(now.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }), 1020, 165, 400, 36, "right");
    if (customer) text(`For: ${customer}`, 60, 225, 960);
    let y = 320;
    for (const l of lines) {
      text(`${l.n} × ${l.name}`, 60, y, 650);
      text(naira(l.sum), 1020, y, 290, 36, "right");
      y += 110;
    }
    g.fillRect(60, y - 60, 960, 4);
    for (const [label, value] of [["Total", total], ["Paid", paid], ["Balance to pay", total - paid]]) {
      text(label, 60, y += 10, 600, 44);
      text(naira(value), 1020, y, 360, 44, "right");
      y += 70;
    }
    if (phone) text(`WhatsApp: ${phone}`, 60, c.height - 40, 960, 32);
    const blob = await new Promise((done) => c.toBlob(done, "image/png"));
    const file = new File([blob], `${title.toLowerCase()}-${number}.png`, { type: "image/png" });
    const url = URL.createObjectURL(file);
    const img = el("img", { src: url, alt: `${title}, total ${naira(total)}` });
    img.style.cssText = "max-width:320px;width:100%";
    $("billOut").append(img, el("div", { className: "row" },
      el("a", { href: url, download: file.name, textContent: "Download" }),
      el("button", { type: "button", textContent: "Share", onclick: () => navigator.canShare?.({ files: [file] })
        ? navigator.share({ files: [file] }).catch(() => {}) : el("a", { href: url, download: file.name }).click() })));
    say("Check it before you send it.");
  };
})();
