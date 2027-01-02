// "Ad of the week": the owner publishes a before photo, the prompt and the real result.
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { timingSafeEqual } from "node:crypto";

mkdirSync("data", { recursive: true });
const db = new DatabaseSync("data/app.db");
db.exec("CREATE TABLE IF NOT EXISTS week (id INTEGER PRIMARY KEY, day TEXT, prompt TEXT, before BLOB, after BLOB)");

// Same rule as the other owner actions: off unless a long ADMIN_KEY is set.
export function owner(req, res, next) {
  const key = Buffer.from(process.env.ADMIN_KEY ?? ""), given = Buffer.from(req.get("x-admin-key") ?? "");
  if (key.length < 24 || given.length !== key.length || !timingSafeEqual(given, key)) return res.sendStatus(404);
  next();
}
// Only a real JPEG, sent as base64.
function jpeg(text) {
  const bytes = Buffer.from(String(text ?? ""), "base64");
  return bytes[0] === 0xff && bytes[1] === 0xd8 ? bytes : null;
}

export function weekRoutes(app) {
  app.get("/api/week", (req, res) => res.json(db.prepare("SELECT id, day, prompt FROM week ORDER BY id DESC LIMIT 7").all()));
  app.get("/api/week/:id/:which", (req, res) => {
    const { which } = req.params;
    const row = ["before", "after"].includes(which) && db.prepare("SELECT before, after FROM week WHERE id = ?").get(Number(req.params.id) || 0);
    if (!row) return res.sendStatus(404);
    res.type("image/jpeg").send(Buffer.from(row[which]));
  });
  app.post("/api/week", owner, (req, res) => {
    const prompt = String(req.body?.prompt ?? "").trim().slice(0, 300), before = jpeg(req.body?.before), after = jpeg(req.body?.after);
    if (!prompt || !before || !after) return res.status(400).json({ error: "Add a prompt, a before photo and a result." });
    db.prepare("INSERT INTO week (day, prompt, before, after) VALUES (date('now'), ?, ?, ?)").run(prompt, before, after);
    res.json({ ok: true });
  });
  app.post("/api/week/remove", owner, (req, res) => {
    db.prepare("DELETE FROM week WHERE id = ?").run(Number(req.body?.id) || 0);
    res.json({ ok: true });
  });
}
