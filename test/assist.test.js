import { test } from "node:test";
import assert from "node:assert/strict";
import { checkPlan, checkLines } from "../assist.js";

test("ad lines need all four parts and are kept short", () => {
  assert.equal(checkLines({ hook: "Hi" }), null);
  assert.equal(checkLines({ hook: "a".repeat(90), problem: "b", solution: "c", next: "d" })[0].length, 40);
});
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

test("a finished-ad request is one step", async () => {
  const { checkPlan } = await import("../assist.js");
  const out = checkPlan({ steps: [{ type: "edit", command: "x" }, { type: "ad", command: "square ad with price N5" }] }, false);
  assert.deepEqual(out.steps, [{ type: "ad", command: "square ad with price N5" }]);
});

test("picture changes become one edit, so they are charged once", () => {
  const steps = (...list) => checkPlan({ steps: list }, false).steps;
  const edit = (command) => ({ type: "edit", command });
  const add = { type: "add", command: "add a campfire" };
  assert.deepEqual(steps(edit("make it night."), add, edit("add stars"), { type: "text", command: "SALE" }),
    [edit("make it night. add a campfire. add stars"), { type: "text", command: "SALE" }]);
  // An object that is moved or animated afterwards stays its own layer.
  assert.equal(steps(edit("make it night"), add, { type: "layer", command: "make it bigger" }).length, 3);
  assert.deepEqual(steps(add), [add]);
});

test("a chat answer comes back whole, with no steps", () => {
  const long = "I made it night and kept the fox as it was. ".repeat(7).trim();
  assert.deepEqual(checkPlan({ steps: [], question: long }), { steps: [], question: long });
});
