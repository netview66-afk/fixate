// Shared editor projects. Saving makes a new copy with its own link, so nobody overwrites a teammate.
import { randomBytes } from "node:crypto";
import { createReadStream, createWriteStream, mkdirSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { requireUser } from "./accounts.js";

const LIMIT = 30e6, KEEP = 10;
const file = (id) => `data/projects/${id}`;

export function projectRoutes(app) {
  mkdirSync("data/projects", { recursive: true });
  const db = new DatabaseSync("data/app.db");
  db.exec("CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, owner TEXT)");
  const q = (sql) => db.prepare(sql);

  app.post("/api/projects", requireUser, async (req, res) => {
    const id = randomBytes(16).toString("hex");
    try {
      let size = 0;
      const cap = new Transform({ transform(chunk, _, done) { done((size += chunk.length) > LIMIT ? new Error("too large") : null, chunk); } });
      await pipeline(req, cap, createWriteStream(file(id)));
    } catch (e) {
      console.error(e.message);
      rmSync(file(id), { force: true });
      return res.status(413).json({ error: "This project is too large to share. The limit is 30 MB." });
    }
    q("INSERT INTO projects VALUES (?, ?)").run(id, req.email);
    for (const old of q("SELECT id FROM projects WHERE owner = ? ORDER BY rowid DESC LIMIT -1 OFFSET ?").all(req.email, KEEP)) {
      rmSync(file(old.id), { force: true });
      q("DELETE FROM projects WHERE id = ?").run(old.id);
    }
    res.json({ id });
  });

  // A teammate needs their own account as well as the link.
  app.get("/api/projects/:id", requireUser, async (req, res) => {
    const row = q("SELECT id FROM projects WHERE id = ?").get(String(req.params.id));
    if (!row) return res.status(404).json({ error: "That shared project is no longer on the server." });
    res.writeHead(200, { "Content-Type": "application/octet-stream", "Cache-Control": "no-store" });
    await pipeline(createReadStream(file(row.id)), res).catch((e) => console.error(e.message));
  });
}
