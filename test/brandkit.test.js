import { test } from "node:test";
import assert from "node:assert/strict";
await import("../public/brandkit.js");
const { parse, normalize, readable } = globalThis.brandKit;
const kit = normalize({ offers: "Holiday offer\nFree delivery this week\nFree cupcake offer" });

test("brand requests use only approved wording", () => {
  assert.deepEqual(parse("Add our logo and the holiday offer.", kit).items, [{ kind: "logo" }, { kind: "offer", text: "Holiday offer" }]);
  assert.equal(parse("add the free delivery offer", kit).items[0].text, "Free delivery this week");
  assert.match(parse("add the easter offer", kit).error, /No approved offer/);
  assert.match(parse("add the free offer", kit).error, /More than one/);
  // Anything else goes on to the AI as before.
  for (const t of ["add a logo for a coffee shop", "add our logo and a plant", "remove the logo", "add a plant"])
    assert.equal(parse(t, kit), null, t);
});

test("prices follow the kit's currency and country", () => {
  const { money } = globalThis.brandKit;
  assert.equal(money(12.5, normalize()), "$12.50");
  assert.match(money(1500, normalize({ currency: "JPY", locale: "ja-JP" })), /1,500/);
  assert.match(money(9.9, normalize({ currency: "EUR", locale: "de-DE" })), /9,90\s€/);
  assert.equal(money("", normalize()), "");
  assert.equal(normalize({ locale: "not a locale!" }).locale, "en-US");
});

test("kit files cannot bring in outside links or bad values", () => {
  const k = normalize({ logo: "https://example.com/x.png", bg: "red", font: "x", name: "a".repeat(99), extra: 1 });
  assert.equal(k.logo, "");
  assert.equal(k.bg, "#fff4e0");
  assert.equal(k.font, "Georgia");
  assert.equal(k.name.length, 30);
  assert.equal(k.extra, undefined);
  assert.equal(readable("#ffee00"), "#000000");
  assert.equal(readable("#b3261e"), "#ffffff");
});
