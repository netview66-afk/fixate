// Adds a second video onto the end of the first, in the first one's shape.
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { output, put } from "./store.js";

export async function append({ video, clip }) {
  const dir = await mkdtemp(join(tmpdir(), "join-"));
  const run = async (cmd, args) => (await promisify(execFile)(cmd, args, { cwd: dir, timeout: 180_000 })).stdout.trim();
  const probe = (name, args) => run("ffprobe", ["-v", "error", "-protocol_whitelist", "file", ...args, "-of", "csv=p=0", name]);
  try {
    await writeFile(join(dir, "a"), Buffer.from(video, "base64"));
    await writeFile(join(dir, "b"), Buffer.from(clip, "base64"));
    const [w, h] = (await probe("a", ["-select_streams", "v:0", "-show_entries", "stream=width,height"])).split(",").map((n) => Number(n) & ~1);
    const fit = `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,fps=30,setsar=1,format=yuv420p`;
    // Each part is made alike first, with silence where there is no sound.
    for (const name of ["a", "b"]) {
      const sound = await probe(name, ["-select_streams", "a", "-show_entries", "stream=index"]);
      await run("ffmpeg", ["-v", "error", "-protocol_whitelist", "file", "-i", name, ...(sound ? [] : ["-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo"]),
        "-map", "0:v:0", "-map", sound ? "0:a:0" : "1:a", "-vf", fit, "-af", "aresample=48000,aformat=channel_layouts=stereo,apad",
        "-shortest", "-t", "60", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-c:a", "aac", `${name}.mp4`]);
    }
    await writeFile(join(dir, "list.txt"), "file 'a.mp4'\nfile 'b.mp4'\n");
    await run("ffmpeg", ["-v", "error", "-f", "concat", "-i", "list.txt", "-c", "copy", "out.mp4"]);
    return (await readFile(join(dir, "out.mp4"))).toString("base64");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// Puts a second video on top of the first while it plays. The result is as long as the first video.
// x, y and width are fractions of the picture; x and y are the centre of the top video.
// points moves it: [{ t (seconds of the first video), x, y, w, r (degrees), o (0 to 1) }].
export async function layOver({ video, clip, x = 0.76, y = 0.22, width = 0.4, start = 0, length = 3600, skip = 0, points, full = false, flip = false, mute = false, audio = false, speed = 1, volume = 1, fadeIn = 0, fadeOut = 0, freeze = false, reverse = false, crop = [], color = [], owner }) {
  const dir = await mkdtemp(join(tmpdir(), "over-"));
  const run = async (cmd, args) => (await promisify(execFile)(cmd, args, { cwd: dir, timeout: 180_000 })).stdout.trim();
  const probe = (name, args) => run("ffprobe", ["-v", "error", "-protocol_whitelist", "file", ...args, "-of", "csv=p=0", name]);
  const within = (v, low, high, usual) => (Number.isFinite(Number(v)) ? Math.min(high, Math.max(low, Number(v))) : usual);
  const even = (v) => Math.max(2, Math.round(v / 2) * 2);
  try {
    await put(join(dir, "a"), video, owner); // the file itself, or one uploaded earlier
    await writeFile(join(dir, "b"), Buffer.from(clip, "base64"));
    const rate = within(speed, 0.25, 4, 1), loud = within(volume, 0, 2, 1), rise = within(fadeIn, 0, 30, 0), fall = within(fadeOut, 0, 30, 0);
    const [cl, cr, ct, cb] = [0, 1, 2, 3].map((i) => within(crop[i], 0, 0.45, 0)), [bright, contrast, sat] = [0, 1, 2].map((i) => within(color[i], 0, 2, 1));
    const still = freeze === true, back = !still && reverse === true;
    const sizeOf = async (name) => (await probe(name, ["-select_streams", "v:0", "-show_entries", "stream=width,height"])).split(",").map(Number);
    const [w, h] = (await sizeOf("a")).map((n) => n & ~1), shot = audio ? [2, 2] : await sizeOf("b"), cw = even(shot[0] * (1 - cl - cr)), ch = even(shot[1] * (1 - ct - cb));
    const from = within(start, 0, 3600, 0), to = from + within(length, 0.1, 3600, 3600), cut = within(skip, 0, 3600, 0);
    if (back && (to - from) * rate > 30) throw new Error("Play backwards works on up to 30 seconds of footage.");
    // Only numbers reach the filter text.
    const path = (Array.isArray(points) && points.length ? points.slice(0, 120) : [{ t: from, x, y, w: width, r: 0, o: 1 }]).map((p) => ({
      t: within(p?.t, 0, 3600, from), x: within(p?.x, -1, 2, 0.76), y: within(p?.y, -1, 2, 0.22),
      w: within(p?.w, 0.02, 3, 0.4), r: within(p?.r, -3600, 3600, 0), o: within(p?.o, 0, 1, 1),
    }));
    const fixed = (key) => path.every((p) => p[key] === path[0][key]);
    // A value over time, as a sum of straight ramps between the points.
    const over = (key, time = "t") => path.slice(1).reduce((sum, p, i) => {
      const was = path[i], d = p[key] - was[key];
      return d ? `${sum}+(${d.toFixed(5)})*clip((${time}-${was.t.toFixed(3)})/${Math.max(0.001, p.t - was.t).toFixed(3)},0,1)` : sum;
    }, path[0][key].toFixed(5));
    const parts = cl || cr || ct || cb ? [`crop=${cw}:${ch}:${Math.round(shot[0] * cl)}:${Math.round(shot[1] * ct)}`] : [];
    if (flip === true) parts.push("hflip");
    // The same sums the browser's brightness, contrast and saturate filters use, so the file matches the preview.
    if (bright !== 1 || contrast !== 1) {
      const level = `clip((val*${bright}-127.5)*${contrast}+127.5,0,255)`;
      parts.push("format=rgb24", `lutrgb=r='${level}':g='${level}':b='${level}'`);
    }
    if (sat !== 1) {
      const mix = [[0.213, 0.715, 0.072], [0.213, 0.715, 0.072], [0.213, 0.715, 0.072]].map((row, i) => row.map((v, j) => (v * (1 - sat) + (i === j ? sat : 0)).toFixed(4)));
      parts.push("format=rgb24", `colorchannelmixer=${mix.map((row, i) => row.map((v, j) => `${"rgb"[i]}${"rgb"[j]}=${v}`).join(":")).join(":")}`);
    }
    let place = "x=0:y=0";
    if (full) parts.push(`scale=${w}:${h}:force_original_aspect_ratio=increase`, `crop=${w}:${h}`, "setsar=1");
    else {
      const widest = even(w * Math.max(...path.map((p) => p.w))), tall = even((widest * ch) / cw);
      parts.push(`scale=${widest}:${tall}`, "setsar=1");
      let side = widest;
      if (path.some((p) => p.r)) {
        side = even(Math.hypot(widest, tall) + 2);
        const tallSide = side;
        parts.push("format=yuva420p", `rotate=a='(${over("r")})*PI/180':ow=${side}:oh=${tallSide}:c=black@0`);
      }
      // The canvas grows with the width: "widest" pixels of canvas width stand for the layer's own width.
      if (!fixed("w")) parts.push(`scale=w='2*trunc(${side}*(${over("w")})*${w}/${widest}/2)':h=-2:eval=frame`);
      else if (path[0].w * w < widest - 2) parts.push(`scale=${even((side * path[0].w * w) / widest)}:-2`);
      place = `x='W*(${over("x")})-w/2':y='H*(${over("y")})-h/2'`;
    }
    if (!fixed("o")) parts.push("format=rgba", `geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='alpha(X,Y)*(${over("o", "T")})'`);
    else if (path[0].o < 1) parts.push("format=rgba", `colorchannelmixer=aa=${path[0].o.toFixed(3)}`);
    const sound = async (name) => Boolean(await probe(name, ["-select_streams", "a", "-show_entries", "stream=index"]));
    const main = await sound("a"), top = !mute && !still && (await sound("b"));
    const clock = still ? `trim=end_frame=1,loop=loop=${Math.ceil((to - from) * 30)}:size=1,setpts=N/30/TB+${from}/TB`
      : `${back ? `trim=0:${(to - from) * rate},reverse,` : ""}setpts=(PTS-STARTPTS)/${rate}+${from}/TB`;
    let filter = `[0:v]scale=${w}:${h},setsar=1[base];[1:v]${clock},${parts.join(",")}[top];` +
      `[base][top]overlay=${place}:eof_action=pass:eval=frame:enable='between(t,${from},${to})',format=yuv420p[v]`;
    // Sound on its own leaves the picture as it is.
    if (audio) filter = `[0:v]scale=${w}:${h},setsar=1,format=yuv420p[v]`;
    if (top) {
      // The top video's sound starts with its picture and ends with it. A silent main video is given silence of its own length.
      const ms = Math.round(from * 1000);
      const seconds = Number(await probe("a", ["-show_entries", "format=duration"])) || 60;
      // atempo only when the speed changes: on silence it leaves a constant offset behind.
      const lasts = Math.min(to, seconds) - from;
      const shape = (rate !== 1 ? `atempo=${rate},` : "") + (loud !== 1 ? `volume=${loud},` : "") + (rise ? `afade=t=in:d=${rise},` : "") +
        (fall ? `afade=t=out:st=${Math.max(0, lasts - fall).toFixed(3)}:d=${fall},` : "");
      filter += `;[1:a]aresample=48000,aformat=channel_layouts=stereo,atrim=0:${(to - from) * rate},${back ? "areverse," : ""}asetpts=PTS-STARTPTS,${shape}adelay=${ms}|${ms}[extra];` +
        (main ? "[0:a]aresample=48000,aformat=channel_layouts=stereo[own]" : `anullsrc=r=48000:cl=stereo,atrim=0:${seconds}[own]`) +
        ";[own][extra]amix=inputs=2:duration=first:normalize=0,alimiter[a]";
    }
    await run("ffmpeg", ["-v", "error", "-protocol_whitelist", "file", "-i", "a", "-protocol_whitelist", "file", "-ss", String(cut), "-i", "b",
      "-filter_complex", filter, "-map", "[v]", ...(top ? ["-map", "[a]"] : main ? ["-map", "0:a:0"] : []),
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-c:a", "aac", "-movflags", "+faststart", "out.mp4"]);
    return await output(join(dir, "out.mp4"), owner);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
