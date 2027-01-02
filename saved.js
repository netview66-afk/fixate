// Editor projects kept in a person's account, so they can continue on another device.
import { randomBytes } from "node:crypto";
import { createReadStream, createWriteStream, mkdirSync, renameSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { requireUser } from "./accounts.js";

const ONE = 120e6;
const allowance = () => (Number(process.env.SAVED_MAX_MB) || 500) * 1e6;

export function savedRoutes(app) {
  mkdirSync("data/saved", { recursive: true });
  const db = new DatabaseSync("data/app.db");
  db.exec("CREATE TABLE IF NOT EXISTS saved (owner TEXT, id TEXT, name TEXT, version TEXT, size INTEGER, updated INTEGER, PRIMARY KEY (owner, id))");
  const q = (sql) => db.prepare(sql);
  if (!q("PRAGMA table_info(saved)").all().some((c) => c.name === "thumb")) db.exec("ALTER TABLE saved ADD COLUMN thumb TEXT");
  const find = (req) => q("SELECT * FROM saved WHERE owner = ? AND id = ?").get(req.email, String(req.params.id));
  const path = (row) => `data/saved/${row.version}`;

  app.get("/api/saved", requireUser, (req, res) => {
    const projects = q("SELECT id, name, version, size, updated, thumb FROM saved WHERE owner = ? ORDER BY updated DESC").all(req.email);
    res.json({ projects, used: projects.reduce((n, p) => n + p.size, 0), limit: allowance() });
  });

  app.put("/api/saved/:id", requireUser, async (req, res) => {
    const id = String(req.params.id);
    if (!/^[a-f0-9]{32}$/.test(id)) return res.status(400).json({ error: "Bad project." });
    const version = randomBytes(16).toString("hex"), temp = `data/saved/${version}`;
    let size = 0;
    try {
      const cap = new Transform({ transform(chunk, _, done) { done((size += chunk.length) > ONE ? new Error("too large") : null, chunk); } });
      await pipeline(req, cap, createWriteStream(`${temp}.part`));
    } catch (e) {
      console.error(e.message);
      rmSync(`${temp}.part`, { force: true });
      return res.status(413).json({ error: "This project is too large to save to your account." });
    }
    // Checked after the upload, with no waiting between the check and the write.
    const old = find(req);
    const refuse = (status, error) => { rmSync(`${temp}.part`, { force: true }); res.status(status).json({ error }); };
    // The sender names the copy it started from, so one device cannot silently overwrite another.
    if (old && old.version !== req.query.base) return refuse(409, "This project was changed on another device.");
    const others = q("SELECT COALESCE(SUM(size), 0) AS n FROM saved WHERE owner = ? AND id != ?").get(req.email, id).n;
    if (others + size > allowance()) return refuse(507, "Your account storage is full. Delete an old project first.");
    renameSync(`${temp}.part`, temp);
    q("INSERT OR REPLACE INTO saved (owner, id, name, version, size, updated) VALUES (?, ?, ?, ?, ?, ?)").run(req.email, id, String(req.query.name ?? "").slice(0, 60) || "Project", version, size, Date.now());
    if (old) rmSync(path(old), { force: true });
    res.json({ version });
  });

  // The picture shown in the project list, before the project itself is downloaded.
  app.post("/api/saved/:id/thumb", requireUser, (req, res) => {
    const thumb = String(req.body?.thumb ?? "");
    if (thumb.length > 150_000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(thumb)) return res.status(400).json({ error: "Bad picture." });
    q("UPDATE saved SET thumb = ? WHERE owner = ? AND id = ?").run(thumb, req.email, String(req.params.id));
    res.json({ ok: true });
  });

  app.get("/api/saved/:id", requireUser, async (req, res) => {
    const row = find(req);
    if (!row) return res.status(404).json({ error: "That project is no longer in your account." });
    res.writeHead(200, { "Content-Type": "application/octet-stream", "Cache-Control": "no-store" });
    await pipeline(createReadStream(path(row)), res).catch((e) => console.error(e.message));
  });
  app.delete("/api/saved/:id", requireUser, (req, res) => {
    const row = find(req);
    if (row) {
      rmSync(path(row), { force: true });
      q("DELETE FROM saved WHERE owner = ? AND id = ?").run(req.email, row.id);
    }
    res.json({ ok: true });
  });
}
