// Saved stream keys, encrypted with STREAM_KEY_SECRET (32+ characters). Saving is off without it.
// A key is never sent back to the browser; the page only learns that one is saved.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

export function keyStore(db, secret = process.env.STREAM_KEY_SECRET ?? "") {
  const on = secret.length >= 32;
  const master = createHash("sha256").update(secret).digest();
  db.exec("CREATE TABLE IF NOT EXISTS stream_keys (email TEXT, id TEXT, platform TEXT, url TEXT, sealed TEXT, PRIMARY KEY (email, id))");
  const q = (sql) => db.prepare(sql);
  // The owner, platform and address are bound to the key, so a changed row cannot be opened.
  const bound = (email, platform, url) => Buffer.from(JSON.stringify([email, platform, url]));

  function seal(email, platform, url, key) {
    const iv = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", master, iv).setAAD(bound(email, platform, url));
    const body = Buffer.concat([c.update(key, "utf8"), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64");
  }
  function open(email, row) {
    const b = Buffer.from(row.sealed, "base64");
    const d = createDecipheriv("aes-256-gcm", master, b.subarray(0, 12), { authTagLength: 16 }).setAAD(bound(email, row.platform, row.url));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
  }

  return {
    on,
    list: (email) => (on ? q("SELECT id, platform, url FROM stream_keys WHERE email = ? ORDER BY rowid").all(email) : []),
    // Fills in a saved key. The saved address is used too, never one sent with the request.
    resolve(email, d) {
      if (!d?.saved) return d;
      const row = on && q("SELECT * FROM stream_keys WHERE email = ? AND id = ?").get(email, String(d.saved));
      try {
        if (row) return { platform: row.platform, url: row.url, key: open(email, row) };
      } catch {}
      throw new Error("A saved stream key could not be used. Paste it again.");
    },
    // Replaces what is saved with the destinations being used now.
    save(email, list) {
      if (!on) return;
      q("DELETE FROM stream_keys WHERE email = ?").run(email);
      for (const d of list) {
        const url = d.platform === "custom" ? String(d.url).trim() : "";
        q("INSERT INTO stream_keys VALUES (?, ?, ?, ?, ?)").run(email, randomBytes(8).toString("hex"), d.platform, url, seal(email, d.platform, url, String(d.key).trim()));
      }
    },
    forget: (email) => on && q("DELETE FROM stream_keys WHERE email = ?").run(email),
  };
}
