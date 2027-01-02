// The brand kit, shared by Brand ads and the AI editor. Saved once, in this browser.
(() => {
  const DEFAULT = { name: "Sample Bakery", bg: "#fff4e0", ink: "#3b1f14", accent: "#b3261e", font: "Georgia",
    offers: "Fresh today\nFree delivery this week\nHoliday offer", contact: "Order on WhatsApp", logo: "", fontData: "",
    currency: "USD", locale: "en-US", item: "", price: "", message: "", allow: "item,price,photo", rep: "" };
  const LIMITS = { name: 30, offers: 400, contact: 50, item: 30, price: 12, message: 60 };
  const FONTS = ["system-ui", "Georgia", "Trebuchet MS", "BrandFont"];

  // A kit file is someone else's input: keep only known fields with safe values.
  function normalize(next, base = DEFAULT) {
    const kit = { ...base };
    for (const [k, max] of Object.entries(LIMITS)) if (typeof next?.[k] === "string") kit[k] = next[k].slice(0, max);
    for (const k of ["bg", "ink", "accent"]) if (/^#[0-9a-f]{6}$/i.test(next?.[k])) kit[k] = next[k];
    if (FONTS.includes(next?.font)) kit.font = next.font;
    // Only embedded files are accepted, so a kit file cannot load anything from elsewhere.
    if (typeof next?.logo === "string" && (!next.logo || next.logo.startsWith("data:image/"))) kit.logo = next.logo;
    if (typeof next?.fontData === "string" && (!next.fontData || next.fontData.startsWith("data:"))) kit.fontData = next.fontData;
    if (/^[A-Z]{3}$/.test(next?.currency)) kit.currency = next.currency;
    try { if (next?.locale) kit.locale = Intl.getCanonicalLocales(next.locale)[0]; } catch {}
    if (typeof next?.allow === "string") kit.allow = next.allow.split(",").filter((f) => PARTS.includes(f)).join(",");
    if (next?.rep === "" || next?.rep === "yes") kit.rep = next.rep;
    return kit;
  }
  const PARTS = ["item", "price", "message", "photo"];
  // Writes a price the way the kit's country does, in the kit's currency.
  const money = (value, kit) => (Number(value) > 0
    ? new Intl.NumberFormat(kit.locale, { style: "currency", currency: kit.currency }).format(Number(value)) : "");
  const rightToLeft = (kit) => /^(ar|he|fa|ur)\b/.test(kit.locale);
  const offers = (kit) => kit.offers.split("\n").map((o) => o.trim()).filter(Boolean);

  // Black or white, whichever reads better on the colour.
  function readable(hex) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? "#000000" : "#ffffff";
  }

  const words = (t) => t.toLowerCase().match(/[\p{L}\p{M}\p{N}%]+/gu) ?? [];

  // Reads "add our logo and the holiday offer". Returns null when the sentence is not only about the kit,
  // { error } when it asks for wording that is not approved, otherwise { items }.
  function parse(text, kit) {
    const m = String(text).toLowerCase().trim().replace(/[.!]+$/, "")
      .match(/^(?:please |can you )?(?:add|put|place|insert)\s+(.+)$/);
    if (!m) return null;
    const items = [];
    let error;
    for (const part of m[1].split(/\s*(?:,|\band\b|\bplus\b)\s*/).filter(Boolean)) {
      if (/^(?:our|the brand|my brand) logo$/.test(part)) items.push({ kind: "logo" });
      else if (/^(?:our )(?:order line|contact(?: line)?)$/.test(part)) items.push({ kind: "contact", text: kit.contact });
      else {
        const o = part.match(/^(?:our|the)\s+(.*?)\s*offer$/);
        if (!o) return null;
        const wanted = words(o[1]);
        const all = offers(kit);
        const exact = all.filter((a) => words(a).join(" ") === [...wanted, "offer"].join(" "));
        const hits = exact.length ? exact : all.filter((a) => wanted.every((w) => words(a).includes(w)));
        if (hits.length === 1) items.push({ kind: "offer", text: hits[0] });
        else error = `${hits.length ? "More than one approved offer matches" : "No approved offer matches"}. Name one of: ${all.join("; ") || "none yet, add them in Brand ads"}.`;
      }
    }
    if (error) return { error };
    return items.length ? { items } : null;
  }

  function load() {
    try { return normalize(JSON.parse(globalThis.localStorage.getItem("brandKit"))); } catch { return normalize(); }
  }
  // Loads the uploaded font, if the kit has one, so canvas text can use it.
  async function font(kit) {
    if (kit.font !== "BrandFont" || !kit.fontData) return;
    const bytes = Uint8Array.from(atob(kit.fontData.split(",")[1]), (c) => c.charCodeAt(0));
    document.fonts.add(await new FontFace("BrandFont", bytes).load());
  }

  // ---- the team's copy on the server, for people who are signed in ----
  let timer, role = "";
  async function fetchTeamKit() {
    // Template links carry their own kit.
    if (!globalThis.location || new URLSearchParams(location.search).get("t")) return "";
    try {
      const r = await fetch("/api/kit");
      if (!r.ok) return "";
      const data = await r.json();
      if (data.kit) localStorage.setItem("brandKit", JSON.stringify(normalize(data.kit)));
      return (role = data.role);
    } catch { return ""; } // offline or signed out: the browser's own copy is used
  }
  const ready = fetchTeamKit();
  // Saves shortly after the last change. Representatives only read.
  function push(kit, failed) {
    if (!role || role === "representative") return;
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const r = await fetch("/api/kit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kit }) }).catch(() => null);
      if (!r?.ok) failed?.("Saved in this browser only. The team copy was not updated.");
    }, 800);
  }

  globalThis.brandKit = { normalize, offers, readable, money, rightToLeft, parse, load, font, ready, push };
})();
