// Large files are uploaded once as raw bytes and then referred to by id, so requests stay small.
// Results are handed back as links. Everything here is temporary.
import { randomUUID } from "node:crypto";
import { createWriteStream, mkdirSync, readdirSync, rmSync } from "node:fs";
import { copyFile, open, readFile, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

export const LONGEST = 14_400; // seconds of video the editor works on (four hours)
export const SLOW = 6 * 3_600_000; // the longest a render may run
const MAX = Math.max(1, Number(process.env.MAX_UPLOAD_MB) || 2000) * 1e6;
export const MAX_MB = MAX / 1e6;
const QUOTA = 3 * MAX, KEEP_FOR = 2 * 3_600_000;
const DIR = resolve("data/uploads");
const files = new Map(); // id -> { owner, size, used, mime }
const writing = new Map(); // owner -> uploads in progress

const drop = (id) => { files.delete(id); rmSync(join(DIR, id), { force: true }); };

// Removes expired files, then this person's least recently used ones if they hold too much.
function prune(owner, keep) {
  for (const [id, f] of files) if (Date.now() - f.used > KEEP_FOR) drop(id);
  const theirs = [...files].filter(([, f]) => f.owner === owner).sort((a, b) => a[1].used - b[1].used);
  let total = theirs.reduce((n, [, f]) => n + f.size, 0);
  for (const [id, f] of theirs) if (total > QUOTA && id !== keep) { total -= f.size; drop(id); }
}

// Playlist files can point ffmpeg at other files on the server, so they are refused.
const playlist = (head) => /^\uFEFF?\s*(#EXTM3U|ffconcat)/.test(head.toString("utf8", 0, 64));

function find(input, owner) {
  const f = typeof input?.file === "string" && files.get(input.file);
  return f && f.owner === owner ? f : null;
}

// True for inline base64 text, or an upload that belongs to this person and is still here.
export const has = (input, owner) => (typeof input === "string" ? input.length > 0 : Boolean(find(input, owner)));
// An upload that has expired, as opposed to nothing sent at all.
export const gone = (input, owner) => typeof input?.file === "string" && !find(input, owner);

// Writes an input (inline text or upload reference) to a working file.
export async function put(dest, input, owner) {
  if (typeof input === "string") {
    const bytes = Buffer.from(input, "base64");
    if (playlist(bytes)) throw new Error("unsupported file");
    return writeFile(dest, bytes);
  }
  const f = find(input, owner);
  if (!f) throw new Error("upload expired");
  f.used = Date.now();
  await copyFile(join(DIR, input.file), dest);
}

// A finished file: a link for a signed-in person, or inline text when there is no owner (tests).
export async function output(path, owner, mime = "video/mp4") {
  if (!owner) return (await readFile(path)).toString("base64");
  const id = randomUUID();
  await copyFile(path, join(DIR, id));
  files.set(id, { owner, mime, size: (await stat(path)).size, used: Date.now() });
  prune(owner, id);
  return { mime, url: `/api/studio/file/${id}` };
}

export function storeRoutes(app) {
  // Ids are only kept in memory, so anything left from an earlier run is unreachable.
  mkdirSync(DIR, { recursive: true });
  for (const name of readdirSync(DIR)) rmSync(join(DIR, name), { force: true, recursive: true });
  setInterval(() => prune(), 600_000).unref();

  app.post("/api/studio/upload", async (req, res) => {
    if (req.get("content-type") !== "application/octet-stream") return res.status(415).json({ error: "Send the file itself." });
    const busy = writing.get(req.email) ?? 0;
    if (busy >= 3) return res.status(429).json({ error: "Wait for your other uploads to finish." });
    writing.set(req.email, busy + 1);
    const id = randomUUID(), path = join(DIR, id);
    let size = 0;
    try {
      const cap = new Transform({ transform(chunk, _, done) { done((size += chunk.length) > MAX ? new Error("too large") : null, chunk); } });
      await pipeline(req, cap, createWriteStream(path));
      const handle = await open(path), head = Buffer.alloc(64);
      await handle.read(head, 0, 64, 0);
      await handle.close();
      if (!size || playlist(head)) throw new Error("unsupported");
      files.set(id, { owner: req.email, size, used: Date.now() });
      prune(req.email, id);
      res.json({ id });
    } catch (e) {
      rmSync(path, { force: true });
      console.error("Upload failed:", e.message);
      if (size > MAX) res.status(413).json({ error: `Use a file under ${MAX / 1e6} MB.` });
      else res.status(400).json({ error: "Could not read that file." });
    } finally {
      writing.set(req.email, writing.get(req.email) - 1);
    }
  });

  // Only finished results can be read back, and only by the person who made them.
  app.get("/api/studio/file/:id", (req, res) => {
    const id = String(req.params.id), f = files.get(id);
    if (!f?.mime || f.owner !== req.email) return res.status(404).json({ error: "That result has expired. Make it again." });
    f.used = Date.now();
    res.sendFile(id, { root: DIR, headers: { "Content-Type": f.mime, "Cache-Control": "private, max-age=3600" } });
  });
}
