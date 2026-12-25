// The same header on every app page: making ads first, live video and chat kept apart.
(() => {
  const here = location.pathname.split("/").pop() || "";
  const make = (tag, props) => Object.assign(document.createElement(tag), props);
  const link = ([href, text]) => {
    const a = make("a", { href, textContent: text });
    if (href === here) a.setAttribute("aria-current", "page");
    return a;
  };
  const nav = make("nav", { className: "appbar" }), other = make("details"), list = make("div"), me = make("span", { className: "me" });
  nav.setAttribute("aria-label", "Pages");
  const brand = make("a", { className: "brand", href: "./" });
  brand.append(make("i"), "Live Studio");
  list.append(...[["studio.html", "Live camera"], ["inbox.html", "WhatsApp inbox"], ["chat.html", "Chat test"], ["team.html", "Team"], ["account.html", "Account"]].map(link));
  other.append(make("summary", { textContent: "Live, chat and team" }), list);
  nav.append(brand, ...[["editor.html", "Editor"], ["sell.html", "Sell"], ["brand.html", "Brand kit"], ["video.html", "Video ads"]].map(link), other, me);

  // Who is signed in. The live camera page shows its own balance.
  if (here !== "studio.html") fetch("/api/me").then(async (r) => {
    if (!r.ok) {
      const next = here ? `?next=${encodeURIComponent(here)}` : "";
      return me.append(make("a", { className: "button primary", href: `signin.html${next}`, textContent: "Sign in" }));
    }
    const d = await r.json();
    const out = make("button", { type: "button", textContent: "Sign out" });
    out.onclick = async () => { await fetch("/api/logout", { method: "POST" }); location.href = "./"; };
    me.append(make("a", { href: "studio.html#wallet", title: d.email, textContent: d.unlimited ? "Unlimited (testing)" : `${d.credits.toLocaleString()} credits` }), out);
  }).catch(() => {});

  // Most pages have no <body> tag, so this script can run before there is one.
  if (document.body) document.body.prepend(nav);
  else addEventListener("DOMContentLoaded", () => document.body.prepend(nav));
})();
