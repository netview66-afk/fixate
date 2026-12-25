// Brand ads inside the editor: the saved kit plus the picture you have open, in three sizes.
(() => {
  const note = (t) => ($("note").textContent = t);
  const image = (src) => new Promise((done, fail) => { const i = new Image(); i.onload = () => done(i); i.onerror = fail; i.src = src; });
  const kit = () => brandKit.load();

  function fill() {
    const k = kit(), chosen = $("bOffer").value;
    $("bOffer").replaceChildren(...brandKit.offers(k).map((o) => new Option(o)));
    if (brandKit.offers(k).includes(chosen)) $("bOffer").value = chosen;
    $("bItem").value ||= k.item;
    $("bPrice").value ||= k.price;
    $("bMessage").value ||= k.message;
    $("bPriceLabel").textContent = `Price (${k.currency})`;
  }
  brandKit.ready.then((role) => {
    // Representatives work from the team's templates, where approval applies.
    if (role === "representative") $("brandBox").innerHTML = '<summary>Brand ads</summary><p>Use your team’s templates on the <a href="team.html">Team page</a>.</p>';
    else fill();
  });
  $("brandBox").addEventListener("toggle", () => $("bOffer") && fill());

  $("bMake")?.addEventListener("click", async () => {
    const k = kit(), item = $("bItem").value.trim(), price = $("bPrice").value, offer = $("bOffer").value, message = $("bMessage").value.trim();
    if (!item || !(Number(price) > 0) || !offer) return note("Add the product, price and offer first.");
    try {
      await brandKit.font(k);
      const logo = k.logo ? await image(k.logo) : undefined;
      // The open design is the product photo. Its own brand layers are left out, so nothing appears twice.
      const photo = layers.composite({ withoutBrand: true });
      $("bOut").replaceChildren(...brandAd.SIZES.map(([label, W, H]) => {
        const canvas = Object.assign(document.createElement("canvas"), { width: W, height: H });
        brandAd.draw(canvas, { kit: k, logo, photo, offer, item, price, message });
        canvas.setAttribute("aria-label", `${label} ad preview`);
        const button = Object.assign(document.createElement("button"), { type: "button", textContent: `Download ${label}` });
        button.onclick = () => canvas.toBlob((b) => Object.assign(document.createElement("a"), { href: URL.createObjectURL(b), download: `ad-${label}.png` }).click());
        const figure = document.createElement("figure");
        figure.append(canvas, button);
        return figure;
      }));
      note(photo ? "Three sizes made from your kit and the open picture. Free." : "Three sizes made from your kit. Open a picture first to include it.");
    } catch (e) { note(e.message || "Could not make the ads."); }
  });
})();
