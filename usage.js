// Anonymous counts of editor visits that upload, edit and export. No names, files or prompts.
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";

mkdirSync("data", { recursive: true });
const db = new DatabaseSync("data/app.db");
db.exec("CREATE TABLE IF NOT EXISTS usage (day TEXT, step TEXT, n INTEGER, PRIMARY KEY (day, step))");
export const STEPS = ["visit", "upload", "edit", "export", "try"];

export function count(step) {
  if (!STEPS.includes(step)) return false;
  db.prepare("INSERT INTO usage VALUES (date('now'), ?, 1) ON CONFLICT (day, step) DO UPDATE SET n = n + 1").run(step);
  return true;
}
export function usageRoutes(app) {
  app.post("/api/count", (req, res) => res.sendStatus(count(req.body?.step) ? 204 : 400));
}
// "node usage.js" prints the last 30 days.
if (process.argv[1]?.endsWith("usage.js"))
  console.table(db.prepare("SELECT step, SUM(n) AS visits FROM usage WHERE day >= date('now', '-30 days') GROUP BY step ORDER BY visits DESC").all());
