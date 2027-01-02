// Daily backups of data/: a snapshot of the database for each day, plus a copy of the stored files.
import { cpSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, utimesSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";

const KEEP_DAYS = 7, KEEP_FILES_DAYS = 30;
// Long videos are temporary and large; the database is snapshotted separately.
const skip = (name) => name === "long" || name === "recovery" || name.startsWith("before-restore-") || name.startsWith("app.db") || name.endsWith(".part");

const files = (dir, under = "") => (existsSync(join(dir, under)) ? readdirSync(join(dir, under), { withFileTypes: true }) : [])
  .flatMap((e) => (skip(e.name) ? [] : e.isDirectory() ? files(dir, join(under, e.name)) : e.isFile() ? [join(under, e.name)] : []));

export function backup(to, now = new Date()) {
  if (resolve(to) === resolve("data") || resolve(to).startsWith(resolve("data") + sep)) throw new Error("BACKUP_DIR must be outside the data folder.");
  const mirror = join(to, "files"), days = join(to, "database");
  mkdirSync(mirror, { recursive: true });
  mkdirSync(days, { recursive: true });

  // The database goes first. VACUUM INTO gives a consistent copy while the app is running.
  const snapshot = join(days, `${now.toISOString().slice(0, 10)}.db`);
  rmSync(`${snapshot}.part`, { force: true });
  const db = new DatabaseSync("data/app.db");
  try { db.prepare("VACUUM INTO ?").run(`${snapshot}.part`); } finally { db.close(); }
  renameSync(`${snapshot}.part`, snapshot);

  for (const name of files("data")) {
    const from = join("data", name), copy = join(mirror, name);
    try {
      if (!existsSync(copy) || statSync(copy).size !== statSync(from).size) cpSync(from, copy);
      utimesSync(copy, now, now); // marks when the original was last seen
    } catch (e) { if (e.code !== "ENOENT") throw e; } // deleted while we were copying
  }
  // A file deleted from the app stays in the backup for 30 days.
  for (const name of files(mirror)) {
    if (now - statSync(join(mirror, name)).mtimeMs > KEEP_FILES_DAYS * 86_400_000) rmSync(join(mirror, name), { force: true });
  }
  for (const old of readdirSync(days).filter((f) => f.endsWith(".db")).sort().slice(0, -KEEP_DAYS)) rmSync(join(days, old));
  return snapshot;
}

export function startBackups() {
  const to = process.env.BACKUP_DIR;
  if (!to) return console.warn("Backups are off. Set BACKUP_DIR to turn them on.");
  const run = () => {
    try { console.log(`Backed up: ${backup(to)}`); } catch (e) { console.error(`BACKUP FAILED: ${e.message}`); }
  };
  setTimeout(run, 10_000).unref();
  setInterval(run, 86_400_000).unref();
}
