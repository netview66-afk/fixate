// The currency this business sells in. US dollars unless they choose another.
(() => {
  const CODES = ["USD", "EUR", "GBP", "NGN", "GHS", "KES", "ZAR", "INR", "CAD", "AUD", "BRL", "AED"];
  const kept = () => { try { return localStorage.getItem("currency"); } catch { return null; } };
  let code = CODES.includes(kept()) ? kept() : "USD";
  const format = (minor, currency = code) => new Intl.NumberFormat(undefined, { style: "currency", currency, currencyDisplay: "narrowSymbol" }).format(minor / 100);
  // A plain amount with an optional symbol or code in front. Anything else is refused, never guessed.
  const parse = (text) => {
    const m = String(text).trim().match(/^(?:[A-Z]{3}|KSh|GH₵|R\$|C\$|A\$|[$€£₦₹R]|N)?\s*((?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?)$/i);
    return m ? Math.round(Number(m[1].replace(/,/g, "")) * 100) : null;
  };
  globalThis.money = { CODES, format, parse, get code() { return code; } };
  const pick = globalThis.document?.getElementById("currency");
  if (!pick) return;
  pick.replaceChildren(...CODES.map((c) => new Option(c, c)));
  pick.value = code;
  pick.onchange = () => { code = pick.value; try { localStorage.setItem("currency", code); } catch { /* lasts until the page closes */ } };
})();
