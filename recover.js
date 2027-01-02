// Keeps finished AI results for a day, so a dropped connection never loses something the person paid for.
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const folder = (email) => join("data", "recovery", createHash("sha256").update(email).digest("hex").slice(0, 32));
const NAME = /^\d{13}\.(png|jpeg|webp|mp4)$/;
// Newest first; anything older than a day, or beyond the newest ten, is deleted.
function files(dir) {
  let names = [];
  try { names = readdirSync(dir).filter((n) => NAME.test(n)).sort().reverse(); } catch { return []; }
  return names.filter((n, i) => {
    const keep = i < 10 && Date.now() - parseInt(n, 10) < 86_400_000;
    if (!keep) rmSync(join(dir, n), { force: true });
    return keep;
  });
}

export function recoverRoutes(app) {
  // Runs after sign-in. Saves the result even when the person's connection has already gone.
  app.use(["/api/studio/edit", "/api/studio/create", "/api/studio/advideo"], (req, res, next) => {
    const send = res.json.bind(res);
    res.json = (body) => {
      const ext = /^(?:image\/(png|jpeg|webp)|video\/(mp4))$/.exec(body?.mime ?? "");
      if (res.statusCode < 400 && body?.data && ext) try {
        const dir = folder(req.email);
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, `${Date.now()}.${ext[1] ?? ext[2]}`), Buffer.from(body.data, "base64"));
        files(dir);
      } catch (e) { console.error("Could not keep a result:", e.message); }
      return send(body);
    };
    next();
  });
  app.get("/api/studio/recent", (req, res) => res.json({ files: files(folder(req.email)) }));
  app.get("/api/studio/recent/:name", (req, res) => {
    const { name } = req.params;
    if (!files(folder(req.email)).includes(name)) return res.sendStatus(404);
    res.download(resolve(folder(req.email), name), `result-${name}`, { dotfiles: "allow" });
  });
}
