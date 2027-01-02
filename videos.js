// Video approval. Representatives send a video through a template link; only approved ones can be downloaded.
import { randomBytes } from "node:crypto";
import { createReadStream, createWriteStream, mkdirSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { requireManager } from "./accounts.js";

const LIMIT = 50e6;
const file = (id) => `data/videos/${id}`;

export function videoRoutes(app) {
  mkdirSync("data/videos", { recursive: true });
  const db = new DatabaseSync("data/app.db");
  db.exec(`CREATE TABLE IF NOT EXISTS templates (id TEXT PRIMARY KEY, owner TEXT, kit TEXT);
    CREATE TABLE IF NOT EXISTS videos (id TEXT PRIMARY KEY, template TEXT, owner TEXT, sender TEXT, type TEXT, status TEXT, reason TEXT)`);
  const q = (sql) => db.prepare(sql);
  const find = (id) => q("SELECT * FROM videos WHERE id = ?").get(String(id));
  const drop = (rows) => rows.forEach(({ id }) => { rmSync(file(id), { force: true }); q("DELETE FROM videos WHERE id = ?").run(id); });

  app.post("/api/templates/:id/videos", async (req, res) => {
    const template = q("SELECT id, owner FROM templates WHERE id = ?").get(String(req.params.id));
    if (!template) return res.status(404).json({ error: "This template link is not active." });
    const sender = String(req.query.from ?? "").trim().slice(0, 40);
    const type = /^video\/(mp4|webm)\b/.exec(req.get("content-type") ?? "")?.[0];
    if (!sender || !type) return res.status(400).json({ error: "Add your name and make a video first." });
    // Clear videos of links that were turned off, and all but the newest 10 decided ones.
    drop(q("SELECT id FROM videos WHERE template NOT IN (SELECT id FROM templates)").all());
    drop(q("SELECT id FROM videos WHERE template = ? AND status != 'waiting' ORDER BY rowid DESC LIMIT -1 OFFSET 10").all(template.id));
    // The row is added first, so uploads arriving together cannot pass the limit.
    if (q("SELECT COUNT(*) AS n FROM videos WHERE owner = ? AND status IN ('waiting', 'sending')").get(template.owner).n >= 10)
      return res.status(429).json({ error: "Too many videos are waiting. Ask marketing to review them." });
    const id = randomBytes(16).toString("hex");
    q("INSERT INTO videos VALUES (?, ?, ?, ?, ?, 'sending', '')").run(id, template.id, template.owner, sender, type);
    try {
      let size = 0;
      const cap = new Transform({ transform(chunk, _, done) { done((size += chunk.length) > LIMIT ? new Error("too large") : null, chunk); } });
      await pipeline(req, cap, createWriteStream(file(id)));
      q("UPDATE videos SET status = 'waiting' WHERE id = ?").run(id);
      res.json({ id });
    } catch (e) {
      console.error(e.message);
      drop([{ id }]);
      res.status(413).json({ error: "That video could not be sent. Keep it under 50 MB." });
    }
  });

  app.get("/api/videos", requireManager, (req, res) =>
    res.json({ waiting: q("SELECT id, sender FROM videos WHERE owner = ? AND status = 'waiting' ORDER BY rowid").all(req.email) }));
  app.get("/api/videos/:id", (req, res) => {
    const v = find(req.params.id);
    if (!v) return res.status(404).json({ error: "That video is no longer on the server." });
    res.json({ status: v.status, reason: v.reason });
  });
  app.post("/api/videos/:id/decision", requireManager, (req, res) => {
    const status = req.body?.approve === true ? "approved" : "rejected";
    const { changes } = q("UPDATE videos SET status = ?, reason = ? WHERE id = ? AND owner = ? AND status = 'waiting'")
      .run(status, String(req.body?.reason ?? "").slice(0, 200), String(req.params.id), req.email);
    res.status(changes ? 200 : 404).json(changes ? { status } : { error: "That video is not waiting for you." });
  });

  const send = async (res, v) => {
    res.writeHead(200, { "Content-Type": v.type, "Cache-Control": "no-store" });
    await pipeline(createReadStream(file(v.id)), res).catch((e) => console.error(e.message));
  };
  app.get("/api/videos/:id/file", (req, res) => {
    const v = find(req.params.id);
    if (v?.status !== "approved") return res.status(404).json({ error: "Not approved." });
    return send(res, v);
  });
  app.get("/api/videos/:id/review", requireManager, (req, res) => {
    const v = find(req.params.id);
    if (v?.owner !== req.email) return res.status(404).json({ error: "No such video." });
    return send(res, v);
  });
}
