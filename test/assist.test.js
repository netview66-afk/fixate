import { test } from "node:test";
import assert from "node:assert/strict";
import { checkPlan } from "../assist.js";
await import("../public/layers-core.js");

test("bad plans are rejected, picture changes stand alone", () => {
  assert.equal(checkPlan({ steps: [{ type: "shell", command: "x" }] }, false).steps.length, 0);
  assert.equal(checkPlan({ steps: [{ type: "select", effect: "blurry", target: "sky" }] }, true).steps.length, 0);
  const out = checkPlan({ steps: [{ type: "text", command: "SALE" }, { type: "edit", command: "remove the car" }] }, false);
  assert.deepEqual(out.steps.map((s) => s.type), ["edit", "text"]); // nothing is dropped
});

test("planner wording is understood by the layer commands", () => {
  const list = [{ id: "a", name: "plant", x: 1, y: 1, w: 10, toX: null, toY: null, rotation: 0 }];
  for (const c of ["make it much bigger", "move plant to the top left", "move it left by 20px", "rotate it 30 degrees", "set it opacity 50%", "flip plant", "send it to back"])
    assert.ok(globalThis.layerCore.command(c, list, "a", 100, 100), c);
});
