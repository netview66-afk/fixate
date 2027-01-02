import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

process.chdir(mkdtempSync(join(tmpdir(), "bk-"))); // never the real data
const to = mkdtempSync(join(tmpdir(), "bk-to-"));
const { backup } = await import("../backup.js");
const { restore } = await import("../restore.js");

test("lost data comes back from a backup", () => {
  mkdirSync("data/saved", { recursive: true });
  writeFileSync("data/saved/abc", "project");
  let db = new DatabaseSync("data/app.db");
  db.exec("PRAGMA journal_mode = WAL; CREATE TABLE t (v); INSERT INTO t VALUES ('kept')");
  backup(to, new Date("2026-12-27T10:00:00Z"));
  db.exec("DELETE FROM t");
  db.close();
  rmSync("data/saved/abc");
  assert.throws(() => restore(to, "2000-01-01"), /2026-12-27/);
  restore(to, "2026-12-27");
  db = new DatabaseSync("data/app.db");
  assert.equal(db.prepare("SELECT v FROM t").get().v, "kept");
  db.close();
  assert.equal(readFileSync("data/saved/abc", "utf8"), "project");
  assert.throws(() => backup("data/backups"), /outside/);
  // A file deleted long ago leaves the backup.
  rmSync("data/saved/abc");
  backup(to, new Date("2027-03-01T10:00:00Z"));
  assert.equal(existsSync(join(to, "files/saved/abc")), false);
});
