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
