// The same header on every app page: making ads first, live video and chat kept apart.
(() => {
  const here = location.pathname.split("/").pop() || "";
  const make = (tag, props) => Object.assign(document.createElement(tag), props);
  const link = ([href, text]) => {
    const a = make("a", { href, textContent: text });
    if (href === here) a.setAttribute("aria-current", "page");
    return a;
  };
  const nav = make("nav", { className: "appbar" }), me = make("span", { className: "me" });
  nav.setAttribute("aria-label", "Pages");
  const brand = make("a", { className: "brand", href: "./" });
  brand.append(make("i"), "Live Studio");
  const menu = (title, pages) => {
    const box = make("details"), list = make("div");
    list.append(...pages.map(link));
    box.append(make("summary", { textContent: title }), list);
    return box;
  };
  nav.append(brand,
    menu("Create", [["editor.html", "Photo and video editor"], ["generate.html", "Three ads from a photo"], ["video.html", "Video ads"], ["long.html", "Long videos"]]),
    link(["sell.html", "Sell"]),
    link(["projects.html", "Projects"]),
    link(["brand.html", "Brand"]),
    menu("More", [["studio.html", "Live camera"], ["finish.html", "Sizes, print, retouch"], ["book.html", "Book live time"], ["approvals.html", "Approvals"], ["inbox.html", "WhatsApp inbox"], ["chat.html", "Chat test"], ["team.html", "Team"], ["account.html", "Account"]]), me);

  // On a phone everything but the name and sign-in folds behind one button.
  const fold = make("button", { type: "button", className: "menuBtn", textContent: "Menu" });
  fold.setAttribute("aria-expanded", "false");
  fold.onclick = () => fold.setAttribute("aria-expanded", String(nav.classList.toggle("open")));
  nav.insertBefore(fold, me);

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

  // In the editor, "Projects" beside Create is the saved-work list itself, so it takes no room in the editor.
  const place = () => {
    document.body.prepend(nav);
    const shelf = document.getElementById("myProjects");
    if (!shelf) return;
    nav.querySelector('a[href="projects.html"]').replaceWith(shelf);
    shelf.querySelector("summary").textContent = "Projects";
    const remove = document.getElementById("removeFile");
    // "+ New project" replaces "Remove this file". The old button stays hidden because other parts read it.
    const start = make("button", { type: "button", textContent: "+ New project", onclick: () => document.querySelector(".newProject").click() });
    const panel = make("div", { className: "shelfPanel" });
    panel.append(start, make("a", { href: "projects.html", textContent: "Open all projects in full view" }), ...[...shelf.children].filter((c) => c.tagName !== "SUMMARY"));
    shelf.append(panel, remove);
    remove.classList.add("retired"); // not shown, but its hidden state still says whether a file is open
    addEventListener("click", (e) => { if (!shelf.contains(e.target) && e.target.isConnected) shelf.open = false; });
  };

  // Most pages have no <body> tag, so this script can run before there is one.
  if (document.readyState !== "loading") place();
  else addEventListener("DOMContentLoaded", place);
})();
