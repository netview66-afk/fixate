// Teams: an owner invites people as marketing or representative. Nobody joins without accepting.
import { DatabaseSync } from "node:sqlite";
import { requireUser, isVerified, teamOf } from "./accounts.js";

const ROLES = ["marketing", "representative"];

export function teamRoutes(app) {
  const db = new DatabaseSync("data/app.db");
  db.exec("CREATE TABLE IF NOT EXISTS templates (id TEXT PRIMARY KEY, owner TEXT, kit TEXT)");
  const q = (sql) => db.prepare(sql);
  const clean = (e) => String(e ?? "").trim().toLowerCase();
  const no = (res, error, status = 400) => res.status(status).json({ error });

  app.get("/api/team", requireUser, (req, res) => {
    const { owner, role } = teamOf(req.email);
    res.json({
      owner, role, verified: isVerified(req.email),
      invites: q("SELECT owner, role FROM members WHERE email = ? AND accepted = 0").all(req.email),
      members: role === "owner" ? q("SELECT email, role, accepted FROM members WHERE owner = ? ORDER BY email").all(owner) : [],
      templates: q("SELECT id, kit FROM templates WHERE owner = ?").all(owner).map((t) => ({ id: t.id, name: JSON.parse(t.kit).name })),
    });
  });

  app.post("/api/team/invite", requireUser, (req, res) => {
    const email = clean(req.body?.email), role = req.body?.role;
    if (teamOf(req.email).role !== "owner") return no(res, "Only the owner can invite people.", 403);
    if (!isVerified(req.email)) return no(res, "Verify your email first.", 403);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email === req.email || !ROLES.includes(role)) return no(res, "Enter another person’s email and a role.");
    if (q("SELECT COUNT(*) AS n FROM members WHERE owner = ?").get(req.email).n >= 100) return no(res, "A team can have up to 100 people.");
    q("INSERT INTO members VALUES (?, ?, ?, 0) ON CONFLICT(owner, email) DO UPDATE SET role = excluded.role").run(req.email, email, role);
    res.json({ message: "Invited. Ask them to create an account, verify their email and open the Team page." });
  });

  app.post("/api/team/accept", requireUser, (req, res) => {
    const owner = clean(req.body?.owner);
    if (!isVerified(req.email)) return no(res, "Verify your email first.", 403);
    if (teamOf(req.email).owner !== req.email) return no(res, "Leave your current team first.", 409);
    if (q("SELECT 1 FROM members WHERE owner = ?").get(req.email)) return no(res, "You have your own team. Remove its members first.", 409);
    if (!q("UPDATE members SET accepted = 1 WHERE owner = ? AND email = ?").run(owner, req.email).changes) return no(res, "That invitation is gone.", 404);
    res.json({ message: "You joined the team." });
  });

  // The owner removes someone, or a person leaves or declines.
  app.post("/api/team/remove", requireUser, (req, res) => {
    const email = clean(req.body?.email || req.email), owner = clean(req.body?.owner || req.email);
    if (req.email !== owner && req.email !== email) return no(res, "You cannot remove that person.", 403);
    q("DELETE FROM members WHERE owner = ? AND email = ?").run(owner, email);
    res.json({ message: "Removed." });
  });
}
