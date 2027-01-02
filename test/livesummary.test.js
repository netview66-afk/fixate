import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { buildSummary } from "../livesummary.js";

const order = (customer, phone, item, kobo, paid, currency = "NGN") => ({ customer, phone, item, kobo, paid, currency });

test("numbers, products and who to message", () => {
  const s = buildSummary({
    hours: 24, opened: 40,
    asks: [{ name: "Ada", text: "price?", reply: "₦5,000" }, { name: "Tunde", text: "do you deliver to Abuja?", reply: "" }],
    orders: [order("Ada Obi", "2348030000001", "Red bag", 500000, 1), order("Bola K", "+234 803 000 0002", "Red bag", 500000, 0), order("Chi", "", "Blue cap", 150000, 0)],
  });
  assert.deepEqual(s.orders, { total: 3, paid: 1, unpaid: 2 });
  assert.equal(s.revenue, "₦5,000");
  assert.deepEqual(s.asks, { total: 2, answered: 1, waiting: [{ name: "Tunde", text: "do you deliver to Abuja?" }] });
  assert.deepEqual(s.sold.map((p) => [p.item, p.orders, p.paid, p.kobo]), [["Red bag", 2, 1, 500000], ["Blue cap", 1, 0, 0]]);
  const bola = s.next.find((n) => n.name === "Bola");
  assert.equal(bola.kind, "unpaid");
  assert.match(bola.link, /^https:\/\/wa\.me\/2348030000002\?text=Hello%20Bola/);
  assert.equal(s.next.find((n) => n.name === "Chi").link, "", "no number, no link");
  assert.equal(s.next.find((n) => n.kind === "paid").name, "Ada");
  assert.match(s.text, /opened 40 times\. 2 questions \(1 answered, 1 waiting\)\. 3 orders, 1 paid, ₦5,000 confirmed/);
  assert.match(s.text, /Not paid yet: Bola \(Red bag\), Chi \(Blue cap\)/);
});

test("someone who tried twice and then paid is not chased, and a repeated request is one", () => {
  const s = buildSummary({ hours: 6, orders: [
    order("Ada", "2348030000001", "Red bag", 500000, 0), order("Ada", "2348030000001", "Red bag", 500000, 1),
    order("Bola", "2348030000002", "Red bag", 500000, 0), order("Bola", "2348030000002", "Red bag", 500000, 0),
  ] });
  assert.deepEqual(s.orders, { total: 2, paid: 1, unpaid: 1 });
  assert.deepEqual(s.next.filter((n) => n.kind === "unpaid").map((n) => n.name), ["Bola"]);
  assert.match(s.text, /last 6 hours/);
});

test("an empty live says so plainly, and a week reads as days", () => {
  const s = buildSummary({ hours: 168 });
  assert.deepEqual([s.orders.total, s.revenue, s.next.length, s.sold.length], [0, "₦0", 0, 0]);
  assert.match(s.text, /last 7 days/);
  assert.doesNotMatch(s.text, /Not paid yet|Questions waiting|Products/);
});

test("the summary route counts only the seller's own live, inside the time asked for", async () => {
  process.chdir(mkdtempSync(join(tmpdir(), "sum-")));
  mkdirSync("data");
  Object.assign(process.env, { PAYSTACK_SECRET_KEY: "sk_test_x" });
  await import("../accounts.js");
  const { livePayRoutes } = await import("../livepay.js");
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync("data/app.db"), now = Date.now(), old = now - 3 * 86_400_000;
  db.exec(`CREATE TABLE rooms (email TEXT, id TEXT, item TEXT, price TEXT);
    CREATE TABLE asks (id INTEGER PRIMARY KEY, room TEXT, key TEXT, name TEXT, text TEXT, reply TEXT, made INTEGER);
    CREATE TABLE link_opens (email TEXT, made INTEGER);
    CREATE TABLE orders (id INTEGER PRIMARY KEY, email TEXT, customer TEXT, phone TEXT, item TEXT, kobo INTEGER, currency TEXT, paid INTEGER DEFAULT 0, made INTEGER);
    INSERT INTO rooms VALUES ('s@x.co', 'r1', 'Red bag', '₦5k'), ('o@x.co', 'r2', 'Other', '₦1k');
    INSERT INTO link_opens VALUES ('s@x.co', ${now}), ('s@x.co', ${now}), ('s@x.co', ${old}), ('o@x.co', ${now});
    INSERT INTO asks (room, name, text, reply, made) VALUES ('r1', 'Ada', 'price?', '', ${now}), ('r1', 'Old', 'old?', '', ${old}), ('r2', 'Eve', 'mine?', '', ${now});
    INSERT INTO orders (email, customer, phone, item, kobo, currency, paid, made) VALUES
      ('s@x.co', 'Ada', '2348030000001', 'Red bag', 500000, 'NGN', 1, ${now}), ('s@x.co', 'Old', '2348030000003', 'Red bag', 500000, 'NGN', 1, ${old}),
      ('o@x.co', 'Eve', '2348030000009', 'Other', 100000, 'NGN', 1, ${now});`);
  const routes = {};
  livePayRoutes({ locals: {}, get: (p, ...f) => (routes[`GET ${p}`] = f.at(-1)), post: () => {} }, async () => Response.json({ status: true, data: {} }));
  const call = (hours) => { let out; routes["GET /api/live/summary"]({ email: "s@x.co", query: { hours } }, { json: (v) => (out = v) }); return out; };
  const day = call("24");
  assert.deepEqual([day.opened, day.asks.total, day.orders.total, day.revenue], [2, 1, 1, "₦5,000"]);
  const week = call("168");
  assert.deepEqual([week.opened, week.asks.total, week.orders.total, week.revenue], [3, 2, 2, "₦10,000"]);
  assert.equal(call("nonsense").hours, 24, "a bad period falls back to 24 hours");
  assert.equal(call("99999").hours, 168, "and a huge one is capped at a week");
});
