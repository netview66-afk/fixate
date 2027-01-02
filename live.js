// Streams the browser's finished picture and voice to live platforms, so OBS is not needed.
// Browser -> WebSocket -> one ffmpeg that encodes -> one small ffmpeg per platform that only forwards.
// A platform that fails or falls behind is dropped by itself; the others keep going.
// Stream keys are never logged. They are stored (encrypted) only if the user asks: see streamkeys.js.
import { spawn } from "node:child_process";
import { lookup } from "node:dns/promises";
import { BlockList } from "node:net";
import { WebSocketServer } from "ws";

const INGEST = {
  youtube: "rtmps://a.rtmps.youtube.com/live2",
  twitch: "rtmps://ingest.global-contribute.live-video.net/app",
  facebook: "rtmps://live-api-s.facebook.com:443/rtmp",
};
const NAMES = { youtube: "YouTube", twitch: "Twitch", facebook: "Facebook", custom: "Custom" };

// A custom address must not reach this server's own network.
const inside = new BlockList();
for (const [ip, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.168.0.0", 16], ["224.0.0.0", 3]])
  inside.addSubnet(ip, bits, "ipv4");
for (const [ip, bits] of [["::", 127], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8]]) inside.addSubnet(ip, bits, "ipv6");

export async function target({ platform, url, key } = {}, allowPrivate = false) {
  if (!Object.hasOwn(NAMES, platform)) throw new Error("Unknown platform.");
  const name = NAMES[platform];
  key = String(key ?? "").trim();
  if (!/^[\w\-?=&.%:~+,!*]{1,600}$/.test(key)) throw new Error(`${name}: paste the stream key exactly as the platform shows it.`);
  let base = INGEST[platform];
  if (!base) {
    base = String(url ?? "").trim();
    let at;
    try { at = new URL(base); } catch { at = null; }
    if (!at || !["rtmp:", "rtmps:"].includes(at.protocol) || /[\s|]/.test(base)) throw new Error("Custom: the server address must start with rtmp:// or rtmps://.");
    if (!allowPrivate) {
      const found = await lookup(at.hostname.replace(/^\[|\]$/g, ""), { all: true }).catch(() => []);
      if (!found.length || found.some((a) => inside.check(a.address, a.family === 6 ? "ipv6" : "ipv4"))) throw new Error("Custom: that server address cannot be used.");
    }
  }
  return { name, address: `${base.replace(/\/+$/, "")}/${key}` };
}

const ENCODE = ["-hide_banner", "-loglevel", "error", "-fflags", "+genpts", "-i", "pipe:0",
  "-map", "0:v:0", "-map", "0:a:0", "-c:v", "libx264", "-preset", "veryfast", "-tune", "zerolatency", "-pix_fmt", "yuv420p",
  "-r", "30", "-g", "60", "-keyint_min", "60", "-sc_threshold", "0", "-b:v", "3500k", "-maxrate", "3500k", "-bufsize", "7000k",
  "-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-f", "flv", "pipe:1"];

export function attachLive(server, { userFor, keys, allowPrivate = false, max = Number(process.env.MAX_STREAMS ?? 2), maxSeconds = Number(process.env.STREAM_MAX_SECONDS ?? 14400) }) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 8_000_000 });
  const live = new Set(); // one entry per account that is streaming

  server.on("upgrade", (req, socket, head) => {
    if (req.url !== "/api/live-stream") return socket.destroy();
    let sameSite = false;
    try { sameSite = new URL(req.headers.origin).host === req.headers.host; } catch {}
    const email = sameSite && userFor(req);
    if (!email) return socket.end("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
    wss.handleUpgrade(req, socket, head, (ws) => session(ws, email));
  });

  function session(ws, email) {
    let encoder, pushers = [], started = false, ended = false, limit;
    const say = (type, text, more) => ws.readyState === 1 && ws.send(JSON.stringify({ type, text, ...more }));
    const end = (text) => {
      if (ended) return;
      ended = true;
      clearTimeout(limit);
      encoder?.kill("SIGKILL");
      for (const p of pushers) p.proc.kill("SIGKILL");
      if (started) live.delete(email);
      if (text) say("end", text);
      ws.close();
    };
    ws.on("close", () => end());
    ws.on("error", () => end());

    let asked = false;
    const begin = async (data) => {
      const { destinations: list, remember } = JSON.parse(data);
      if (!Array.isArray(list) || !list.length || list.length > 4) throw new Error("Choose one to four places to stream to.");
      const full = list.map((d) => (d?.saved ? keys?.resolve(email, d) : d));
      const targets = await Promise.all(full.map((d) => target(d, allowPrivate)));
      if (ended) return;
      if (live.has(email)) throw new Error("You are already streaming in another tab.");
      if (live.size >= max) throw new Error("The server is busy with other streams. Try again later.");
      live.add(email);
      started = true;
      if (remember === true) keys?.save(email, full);
      encoder = spawn("ffmpeg", ENCODE, { stdio: ["pipe", "pipe", "ignore"] });
      encoder.stdin.on("error", () => {});
      encoder.on("error", () => end("The server could not start the video encoder."));
      encoder.on("close", () => end("The video encoder stopped."));
      pushers = targets.map(({ name, address }, at) => {
        // Errors are not read: ffmpeg repeats the address, which holds the stream key.
        const proc = spawn("ffmpeg", ["-loglevel", "quiet", "-f", "flv", "-i", "pipe:0", "-c", "copy", "-f", "flv", address], { stdio: ["pipe", "ignore", "ignore"] });
        const p = { name, proc, alive: true };
        const gone = () => {
          if (!p.alive || ended) return;
          p.alive = false;
          say("warn", `${name} disconnected. Check the stream key and that the platform is ready.`, { at });
          if (!pushers.some((x) => x.alive)) end("No platform is receiving the stream.");
        };
        proc.stdin.on("error", () => {});
        proc.on("error", gone);
        proc.on("close", gone);
        return p;
      });
      encoder.stdout.on("data", (chunk) => {
        for (const p of pushers) {
          if (!p.alive) continue;
          if (p.proc.stdin.writableLength > 8_000_000) p.proc.kill("SIGKILL"); // too far behind
          else p.proc.stdin.write(chunk);
        }
      });
      limit = setTimeout(() => end("Streaming time limit reached."), maxSeconds * 1000);
      say("ready", targets.map((t) => t.name).join(", "), { places: targets.map((t) => t.name) });
    };

    ws.on("message", (data, binary) => {
      if (binary) {
        if (!encoder) return;
        if (encoder.stdin.writableLength > 8_000_000) return end("The server cannot keep up with the video.");
        encoder.stdin.write(data);
      } else if (!asked) {
        asked = true;
        begin(data).catch((e) => end(e instanceof SyntaxError ? "Bad request." : e.message));
      }
    });
  }
  return wss;
}
