import test from "node:test";
import assert from "node:assert/strict";
import { safe } from "../makead.js";

test("recipes from the browser are limited to free steps and uploaded files", () => {
  assert.ok(safe({ ops: [{ op: "overlay", file: "logo.png" }] }, ["logo.png"]));
  for (const bad of [{ rows: "a.csv" }, { ops: [{ op: "ai", prompt: "x" }] }, { ops: [{ op: "focus", mask: { find: "cup" } }] }, { ops: [{ op: "overlay", file: "/etc/passwd" }] },
    { brand: { logo: "../x.png" } }, { endcard: { text: "a", background: "red:s=9x9" } }]) assert.throws(() => safe(bad, ["logo.png"]));
});
