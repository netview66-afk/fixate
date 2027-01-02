// Ad ideas: the owner publishes a photo or short video with who it suits, why it works and a prompt.
import { DatabaseSync } from "node:sqlite";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { resolve, join } from "node:path";
import express from "express";
import { owner } from "./week.js";

const DIR = resolve("data/ideas");
mkdirSync(DIR, { recursive: true });
const db = new DatabaseSync("data/app.db");
db.exec("CREATE TABLE IF NOT EXISTS ideas (id INTEGER PRIMARY KEY, title TEXT, kind TEXT, why TEXT, prompt TEXT, file TEXT)");
const KINDS = ["Food", "Fashion", "Salon", "Phones", "Other"];
// The first bytes say what a file really is.
const extension = (b) => (b[0] === 0xff && b[1] === 0xd8 ? "jpg" : b.toString("latin1", 4, 8) === "ftyp" ? "mp4" : b.readUInt32BE(0) === 0x1a45dfa3 ? "webm" : null);

export function ideaRoutes(app) {
  app.get("/api/ideas", (req, res) => res.json(db.prepare("SELECT id, title, kind, why, prompt, file FROM ideas ORDER BY id DESC LIMIT 100").all()));
  app.get("/api/ideas/:id/media", (req, res) => {
    const row = db.prepare("SELECT file FROM ideas WHERE id = ?").get(Number(req.params.id) || 0);
    if (!row) return res.sendStatus(404);
    res.sendFile(join(DIR, row.file)); // supports the partial requests phones use for video
  });
  app.post("/api/ideas", owner, express.raw({ type: ["image/jpeg", "video/mp4", "video/webm"], limit: "8mb" }), (req, res) => {
    const [title, why, prompt] = ["title", "why", "prompt"].map((k) => String(req.query[k] ?? "").trim().slice(0, 300));
    const ext = Buffer.isBuffer(req.body) && req.body.length > 8 ? extension(req.body) : null;
    if (!title || !why || !prompt || !KINDS.includes(req.query.kind) || !ext) return res.status(400).json({ error: "Fill in every box and add a JPG, MP4 or WebM." });
    const { lastInsertRowid: id } = db.prepare("INSERT INTO ideas (title, kind, why, prompt) VALUES (?, ?, ?, ?)").run(title, req.query.kind, why, prompt);
    writeFileSync(join(DIR, `${id}.${ext}`), req.body);
    db.prepare("UPDATE ideas SET file = ? WHERE id = ?").run(`${id}.${ext}`, id);
    res.json({ ok: true });
  });
  app.post("/api/ideas/remove", owner, (req, res) => {
    const row = db.prepare("SELECT file FROM ideas WHERE id = ?").get(Number(req.body?.id) || 0);
    if (row) rmSync(join(DIR, row.file), { force: true });
    db.prepare("DELETE FROM ideas WHERE id = ?").run(Number(req.body?.id) || 0);
    res.json({ ok: true });
  });
}
