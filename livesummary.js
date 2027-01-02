// After the live: what happened and who to message next. Pure (no database, no network), so it is easy to test.
const naira = (kobo) => `₦${Math.round(kobo / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`;
const money = (kobo, currency) => (currency === "NGN" || !currency ? naira(kobo) : `${currency} ${Math.round(kobo / 100)}`);
const digits = (s) => String(s ?? "").replace(/\D/g, "");
const first = (name) => String(name ?? "").split(" ")[0] || "there";
const wa = (phone, text) => (digits(phone) ? `https://wa.me/${digits(phone)}?text=${encodeURIComponent(text)}` : "");

// Where a buyer came from. A seller puts a different order link on each platform, such as /b/adabags/tt.
export const PLACES = { yt: "YouTube", tw: "Twitch", fb: "Facebook", ig: "Instagram", tt: "TikTok", wa: "WhatsApp" };
export const placeName = (code) => (Object.hasOwn(PLACES, String(code)) ? PLACES[code] : "");
// Called by each file that writes or reads orders, after the table exists.
export function addSourceColumn(db) {
  const columns = db.prepare("PRAGMA table_info(orders)").all();
  if (columns.length && !columns.some((c) => c.name === "source")) db.exec("ALTER TABLE orders ADD COLUMN source TEXT DEFAULT ''");
}

/** @param {{hours:number, opened:number, asks:{name:string,text:string,reply:string}[],
 *   orders:{customer:string,phone:string,item:string,kobo:number,currency:string,paid:number}[]}} d */
export function buildSummary({ hours, opened = 0, asks = [], orders = [] }) {
  // Every press of Pay makes an order, so someone who tried twice and then paid has an unpaid twin. Do not chase them.
  const key = (o) => `${digits(o.phone) || String(o.customer).toLowerCase()}|${String(o.item).toLowerCase()}`;
  const paidKeys = new Set(orders.filter((o) => o.paid).map(key));
  const seen = new Set();
  const real = orders.filter((o) => {
    if (!o.paid && paidKeys.has(key(o))) return false;
    if (!o.paid && seen.has(key(o))) return false; // the same unpaid request twice is one request
    if (!o.paid) seen.add(key(o));
    return true;
  });
  const paid = real.filter((o) => o.paid), unpaid = real.filter((o) => !o.paid);
  // Card sales can be in other currencies, so money is added up per currency, never mixed.
  const totals = new Map();
  for (const o of paid) totals.set(o.currency || "NGN", (totals.get(o.currency || "NGN") ?? 0) + o.kobo);
  const revenue = [...totals].map(([c, k]) => money(k, c)).join(" + ") || naira(0);

  const products = new Map();
  for (const o of real) {
    const p = products.get(o.item.toLowerCase()) ?? { item: o.item, orders: 0, paid: 0, kobo: 0 };
    p.orders++;
    if (o.paid) { p.paid++; p.kobo += o.kobo; }
    products.set(o.item.toLowerCase(), p);
  }
  const sold = [...products.values()].sort((a, b) => b.paid - a.paid || b.orders - a.orders);

  const from = new Map();
  for (const o of real) {
    const f = from.get(o.source || "") ?? { place: o.source || "", orders: 0, paid: 0 };
    f.orders++;
    if (o.paid) f.paid++;
    from.set(f.place, f);
  }
  // Only worth showing when at least one order came through a platform's own link.
  const places = [...from.keys()].some(Boolean) ? [...from.values()].map((f) => ({ ...f, place: f.place || "No platform link" })).sort((a, b) => b.paid - a.paid || b.orders - a.orders) : [];

  const unanswered = asks.filter((a) => !a.reply);
  const next = [
    ...unpaid.map((o) => ({ kind: "unpaid", name: first(o.customer), item: o.item, amount: money(o.kobo, o.currency),
      link: wa(o.phone, `Hello ${first(o.customer)}, thank you for joining my live. Do you still want the ${o.item}?`) })),
    ...paid.map((o) => ({ kind: "paid", name: first(o.customer), item: o.item, amount: money(o.kobo, o.currency),
      link: wa(o.phone, `Hello ${first(o.customer)}, thank you for your order of the ${o.item}! When is a good time to arrange delivery?`) })),
  ];

  const lines = [
    `Live summary, last ${hours >= 48 ? `${Math.round(hours / 24)} days` : `${hours} hours`}`,
    `Your link was opened ${opened} times. ${asks.length} questions (${asks.length - unanswered.length} answered, ${unanswered.length} waiting). ${real.length} orders, ${paid.length} paid${paid.length ? `, ${revenue} confirmed by the payment provider` : ""}.`,
    ...(sold.length ? ["Products: " + sold.map((p) => `${p.item} (${p.orders} ordered, ${p.paid} paid)`).join(", ")] : []),
    ...(places.length ? ["Orders came from: " + places.map((p) => `${p.place} (${p.orders} ordered, ${p.paid} paid)`).join(", ")] : []),
    ...(unpaid.length ? ["Not paid yet: " + unpaid.map((o) => `${first(o.customer)} (${o.item})`).join(", ")] : []),
    ...(unanswered.length ? ["Questions waiting: " + unanswered.map((a) => `${a.name}: ${a.text}`).join(" | ")] : []),
  ];
  return {
    hours, opened,
    asks: { total: asks.length, answered: asks.length - unanswered.length, waiting: unanswered.map((a) => ({ name: a.name, text: a.text })) },
    orders: { total: real.length, paid: paid.length, unpaid: unpaid.length },
    revenue, sold, places, next, text: lines.join("\n"),
  };
}
