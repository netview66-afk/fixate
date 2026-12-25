// How much is waiting for the signed-in person. Counts only, no names or messages.
import { DatabaseSync } from "node:sqlite";
import { requireManager } from "./accounts.js";

export function noticeRoutes(app) {
  const db = new DatabaseSync("data/app.db");
  app.get("/api/notices", requireManager, (req, res) => {
    const count = (sql, ...args) => db.prepare(sql).get(...args).n;
    res.json({
      ads: count("SELECT COUNT(*) AS n FROM submissions WHERE owner = ? AND status = 'waiting'", req.email),
      videos: count("SELECT COUNT(*) AS n FROM videos WHERE owner = ? AND status = 'waiting' AND template IN (SELECT id FROM templates)", req.email),
      chats: count("SELECT COUNT(*) AS n FROM chats WHERE owner = ? AND waiting = 1", req.email),
    });
  });
}
