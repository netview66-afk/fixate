import { test } from "node:test";
import assert from "node:assert/strict";
import { checkPlan } from "../assist.js";

test("manual tools can be planned as steps, with values made safe", () => {
  const plan = (tool, value) => checkPlan({ steps: [{ type: "tool", name: "logo", tool, value }] }, true).steps[0];
  assert.deepEqual(plan("speed", 99), { type: "tool", name: "logo", tool: "speed", value: 4 });
  assert.equal(plan("transition", "zoom").value, "zoom");
  assert.equal(plan("reverse", "off").value, false);
  assert.equal(plan("transition", "explode"), undefined);
  assert.equal(plan("format disk", 1), undefined);
  assert.equal(plan("split", ""), undefined);
});
