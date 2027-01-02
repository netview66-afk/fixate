// Tells people to book before they try to go live in a mode that only runs in a booked session.
(() => {
  const $ = (id) => document.getElementById(id);
  if (new URLSearchParams(location.search).has("booking")) return; // already inside a booking
  const get = async (url) => { const r = await fetch(url); return r.ok ? r.json() : null; };
  let modes, data;

  function show() {
    const box = $("bookFirst");
    // Styles Plus needs a booking when there is no shared server for it and booking is open.
    const needed = $("mode").value === "joy" && modes?.joy?.ready === false && data?.on;
    box.hidden = !needed;
    $("status").hidden = needed; // "not available" would contradict the notice
    Object.assign(box.style, { order: "-1", width: "100%" }); // above the Go live button
    if (!needed) return;
    const next = data.mine.filter((b) => ["booked", "live"].includes(b.status) && b.finish > Date.now()).sort((a, b) => a.start - b.start)[0];
    const link = Object.assign(document.createElement("a"), { className: "button primary" });
    let text = "You need to book a session before you can go live with Styles Plus. ";
    link.href = "book.html";
    link.textContent = "Book a session";
    if (next) {
      const now = next.ready && Date.now() >= next.start;
      text = now ? "Your booked session is ready. " : `You are booked for ${new Date(next.start).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit", day: "numeric", month: "short" })}. `;
      link.href = `studio.html?booking=${encodeURIComponent(next.id)}`;
      link.textContent = now ? "Join now" : "Set up early";
    }
    box.replaceChildren(text, link);
  }
  async function load() {
    try { [modes, data] = await Promise.all([get("/api/modes"), get("/api/bookings")]); } catch { return; }
    show();
  }
  $("mode").addEventListener("change", show);
  load();
  setInterval(() => document.visibilityState === "visible" && load(), 30_000);
})();
