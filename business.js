// Each business has its own answers, WhatsApp number, chats and talk page.
import { randomBytes } from "node:crypto";

export const LIMIT = 20_000; // characters of approved answers, the same everywhere
export const envOwner = () => process.env.WHATSAPP_OWNER?.trim().toLowerCase() ?? "";

export function businesses(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS businesses (owner TEXT PRIMARY KEY, slug TEXT UNIQUE, phone_id TEXT UNIQUE, token TEXT, number TEXT, knowledge TEXT DEFAULT '');
    CREATE TABLE IF NOT EXISTS chats (owner TEXT, phone TEXT, waiting INTEGER DEFAULT 0, last_in INTEGER, alerted INTEGER DEFAULT 0, PRIMARY KEY (owner, phone));
    CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY, wamid TEXT UNIQUE, owner TEXT, phone TEXT, who TEXT, text TEXT, at INTEGER)`);
  const q = (sql) => db.prepare(sql);
  const has = (table) => q("SELECT 1 FROM sqlite_master WHERE name = ?").get(table);
  const create = (owner) => q("INSERT OR IGNORE INTO businesses (owner, slug) VALUES (?, ?)").run(owner, randomBytes(8).toString("hex")).changes;
  const owner = envOwner();
  // The business set in .env carries over with its old answers and chats, once.
  if (owner && create(owner)) {
    if (has("wa_knowledge")) q("UPDATE businesses SET knowledge = COALESCE((SELECT text FROM wa_knowledge WHERE id = 1), '') WHERE owner = ?").run(owner);
    if (has("wa_chats")) q("INSERT OR IGNORE INTO chats (owner, phone, waiting, last_in) SELECT ?, phone, waiting, last_in FROM wa_chats").run(owner);
    if (has("wa_messages")) q("INSERT OR IGNORE INTO messages (wamid, owner, phone, who, text, at) SELECT wamid, ?, phone, who, text, at FROM wa_messages").run(owner);
  }
  const withEnv = (b) => b && (b.owner === envOwner()
    ? { ...b, phone_id: process.env.WHATSAPP_PHONE_ID, token: process.env.WHATSAPP_TOKEN, number: process.env.WHATSAPP_NUMBER }
    : b);
  const one = (column, value) => withEnv(q(`SELECT * FROM businesses WHERE ${column} = ?`).get(value));
  return {
    create,
    byOwner: (o) => one("owner", o),
    bySlug: (s) => one("slug", s),
    byPhoneId: (id) => (envOwner() && id === process.env.WHATSAPP_PHONE_ID ? one("owner", envOwner()) : one("phone_id", id)),
  };
}
