// Restore a backup. Stop the app first:  node restore.js 2026-12-27
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";

export function restore(from, day) {
  const snapshot = join(from, "database", `${day}.db`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day ?? "") || !existsSync(snapshot)) {
    const days = existsSync(join(from, "database")) ? readdirSync(join(from, "database")).map((f) => f.replace(".db", "")) : [];
    throw new Error(`Choose a backup date: ${days.join(", ") || "none found"}`);
  }
  // What is there now is set aside inside data/, which also works when data/ is a mounted volume.
  const aside = join("data", `before-restore-${Date.now()}`);
  mkdirSync(aside, { recursive: true });
  for (const name of readdirSync("data").filter((n) => !n.startsWith("before-restore-"))) {
    cpSync(join("data", name), join(aside, name), { recursive: true });
    rmSync(join("data", name), { recursive: true, force: true });
  }
  cpSync(join(from, "files"), "data", { recursive: true });
  cpSync(snapshot, "data/app.db");
  return aside;
}

if (process.argv[1]?.endsWith("restore.js")) {
  try { console.log(`Restored. The previous data is in ${restore(process.env.BACKUP_DIR || "backups", process.argv[2])}`); }
  catch (e) { console.error(e.message); process.exitCode = 1; }
}
