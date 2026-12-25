// The public page where a customer talks to the character. Replies are approved answers only.
import { DatabaseSync } from "node:sqlite";
import { answer } from "./chat.js";
import { businesses, envOwner } from "./business.js";

export function talkRoutes(app, { ask } = {}) {
  const db = new DatabaseSync("data/app.db");
  const biz = businesses(db);
  let visitors = new Map(), day = "", totals = new Map();

  app.post("/api/talk", async (req, res) => {
    // Off unless the owner switches it on, because every question costs money.
    if (process.env.TALK_PAGE !== "on") return res.status(404).json({ error: "This page is not open." });
    const today = new Date().toISOString().slice(0, 10);
    if (today !== day) [day, totals, visitors] = [today, new Map(), new Map()];
    const slug = String(req.body?.b ?? "");
    const business = slug ? biz.bySlug(slug) : biz.byOwner(envOwner());
    if (slug && !business) return res.status(404).json({ error: "This page is not open." });
    const who = business?.owner ?? "";
    const ip = (process.env.RAILWAY_ENVIRONMENT_NAME && req.get("x-real-ip")) || req.ip;
    const n = (visitors.get(`${who} ${ip}`) ?? 0) + 1, total = (totals.get(who) ?? 0) + 1;
    visitors.set(`${who} ${ip}`, n);
    totals.set(who, total);
    if (n > 30 || total > 500) return res.status(429).json({ error: "That is all the questions for today. Please message us instead." });
    const { reply, handover } = await answer(business?.knowledge ?? "", String(req.body?.question ?? "").slice(0, 500), ask);
    const number = String((slug ? business.number : process.env.WHATSAPP_NUMBER) ?? "").replace(/\D/g, "");
    res.json({ reply, handover, ...(handover && number && { person: `https://wa.me/${number}` }) });
  });
}
