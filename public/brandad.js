// The brand ad layout, shared by the brand kit page and the AI editor so they always match.
(() => {
  const SIZES = [["square", 1080, 1080], ["story", 1080, 1920], ["landscape", 1920, 1080]];

  function draw(canvas, { kit, logo, photo, offer, item, price, message }) {
    const c = canvas.getContext("2d"), { width: W, height: H } = canvas, wide = W > H, pad = 60;
    // Text shrinks to fit its width, so a long name never runs off the ad.
    const words = (text, x, y, width, size, bold = true) => {
      do c.font = `${bold ? "bold " : ""}${size}px "${kit.font}", sans-serif`; while (c.measureText(text).width > width && (size -= 2) > 12);
      c.fillText(text, x, y);
    };
    // Draws a picture inside a box without stretching it.
    const fit = (img, x, y, w, h) => {
      const k = Math.min(w / img.width, h / img.height);
      c.drawImage(img, x + (w - img.width * k) / 2, y + (h - img.height * k) / 2, img.width * k, img.height * k);
    };
    c.fillStyle = kit.bg; c.fillRect(0, 0, W, H);
    c.textAlign = "center"; c.textBaseline = "middle";
    c.direction = brandKit.rightToLeft(kit) ? "rtl" : "ltr";
    // Story ads keep clear of the top and bottom, where apps place their own buttons.
    const top = H > W ? 200 : pad, bottom = H - (H > W ? 260 : pad);
    const tx = wide ? W * 0.75 : W / 2, tw = wide ? W / 2 - pad * 2 : W - pad * 2;
    if (logo) fit(logo, tx - 110, top, 220, 130);
    c.fillStyle = kit.ink; words(kit.name, tx, top + 180, tw, 60);
    const photoTop = wide ? pad : top + 240, photoHigh = wide ? H - pad * 2 : bottom - (message ? 450 : 380) - photoTop;
    if (photo) fit(photo, pad, photoTop, wide ? W / 2 - pad : W - pad * 2, photoHigh);
    const base = bottom - 340;
    c.fillStyle = kit.ink; words(message, tx, base - 40, tw, 40, false);
    c.fillStyle = kit.accent; c.fillRect(tx - tw / 2, base, tw, 100);
    c.fillStyle = brandKit.readable(kit.accent); words(offer, tx, base + 50, tw - 40, 54);
    c.fillStyle = kit.ink;
    words(item, tx, base + 160, tw, 64);
    words(brandKit.money(price, kit), tx, base + 250, tw, 100);
    words(kit.contact, tx, base + 330, tw, 38, false);
  }
  globalThis.brandAd = { SIZES, draw };
})();
