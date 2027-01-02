// Places a filmed person in a scene: cut-out, soft edge, scene colour and a contact shadow. No AI.
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const sh = promisify(execFile);
const raw = async (args) => (await sh("ffmpeg", ["-v", "error", ...args, "-f", "rawvideo", "-"], { encoding: "buffer", maxBuffer: 2 ** 28 })).stdout;
const cutting = (o, matte, size) => (matte ? `[1:v]scale=${size},format=gray[m];[0:v]scale=${size},format=rgba[p];[p][m]alphamerge`
  : `[0:v]scale=${size},format=rgba,chromakey=${o.key === "blue" ? "0x0000FF" : "0x00FF00"}:0.15:0.05,despill=type=${o.key ?? "green"}`);

// The box that holds the person across the whole clip, as fractions, so "y" means where the feet go.
async function bounds(o, file, matte) {
  const S = 160, a = await raw(["-i", file, ...(matte ? ["-i", matte] : []), "-filter_complex", `${cutting(o, matte, `${S}:${S}`)},alphaextract,fps=5`, "-pix_fmt", "gray"]);
  let l = S, t = S, r = -1, b = -1;
  for (let i = 0; i < a.length; i++) if (a[i] > 128) { const x = i % S, y = Math.floor(i / S) % S; l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y); }
  if (r < 0) throw new Error("No person found. Check the green screen or matte.");
  if ((r - l + 1) * (b - t + 1) > 0.97 * S * S) throw new Error("The background was not removed. Film on a plain green or blue screen, or give a matte.");
  return [l / S, t / S, (r - l + 1) / S, (b - t + 1) / S];
}

// Returns graph lines that put input i (with matte input m) on top of the picture.
export async function place(o, { i, m, file, matte, size, scene, sceneSeek, pic, W, H, still, out }) {
  const [l, t, bw, bh] = await bounds(o, file, matte);
  const ph = Math.max(4, Math.round(H * o.height)), pw = Math.max(4, Math.round((ph * bw * size.width) / (bh * size.height)));
  // Tint and brightness follow the scene's average colour.
  const [r, g, b] = await raw([...sceneSeek, "-i", scene, "-frames:v", "1", "-vf", "scale=1:1:flags=area,format=rgb24"]);
  const luma = 0.299 * r + 0.587 * g + 0.114 * b || 1;
  const gain = (c) => Math.min(1.5, Math.max(0.5, (1 + o.blend * (c / luma - 1)) * (1 + o.blend * 0.5 * (luma / 128 - 1)))).toFixed(3);
  const sz = `${size.width}:${size.height}`, k = `k${i}`;
  const cut = cutting(o, matte, sz).replaceAll("[1:v]", `[${m}:v]`).replaceAll("[0:v]", `[${i}:v]`).replace("[m];", `[${k}m];`).replace("[m]alpha", `[${k}m]alpha`).replace("[p];[p]", `[${k}p];[${k}p]`);
  const end = still ? "" : ":eof_action=pass";
  return [
    `${cut},crop=${Math.max(2, Math.round(bw * size.width))}:${Math.max(2, Math.round(bh * size.height))}:${Math.round(l * size.width)}:${Math.round(t * size.height)},scale=${pw}:${ph},format=rgba,split=3[${k}a][${k}b][${k}c]`,
    `[${k}a]alphaextract,gblur=sigma=0.8[${k}soft]`,
    `[${k}b]colorchannelmixer=rr=${gain(r)}:gg=${gain(g)}:bb=${gain(b)}[${k}tint]`,
    `[${k}tint][${k}soft]alphamerge[${k}man]`,
    `[${k}c]colorchannelmixer=rr=0:gg=0:bb=0:aa=${o.shadow},scale=${pw}:${Math.max(4, Math.round(ph * 0.1))},pad=iw+40:ih+40:20:20:color=black@0,gblur=sigma=8[${k}shade]`,
    `[${pic}][${k}shade]overlay=x=${Math.round(W * o.x)}-w/2:y=${Math.round(H * o.y)}-h/2:format=auto${end}[${k}floor]`,
    `[${k}floor][${k}man]overlay=x=${Math.round(W * o.x)}-w/2:y=${Math.round(H * o.y)}-h:format=auto${end}[${out}]`,
  ];
}
