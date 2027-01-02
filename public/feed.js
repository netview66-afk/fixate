// The creator's private comment feed. Nothing here is on the picture until a comment is clicked.
// Twitch chat is read in the browser with Twitch's anonymous, read-only chat login (no account or key).
(() => {
  const $ = (id) => document.getElementById(id);
  const list = $("feedList");
  let ws, channel, retry, shown; // shown: the feed row now on the picture
  const note = (text) => ($("feedNote").textContent = text);

  // One IRC line with tags -> { tags, user, command, text }
  function parse(line) {
    const m = line.match(/^(?:@(\S+) )?(?::([^ !]+)\S* )?([A-Z0-9]+)(?: [^:]*)?(?::(.*))?$/);
    if (!m) return {};
    const tags = Object.fromEntries((m[1] ?? "").split(";").map((t) => t.split("=")));
    return { tags, user: m[2], command: m[3], text: m[4] ?? "" };
  }

  // The product pinned under "Scenes and overlays": what "Answer" puts on the picture.
  function answerText() {
    const item = $("ov_item").value.trim(), price = $("ov_price").value.trim(), link = $("ov_link").value.trim();
    if (!item) return null;
    return { item, price, link, text: `${item}${price ? ` ${price}` : ""}${link ? ` · Order: ${link}` : ""}`.slice(0, 140) };
  }

  // One tap: this comment's answer (the pinned product, its price and the order link) goes on the picture,
  // and a question from your page gets the same answer there, unless it already has a reply.
  function answer(item, name, platform, id) {
    const a = answerText();
    if (!a) return note("Pin a product first: type “pin Red bag for ₦5,000” under Scenes and overlays.");
    $("commentName").value = `Answer for ${name}`.slice(0, 40);
    $("commentFrom").value = platform;
    $("commentText").value = a.text;
    $("commentShow").click();
    shown = item;
    if (platform === "Your page" && /^a\d+$/.test(id)) {
      fetch("/api/live/reply", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: Number(id.slice(1)), reply: `${a.item}${a.price ? `: ${a.price}` : ""}. Tap the order button on this page.`, onlyIfEmpty: true }),
      }).catch(() => {});
    }
    note(`Answer for ${name} is on your picture. Press Hide under “Show a comment” to remove it.`);
  }

  function add(platform, name, text, id, user) {
    // One row: the comment itself (shows it) and an Answer button beside it (shows the product).
    const item = document.createElement("div");
    item.className = "feedRow";
    Object.assign(item.dataset, { platform, id, user });
    const row = document.createElement("button");
    row.type = "button";
    const who = Object.assign(document.createElement("b"), { textContent: `${name} · ${platform}` });
    row.append(who, Object.assign(document.createElement("span"), { textContent: text }));
    if (platform !== "Order" && globalThis.isBuyer?.(text)) {
      item.classList.add("buyer");
      who.append(" · Possible buyer");
    }
    row.onclick = () => {
      $("commentName").value = name;
      $("commentFrom").value = platform;
      $("commentText").value = text.slice(0, 140);
      $("commentShow").click();
      shown = item;
    };
    item.append(row);
    if (platform === "Order") row.disabled = true; // private: never put on the picture
    else item.append(Object.assign(document.createElement("button"), {
      type: "button", className: "answer", textContent: "Answer", title: "Show the pinned product, its price and the order link",
      onclick: () => answer(item, name, platform, id),
    }));
    const atEnd = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
    list.append(item);
    while (list.children.length > 60) list.firstChild.remove();
    if (atEnd) list.scrollTop = list.scrollHeight;
  }

  // A comment removed by a moderator leaves the feed, and the picture if it is showing.
  function remove(match) {
    for (const row of [...list.children]) if (match(row)) row.remove();
    if (shown && match(shown)) {
      $("commentHide").click();
      shown = undefined;
    }
  }

  function receive(line) {
    if (line.startsWith("PING")) return ws.send(line.replace("PING", "PONG"));
    const { tags, user, command, text } = parse(line);
    if (command === "PRIVMSG") add("Twitch", tags["display-name"] || user, text.replace(/^\u0001ACTION |\u0001$/g, ""), tags.id ?? "", user);
    else if (command === "CLEARMSG") remove((r) => r.dataset.id === tags["target-msg-id"]);
    else if (command === "CLEARCHAT") remove((r) => r.dataset.platform === "Twitch" && (!text || r.dataset.user === text));
    else if (command === "ROOMSTATE") note(`Reading #${channel}. Only you can see this list. Click a comment to show it.`);
  }

  function connect() {
    const socket = (ws = new WebSocket("wss://irc-ws.chat.twitch.tv:443"));
    socket.onopen = () => {
      socket.send("CAP REQ :twitch.tv/tags twitch.tv/commands");
      socket.send(`NICK justinfan${Math.floor(10000 + Math.random() * 80000)}`);
      socket.send(`JOIN #${channel}`);
    };
    socket.onmessage = ({ data }) => { if (ws === socket) for (const line of data.split("\r\n")) if (line) receive(line); };
    socket.onclose = () => {
      if (ws !== socket) return;
      note("Twitch chat dropped. Reconnecting…");
      retry = setTimeout(connect, 5000);
    };
  }

  function stop() {
    clearTimeout(retry);
    const old = ws;
    ws = undefined;
    old?.close();
    $("feedConnect").textContent = "Connect";
  }

  $("feedConnect").onclick = () => {
    if (ws) {
      stop();
      return note("Disconnected.");
    }
    channel = $("feedChannel").value.trim().replace(/^.*twitch\.tv\//i, "").replace(/[/#@]/g, "").toLowerCase();
    if (!/^\w{2,25}$/.test(channel)) return note("Type your Twitch channel name.");
    remove((r) => r.dataset.platform === "Twitch"); // keep your page's questions and orders
    $("feedConnect").textContent = "Disconnect";
    note(`Connecting to #${channel}… If nothing appears, check the channel name.`);
    connect();
  };

  // YouTube chat comes through this server, which holds the key. YouTube limits how often it may be asked.
  let yt, ytTimer;
  const ytNote = (text) => ($("ytNote").textContent = text);
  function ytStop() {
    clearTimeout(ytTimer);
    yt = undefined;
    $("ytConnect").textContent = "Connect YouTube";
  }
  async function ytRead(session) {
    const res = await fetch(`/api/live/youtube-chat?${new URLSearchParams({ video: session.video, page: session.page })}`).catch(() => null);
    const out = await res?.json().catch(() => null);
    if (yt !== session) return;
    if (!res?.ok) {
      ytNote(out?.error ?? "Could not reach the server. Trying again…");
      if (res && res.status !== 429 && res.status !== 502) return ytStop(); // trying again would not help
      ytTimer = setTimeout(() => ytRead(session), 30_000);
      return;
    }
    for (const m of out.messages) add("YouTube", m.name, m.text, m.id, m.user);
    for (const id of out.removed) remove((r) => r.dataset.id === id);
    for (const user of out.banned) remove((r) => r.dataset.platform === "YouTube" && r.dataset.user === user);
    session.page = out.page;
    ytNote("Reading YouTube chat. It updates every few seconds.");
    ytTimer = setTimeout(() => ytRead(session), out.wait);
  }
  $("ytConnect").onclick = () => {
    if (yt) {
      ytStop();
      return ytNote("Disconnected.");
    }
    const video = $("ytVideo").value.trim();
    if (!video) return ytNote("Paste the link of your YouTube live.");
    yt = { video, page: "" };
    remove((r) => r.dataset.platform === "YouTube");
    $("ytConnect").textContent = "Disconnect YouTube";
    ytNote("Connecting…");
    ytRead(yt);
  };

  // Questions and unpaid orders from your own viewer page. Names only: phone numbers stay in the orders panel.
  const seen = new Set();
  async function page() {
    const res = await fetch("/api/live/inbox").catch(() => null);
    if (res?.status === 401) return; // signed out: stop asking
    if (res?.ok) {
      const { asks, orders } = await res.json();
      for (const a of [...asks].reverse()) {
        if (seen.has(`a${a.id}`)) continue;
        seen.add(`a${a.id}`);
        add("Your page", a.name || "Viewer", a.text, `a${a.id}`, "");
      }
      for (const o of [...orders].reverse()) {
        if (seen.has(`o${o.id}`)) continue;
        seen.add(`o${o.id}`);
        add("Order", String(o.customer).split(" ")[0], `Wants ${o.item} (not paid yet)`, `o${o.id}`, "");
      }
    }
    setTimeout(page, 6000);
  }
  page();
})();
