(() => {
  const $ = (id) => document.getElementById(id);
  const query = new URLSearchParams(location.search);
  // Only our own pages, so a shared link cannot send someone elsewhere after signing in.
  const pages = ["editor.html", "studio.html", "brand.html", "video.html", "inbox.html", "chat.html", "team.html", "account.html"];
  const next = pages.includes(query.get("next")) ? query.get("next") : "editor.html";
  let create = query.has("new");
  const show = () => {
    $("title").textContent = create ? "Create your account" : "Sign in";
    $("send").textContent = create ? "Create account" : "Sign in";
    $("other").textContent = create ? "Already have an account?" : "New here?";
    $("swap").textContent = create ? "Sign in" : "Create an account";
    $("agree").hidden = !create;
    $("password").autocomplete = create ? "new-password" : "current-password";
    $("password").placeholder = create ? "8 characters or more" : "";
    $("error").textContent = "";
  };
  $("swap").onclick = () => { create = !create; show(); };
  $("form").onsubmit = async (e) => {
    e.preventDefault();
    $("error").textContent = "";
    $("send").disabled = true;
    try {
      const r = await fetch("/api/auth", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: $("email").value, password: $("password").value, accept: $("accept").checked, create }) });
      if (r.ok) return location.assign(next);
      $("error").textContent = (await r.json().catch(() => ({}))).error ?? "Something went wrong. Try again.";
    } catch { $("error").textContent = "Could not reach the server. Check your connection."; }
    $("send").disabled = false;
  };
  show();
})();

// Someone already signed in goes straight on, not to a "Create your account" form.
fetch("/api/me").then((r) => {
  const next = new URLSearchParams(location.search).get("next");
  if (r.ok) location.replace(["editor.html", "studio.html", "brand.html", "video.html", "inbox.html", "chat.html", "team.html", "account.html"].includes(next) ? next : "editor.html");
}).catch(() => {});
