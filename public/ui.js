// Small helpers shared by the team, inbox and chat pages.
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
async function call(path, body) {
  const r = await fetch(path, body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
    .catch(() => { throw new Error("Could not reach the server. Check your connection."); });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(r.status === 401 ? "Sign in to use this page." : data.error ?? "The server did not answer."), { status: r.status });
  return data;
}
const state = (title, text, ...actions) => el("div", { className: "state" }, el("h3", { textContent: title }), el("p", { textContent: text }), ...actions);
function failure(error, retry) {
  if (error.status === 401) return state("You are signed out", error.message,
    el("a", { className: "button primary", textContent: "Sign in", href: `signin.html?next=${location.pathname.split("/").pop()}` }));
  const box = state("This page did not load", error.message, el("button", { type: "button", textContent: "Try again", onclick: retry }));
  box.classList.add("error");
  return box;
}
