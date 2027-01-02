import test from "node:test";
import assert from "node:assert/strict";

test("AI voice is priced the same way as styles/joy, off until VOICE_POD_USD_HOUR is set", async () => {
  const saved = { MARGIN: process.env.MARGIN, UTILIZATION: process.env.UTILIZATION, PAYMENT_FEE: process.env.PAYMENT_FEE,
    USD_PER_CREDIT: process.env.USD_PER_CREDIT, VOICE_POD_USD_HOUR: process.env.VOICE_POD_USD_HOUR };
  try {
    process.env.MARGIN = "0.4";
    process.env.UTILIZATION = "0.25";
    process.env.PAYMENT_FEE = "0.03";
    process.env.USD_PER_CREDIT = "0.01";
    delete process.env.VOICE_POD_USD_HOUR;
    const { rates, cost } = await import(`../pricing.js?${Math.random()}`);
    assert.equal(rates().voice, 0, "no pod cost set means no price, not a crash");
    assert.equal(cost("voice", 300), 0);

    process.env.VOICE_POD_USD_HOUR = "2";
    const { rates: rates2, cost: cost2 } = await import(`../pricing.js?${Math.random()}`);
    assert.ok(rates2().voice > 0, "a per-minute credit rate once the pod cost is set");
    assert.ok(cost2("voice", 300) > 0, "a 5-minute session has a real credit cost");
  } finally {
    for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
});
