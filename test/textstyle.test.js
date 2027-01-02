import { test } from "node:test";
import assert from "node:assert/strict";
await import("../public/textstyle.js");
const { parse } = globalThis.textStyle;

test("typed text styles are understood, and other requests are left alone", () => {
  assert.equal(parse("make the text sale style").font, "Anton");
  assert.deepEqual(parse("gradient from red to yellow"), { color: "#e0162b", color2: "#ffe600" });
  assert.equal(parse("add a white outline").outlineColor, "#ffffff");
  assert.equal(parse("use bebas neue font").font, "Bebas Neue");
  for (const other of ["remove the car", "add the words Gradient Sale", "add our logo", "move the text up"]) assert.equal(parse(other), null, other);
});

test("a text colour request names its layer and colour", () => {
  const { tint } = globalThis.textStyle;
  for (const said of ["change the color of text layer 'pay' to red", "make pay red", "change pay text colour to red", "Please turn the word pay red."])
    assert.equal(tint(said)?.color, "#e0162b", said);
  assert.equal(tint("set the color of pay to #00ff00").color, "#00ff00");
  assert.equal(tint("remove the car"), null);
});
