// One brand kit per business, so the whole team sees the same one on any device.
import { DatabaseSync } from "node:sqlite";
import { requireUser, requireManager, teamOf } from "./accounts.js";
await import("./public/brandkit.js");

export function kitRoutes(app) {
  const db = new DatabaseSync("data/app.db");
  db.exec("CREATE TABLE IF NOT EXISTS kits (owner TEXT PRIMARY KEY, kit TEXT)");
  const q = (sql) => db.prepare(sql);

  app.get("/api/kit", requireUser, (req, res) => {
    const { owner, role } = teamOf(req.email);
    const row = q("SELECT kit FROM kits WHERE owner = ?").get(owner);
    res.set("Cache-Control", "no-store").json({ role, kit: row ? JSON.parse(row.kit) : null });
  });
  app.post("/api/kit", requireManager, (req, res) => {
    const kit = JSON.stringify({ ...globalThis.brandKit.normalize(req.body?.kit), rep: "" });
    if (kit.length > 3e6) return res.status(413).json({ error: "Use a smaller logo or font file." });
    q("INSERT INTO kits VALUES (?, ?) ON CONFLICT(owner) DO UPDATE SET kit = excluded.kit").run(req.email, kit);
    res.json({ ok: true });
  });
}
