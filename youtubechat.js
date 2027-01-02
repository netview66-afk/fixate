// The seller's YouTube live chat, read with the site's API key (YOUTUBE_API_KEY). Public chats only.
import { requireUser } from "./accounts.js";

const API = "https://www.googleapis.com/youtube/v3";

export function videoId(input) {
  const text = String(input ?? "").trim();
  if (/^[\w-]{11}$/.test(text)) return text;
  let url;
  try { url = new URL(text.includes("://") ? text : `https://${text}`); } catch { return ""; }
  const host = url.hostname.replace(/^(www|m|studio)\./, "");
  const id = host === "youtu.be" ? url.pathname.split("/")[1]
    : host === "youtube.com" ? url.searchParams.get("v") ?? url.pathname.match(/\/(?:live|shorts|embed|video)\/([\w-]{11})/)?.[1]
    : "";
  return /^[\w-]{11}$/.test(id ?? "") ? id : "";
}

export function youtubeChatRoutes(app, send = fetch) {
  const chats = new Map(), asked = new Map(); // video -> chat id, account -> time of the last call

  app.get("/api/live/youtube-chat", requireUser, async (req, res) => {
    const key = process.env.YOUTUBE_API_KEY;
    const fail = (status, error) => res.status(status).json({ error });
    if (!key) return fail(404, "YouTube chat is not set up on this site yet.");
    const video = videoId(req.query.video), page = String(req.query.page ?? "");
    if (!video) return fail(400, "That is not a YouTube video link.");
    // Every call uses up the site's daily allowance, so one account cannot ask rapidly.
    if (asked.size > 10_000) asked.clear();
    if (Date.now() - (asked.get(req.email) ?? 0) < 5000) return fail(429, "Too fast. Trying again shortly…");
    asked.set(req.email, Date.now());

    // The key goes in a header, so it never appears in an address or a log.
    const get = async (path, params) => {
      const r = await send(`${API}/${path}?${new URLSearchParams(params)}`, { headers: { "X-goog-api-key": key }, signal: AbortSignal.timeout(15_000) });
      const out = await r.json();
      if (!r.ok) throw Object.assign(new Error(out.error?.message ?? `status ${r.status}`), { reason: out.error?.errors?.[0]?.reason });
      return out;
    };
    try {
      let chat = chats.get(video);
      if (!chat) {
        chat = (await get("videos", { part: "liveStreamingDetails", id: video })).items?.[0]?.liveStreamingDetails?.activeLiveChatId;
        if (!chat) return fail(404, "No live chat found. Check the link, and that you are live with chat turned on.");
        if (chats.size > 1000) chats.clear();
        chats.set(video, chat);
      }
      const out = await get("liveChat/messages", { liveChatId: chat, part: "snippet,authorDetails", ...(page && { pageToken: page }) });
      const messages = [], removed = [], banned = [];
      for (const { id, snippet = {}, authorDetails: by = {} } of out.items ?? []) {
        if (snippet.type === "messageDeletedEvent") removed.push(snippet.messageDeletedDetails?.deletedMessageId);
        else if (snippet.type === "userBannedEvent") banned.push(snippet.userBannedDetails?.bannedUserDetails?.channelId);
        else if (snippet.displayMessage) messages.push({ id, name: by.displayName ?? "Viewer", user: by.channelId ?? "", text: String(snippet.displayMessage).slice(0, 300) });
      }
      // Never faster than every 10 seconds, however busy the chat is.
      res.set("Cache-Control", "no-store").json({ messages, removed, banned, page: out.nextPageToken ?? "", wait: Math.max(10_000, Number(out.pollingIntervalMillis) || 0) });
    } catch (e) {
      console.error("YouTube chat:", e.message);
      if (e.reason === "quotaExceeded") return fail(503, "This site has used up today's YouTube allowance. Chat returns tomorrow.");
      if (e.reason === "liveChatEnded" || e.reason === "liveChatNotFound") { chats.delete(video); return fail(404, "That live chat has ended."); }
      fail(502, "YouTube did not answer. Trying again…");
    }
  });
}
