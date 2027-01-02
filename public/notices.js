// Shows what is waiting, and can raise a browser alert while a page is open.
(() => {
  if (new URLSearchParams(location.search).get("t")) return; // representatives have no account
  const bar = document.createElement("p"), ask = document.createElement("button");
  bar.setAttribute("role", "status");
  Object.assign(ask, { type: "button", textContent: "Turn on alerts", hidden: true });
  ask.onclick = async () => { await Notification.requestPermission(); ask.hidden = true; };
  document.body.prepend(bar, ask);
  let before;
  async function look() {
    const r = await fetch("/api/notices").catch(() => null);
    if (!r?.ok) return;
    const { ads, videos, chats } = await r.json();
    const parts = [[ads, "ad", "approvals.html"], [videos, "video", "approvals.html"], [chats, "chat", "inbox.html"]].filter(([n]) => n);
    bar.replaceChildren(...parts.map(([n, what, href]) => Object.assign(document.createElement("a"),
      { href, textContent: `${n} ${what}${n > 1 ? "s" : ""} waiting`, style: "margin-inline-end:1rem" })));
    ask.hidden = !window.Notification || Notification.permission !== "default";
    const total = ads + videos + chats;
    // Some phones only allow alerts from an installed app, so a failure here is ignored.
    if (total > before && window.Notification?.permission === "granted")
      try { new Notification("Something new is waiting for you"); } catch {}
    before = total;
  }
  look();
  setInterval(look, 30_000);
})();
