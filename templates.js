// Ad templates kept on the server: only their owner can change them; anyone with the link can use them.
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { requireManager } from "./accounts.js"; // also creates the data folder
await import("./public/brandkit.js");

export function templateRoutes(app) {
  const db = new DatabaseSync("data/app.db");
  db.exec("CREATE TABLE IF NOT EXISTS templates (id TEXT PRIMARY KEY, owner TEXT, kit TEXT)");
  db.exec("CREATE TABLE IF NOT EXISTS submissions (id TEXT PRIMARY KEY, template TEXT, owner TEXT, sender TEXT, images TEXT, status TEXT, reason TEXT, at TEXT)");
  const q = (sql) => db.prepare(sql);
  const PICTURE = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/;

  // A representative sends the three finished sizes. No account, so size and number are capped.
  app.post("/api/templates/:id/submissions", (req, res) => {
    const template = q("SELECT id, owner FROM templates WHERE id = ?").get(String(req.params.id));
    if (!template) return res.status(404).json({ error: "This template link is not active." });
    const sender = String(req.body?.from ?? "").trim().slice(0, 40), images = req.body?.images;
    if (!sender || !Array.isArray(images) || images.length !== 3 || !images.every((i) => typeof i === "string" && PICTURE.test(i)))
      return res.status(400).json({ error: "Add your name and a finished ad." });
    if (images.join("").length > 3e6) return res.status(413).json({ error: "That ad is too large. Use a smaller photo." });
    if (q("SELECT COUNT(*) AS n FROM submissions WHERE template = ? AND status = 'waiting'").get(template.id).n >= 20)
      return res.status(429).json({ error: "Too many ads are waiting. Ask marketing to review them." });
    // Only the newest 30 decided ads are kept, so the database does not grow without end.
    q("DELETE FROM submissions WHERE template = ? AND status != 'waiting' AND rowid NOT IN (SELECT rowid FROM submissions WHERE template = ? AND status != 'waiting' ORDER BY rowid DESC LIMIT 30)").run(template.id, template.id);
    const id = randomBytes(16).toString("hex");
    q("INSERT INTO submissions VALUES (?, ?, ?, ?, ?, 'waiting', '', ?)").run(id, template.id, template.owner, sender, JSON.stringify(images), new Date().toISOString());
    res.json({ id });
  });

  app.get("/api/submissions", requireManager, (req, res) => {
    const rows = q("SELECT id, sender, images, at FROM submissions WHERE owner = ? AND status = 'waiting' ORDER BY rowid LIMIT 10").all(req.email);
    res.json({ waiting: rows.map((r) => ({ ...r, images: JSON.parse(r.images) })) });
  });

  app.post("/api/submissions/:id/decision", requireManager, (req, res) => {
    const status = req.body?.approve === true ? "approved" : "rejected";
    const reason = String(req.body?.reason ?? "").slice(0, 200);
    const { changes } = q("UPDATE submissions SET status = ?, reason = ? WHERE id = ? AND owner = ? AND status = 'waiting'")
      .run(status, reason, String(req.params.id), req.email);
    res.status(changes ? 200 : 404).json(changes ? { status } : { error: "That ad is not waiting for you." });
  });

  // The representative's receipt. Pictures come back only once approved.
  app.get("/api/submissions/:id", (req, res) => {
    const row = q("SELECT status, reason, images FROM submissions WHERE id = ?").get(String(req.params.id));
    if (!row) return res.status(404).json({ error: "That ad is no longer on the server." });
    res.set("Cache-Control", "no-store").json({ status: row.status, reason: row.reason, ...(row.status === "approved" && { images: JSON.parse(row.images) }) });
  });

  app.post("/api/templates", requireManager, (req, res) => {
    const id = String(req.body?.id ?? "");
    const kit = JSON.stringify({ ...globalThis.brandKit.normalize(req.body?.kit), rep: "yes" });
    if (kit.length > 3e6) return res.status(413).json({ error: "Use a smaller logo or font file." });
    if (id && q("UPDATE templates SET kit = ? WHERE id = ? AND owner = ?").run(kit, id, req.email).changes) return res.json({ id });
    if (q("SELECT COUNT(*) AS n FROM templates WHERE owner = ?").get(req.email).n >= 20)
      return res.status(409).json({ error: "You have 20 templates. Turn one off first." });
    const fresh = randomBytes(16).toString("hex");
    q("INSERT INTO templates VALUES (?, ?, ?)").run(fresh, req.email, kit);
    res.json({ id: fresh });
  });

  // No sign-in: the long random link is the permission, so representatives need no account.
  app.get("/api/templates/:id", (req, res) => {
    const row = q("SELECT kit FROM templates WHERE id = ?").get(String(req.params.id));
    if (!row) return res.status(404).json({ error: "This template link is not active." });
    res.set("Cache-Control", "no-store").json({ kit: JSON.parse(row.kit) });
  });

  app.delete("/api/templates/:id", requireManager, (req, res) => {
    const { changes } = q("DELETE FROM templates WHERE id = ? AND owner = ?").run(String(req.params.id), req.email);
    if (changes) q("DELETE FROM submissions WHERE template = ?").run(String(req.params.id));
    res.status(changes ? 200 : 404).json(changes ? { ok: true } : { error: "No such template." });
  });
}
