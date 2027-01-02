// Draws a transparent layer frame by frame: keyframes, 3D card rotation, tracking and seeded particles.
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { promisify } from "node:util";

const sh = promisify(execFile);
// key setting: [min, max, default]
const KEY = { t: [0, 86400, 0], x: [-1, 2, 0.5], y: [-1, 2, 0.5], scale: [0.01, 3, 0.2], turn: [-3600, 3600, 0], tilt: [-80, 80, 0], yaw: [-3600, 3600, 0], opacity: [0, 1, 1] };
const PARTICLES = ["snow", "confetti", "sparks"];

export function checkLayer(o, fail) {
  for (const k of Object.keys(o)) if (!["op", "file", "keys", "follow", "particles", "count", "seed"].includes(k)) fail(`unknown setting "${k}"`);
  if (Boolean(o.file) === Boolean(o.particles)) fail('give either "file" or "particles"');
  if (o.particles) {
    const { count = 150, seed = 1 } = o;
    if (!PARTICLES.includes(o.particles) || !Number.isInteger(count) || count < 1 || count > 2000 || !Number.isInteger(seed) || o.keys || o.follow) fail("particles take snow, confetti or sparks, with count 1 to 2000 and a whole-number seed");
    return { op: "layer", particles: o.particles, count, seed };
  }
  if (typeof o.file !== "string") fail('"file" must be a file name');
  if (!Array.isArray(o.keys) || !o.keys.length || o.keys.length > 100) fail("needs 1 to 100 keys");
  let last = Object.fromEntries(Object.entries(KEY).map(([k, r]) => [k, r[2]]));
  const keys = o.keys.map((key, i) => {
    for (const [k, v] of Object.entries(key)) if (k !== "ease" && !(Object.hasOwn(KEY, k) && typeof v === "number" && v >= KEY[k][0] && v <= KEY[k][1])) fail(`bad key value "${k}"`);
    if (i && !(key.t > last.t)) fail("key times must go up");
    return (last = { ...last, ...key, ease: key.ease === "smooth" });
  });
  const b = o.follow?.box;
  if (o.follow && !(Array.isArray(b) && b.length === 4 && b.every((n) => n >= 0 && n <= 1) && b[2] && b[3])) fail("follow needs a box");
  return { op: "layer", file: o.file, keys, ...(b && { follow: { box: b } }) };
}

export function pose(keys, t) {
  const i = keys.findIndex((k) => k.t > t);
  if (i <= 0) return i ? keys.at(-1) : keys[0];
  const a = keys[i - 1], b = keys[i];
  let n = (t - a.t) / (b.t - a.t);
  if (b.ease) n = n * n * (3 - 2 * n);
  return Object.fromEntries(Object.keys(KEY).map((k) => [k, a[k] + (b[k] - a[k]) * n]));
}

// Draws the picture as a flat card turned in 3D, seen in perspective.
function card(out, W, H, img, p, dx, dy) {
  const rad = Math.PI / 180, cz = Math.cos(p.turn * rad), sz = Math.sin(p.turn * rad), cy = Math.cos(p.yaw * rad), sy = Math.sin(p.yaw * rad), cx = Math.cos(p.tilt * rad), sx = Math.sin(p.tilt * rad);
  const spin = (x, y) => { const a = x * cz - y * sz, b = x * sz + y * cz; return [a * cy, b * cx + a * sy * sx, b * sx - a * sy * cx]; };
  const [ux, uy, uz] = spin(1, 0), [vx, vy, vz] = spin(0, 1);
  const cw = p.scale * W, ch = (cw * img.h) / img.w, f = 2 * Math.max(W, H, cw, ch), ox = (p.x + dx) * W, oy = (p.y + dy) * H;
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => { const a = (i * cw) / 2, b = (j * ch) / 2, z = f + a * uz + b * vz; return [ox + (f * (a * ux + b * vx)) / z, oy + (f * (a * uy + b * vy)) / z]; });
  const range = (n, max) => [Math.max(0, Math.floor(Math.min(...corners.map((c) => c[n])))), Math.min(max, Math.ceil(Math.max(...corners.map((c) => c[n]))))];
  const [x0, x1] = range(0, W), [y0, y1] = range(1, H);
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const X = x + 0.5 - ox, Y = y + 0.5 - oy, m = X * uz - f * ux, n = X * vz - f * vx, q = Y * uz - f * uy, r = Y * vz - f * vy, det = m * r - n * q;
    if (!det) continue;
    const u = ((-X * f * r + Y * f * n) / det / cw + 0.5) * img.w - 0.5, v = ((-Y * f * m + X * f * q) / det / ch + 0.5) * img.h - 0.5;
    if (u < -0.5 || v < -0.5 || u > img.w - 0.5 || v > img.h - 0.5) continue;
    const l = Math.max(0, Math.floor(u)), t = Math.max(0, Math.floor(v)), R = Math.min(img.w - 1, l + 1), B = Math.min(img.h - 1, t + 1), fx = Math.max(0, u - l), fy = Math.max(0, v - t), at = (y * W + x) * 4;
    for (let c = 0; c < 4; c++) {
      const s = (i, j) => img.data[(j * img.w + i) * 4 + c];
      out[at + c] = ((s(l, t) * (1 - fx) + s(R, t) * fx) * (1 - fy) + (s(l, B) * (1 - fx) + s(R, B) * fx) * fy) * (c === 3 ? p.opacity : 1);
    }
  }
}

// Same seed, same particles. Each position depends only on the time.
function particles(out, W, H, { particles: type, count, seed }, t) {
  let s = seed >>> 0;
  const rand = () => { s = (s + 0x6d2b79f5) >>> 0; let v = Math.imul(s ^ (s >>> 15), s | 1); v ^= v + Math.imul(v ^ (v >>> 7), v | 61); return ((v ^ (v >>> 14)) >>> 0) / 4294967296; };
  const colours = [[255, 80, 80], [255, 200, 40], [60, 200, 120], [70, 140, 255]];
  for (let i = 0; i < count; i++) {
    const a = rand(), b = rand(), c = rand(), d = rand();
    let x, y, alpha = 220, colour = [255, 255, 255];
    if (type === "sparks") {
      const life = (t * (0.5 + c) + d) % 1, angle = a * 2 * Math.PI, far = life * (0.2 + 0.4 * b);
      x = W / 2 + Math.cos(angle) * far * W; y = H / 2 + Math.sin(angle) * far * W + life * life * H * 0.2; alpha = 255 * (1 - life); colour = [255, 190 + 60 * c, 60];
    } else {
      x = ((a + 0.03 * Math.sin(t * 2 + d * 6)) % 1) * W; y = ((b + t * (0.08 + c * (type === "snow" ? 0.1 : 0.3))) % 1) * H;
      if (type === "confetti") colour = colours[i % 4];
    }
    const r = Math.max(1, Math.round(Math.min(W, H) * (0.003 + d * 0.006)));
    for (let py = Math.max(0, Math.round(y) - r); py < Math.min(H, Math.round(y) + r); py++)
      for (let px = Math.max(0, Math.round(x) - r); px < Math.min(W, Math.round(x) + r); px++) {
        if (type !== "confetti" && (px - x) ** 2 + (py - y) ** 2 > r * r) continue;
        out.set([...colour, alpha], (py * W + px) * 4);
      }
  }
}

// path: tracked movement per frame as [dx, dy] fractions, or nothing.
export async function renderLayer(o, { w, h, duration, still, file, out, path }) {
  const k = Math.min(1, 1280 / Math.max(w, h)), W = Math.max(2, Math.round(w * k)), H = Math.max(2, Math.round(h * k)), fps = 30;
  if (duration > 60) throw new Error("Layer steps work on clips up to 60 seconds.");
  let img;
  if (o.file) {
    const size = JSON.parse((await sh("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "json", file])).stdout).streams[0];
    const iw = Math.max(2, Math.min(2048, Math.round(W * Math.max(...o.keys.map((p) => p.scale))))), ih = Math.max(2, Math.round((iw * size.height) / size.width));
    const { stdout } = await sh("ffmpeg", ["-v", "error", "-i", file, "-frames:v", "1", "-vf", `scale=${iw}:${ih},format=rgba`, "-f", "rawvideo", "-"], { encoding: "buffer", maxBuffer: iw * ih * 4 + 1024 });
    img = { data: stdout, w: iw, h: ih };
  }
  const ff = spawn("ffmpeg", ["-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${W}x${H}`, "-r", `${fps}`, "-i", "-",
    ...(still ? ["-frames:v", "1"] : ["-c:v", "ffv1", "-pix_fmt", "bgra"]), "-fflags", "+bitexact", out], { stdio: ["pipe", "ignore", "inherit"] });
  const closed = once(ff, "close");
  const frames = still ? 1 : Math.ceil(duration * fps);
  for (let i = 0; i < frames; i++) {
    const frame = Buffer.alloc(W * H * 4);
    if (img) { const [dx, dy] = path?.[Math.min(i, path.length - 1)] ?? [0, 0]; card(frame, W, H, img, pose(o.keys, i / fps), dx, dy); }
    else particles(frame, W, H, o, i / fps);
    if (!ff.stdin.write(frame)) await once(ff.stdin, "drain");
  }
  ff.stdin.end();
  const [code] = await closed;
  if (code) throw new Error("Could not draw the layer.");
}
