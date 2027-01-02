// Reads an ad request typed in the prompt box, and prepares the pictures it needs.
(() => {
  const SHAPES = { square: [1080, 1080, "1:1"], portrait: [1080, 1350, "4:5"], tall: [1080, 1920, "9:16"], wide: [1920, 1080, "16:9"] };
  // "Use this as the product picture…" or "make an ad for this product". Anything else is left to the editor.
  function read(text) {
    const t = text.toLowerCase();
    const moving = /\b(video|commercial|skit|drama)\b/.test(t), ad = /\b(ad|ads|advert|advertisement|commercial|poster|flyer|skit|drama)\b/.test(t);
    if (!/\bas (the |my |a )?product\b/.test(t) && !ad) return null;
    // Any ad is a directed video unless a still picture is asked for. Quoted words alone go to the free photo slideshow.
    const still = !moving && /\b(poster|flyer|banner|picture|image|photo ad|still|square|portrait)\b/.test(t);
    if (!moving && (/["“]/.test(text) || /^(an? )?ad (for|about) /.test(t))) return null;
    const video = !still;
    const name = /\b(wide|landscape|16:9)\b/.test(t) ? "wide" : video || /\b(story|status|vertical|tall|9:16)\b/.test(t) ? "tall" : /\b(portrait|4:5)\b/.test(t) ? "portrait" : "square";
    // A video ad is directed scene by scene, 5 seconds each, up to a minute.
    const asked = Number(t.match(/\b(\d{1,3})[\s-]*(?:s|secs?|seconds?)\b/)?.[1] ?? (/\bminute\b/.test(t) ? 60 : 15));
    const seconds = video ? Math.min(60, Math.max(5, Math.round(asked / 5) * 5)) : 0;
    const [width, height, aspect] = SHAPES[name];
    return { video, seconds, shape: { width, height, aspect } };
  }
  const canvas = ({ width, height }) => Object.assign(document.createElement("canvas"), { width, height });
  // The product on a plain canvas of the ad's shape, so the AI only has to fill in around it.
  // The product alone, when that can be done safely: a clear background, or one flat colour around it.
  // Only colour connected to the edge is removed, so white labels inside the product stay.
  async function cut(file) {
    const image = await createImageBitmap(file), { width: W, height: H } = image, c = canvas({ width: W, height: H }), x = c.getContext("2d", { willReadFrequently: true });
    x.drawImage(image, 0, 0);
    const picture = x.getImageData(0, 0, W, H), d = picture.data;
    const edge = [];
    for (let i = 0; i < W; i++) edge.push(i, (H - 1) * W + i);
    for (let i = 1; i < H - 1; i++) edge.push(i * W, i * W + W - 1);
    if (edge.filter((p) => d[p * 4 + 3] < 20).length > edge.length * 0.6) return { art: c, exact: true };
    const key = [0, 1, 2].map((k) => edge.map((p) => d[p * 4 + k]).sort((a, b) => a - b)[edge.length >> 1]);
    const near = (p) => Math.hypot(d[p * 4] - key[0], d[p * 4 + 1] - key[1], d[p * 4 + 2] - key[2]) < 30;
    if (edge.filter(near).length < edge.length * 0.95) return { art: c, exact: false };
    const queue = [], drop = (p) => { if (d[p * 4 + 3] && near(p)) { d[p * 4 + 3] = 0; queue.push(p); } };
    edge.forEach(drop);
    while (queue.length) {
      const p = queue.pop();
      if (p % W) drop(p - 1);
      if (p % W < W - 1) drop(p + 1);
      if (p >= W) drop(p - W);
      if (p < W * (H - 1)) drop(p + W);
    }
    let kept = 0;
    for (let p = 0; p < W * H; p++) if (d[p * 4 + 3]) kept++;
    if (kept < W * H * 0.04) return { art: await createImageBitmap(file), exact: false }; // it would have eaten the product
    x.putImageData(picture, 0, 0);
    return { art: c, exact: true };
  }
  const exact = async (file) => (await cut(file)).exact;
  function draw(x, product, { width: W, height: H }) {
    const k = Math.min((W * 0.72) / product.width, (H * 0.52) / product.height);
    x.drawImage(product, (W - product.width * k) / 2, H * 0.52 - (product.height * k) / 2, product.width * k, product.height * k);
  }
  // Puts the person's own product pixels back over the AI picture. Returns null when that is not possible.
  async function protect(file, shape, src) {
    const { art, exact } = await cut(file);
    if (!exact) return null;
    const scene = await createImageBitmap(await (await fetch(src)).blob()), out = canvas(shape), x = out.getContext("2d");
    x.drawImage(scene, 0, 0, shape.width, shape.height);
    draw(x, art, shape);
    return out.toDataURL("image/jpeg", 0.94).split(",")[1];
  }
  async function place(file, shape) {
    const { art: product } = await cut(file), base = canvas(shape), x = base.getContext("2d"), { width: W, height: H } = shape;
    x.fillStyle = "#fff"; x.fillRect(0, 0, W, H);
    draw(x, product, shape);
    return base.toDataURL("image/jpeg", 0.92).split(",")[1];
  }
  // The words alone on a clear sheet, laid over the video by the server.
  async function words(ad, shape) {
    await document.fonts.load("800 40px Bricolage").catch(() => {});
    const sheet = canvas(shape), c = sheet.getContext("2d"), { width: W, height: H } = shape, unit = Math.min(W, H);
    const band = (text, y, size, fill, ink) => {
      if (!text) return;
      c.font = `800 ${size}px Bricolage, sans-serif`; c.textAlign = "center"; c.textBaseline = "middle";
      const rows = [""];
      for (const word of text.split(/\s+/)) {
        const next = `${rows.at(-1)} ${word}`.trim();
        if (c.measureText(next).width > W * 0.82 && rows.at(-1)) rows.push(word);
        else rows[rows.length - 1] = next;
      }
      const wide = Math.min(W * 0.92, Math.max(...rows.map((r) => c.measureText(r).width)) + size), tall = rows.length * size * 1.2 + size * 0.5;
      c.fillStyle = fill; c.beginPath(); c.roundRect((W - wide) / 2, y - tall / 2, wide, tall, size / 2); c.fill();
      c.fillStyle = ink;
      rows.forEach((r, i) => c.fillText(r, W / 2, y + (i - (rows.length - 1) / 2) * size * 1.2, W * 0.86));
    };
    band(ad.headline, H * 0.15, unit * 0.07, "rgba(0,0,0,.6)", "#fff");
    band(ad.price, H * 0.73, unit * 0.055, "#ffc233", "#151826");
    band(ad.action, H * 0.81, unit * 0.045, "#fff", "#151826");
    return sheet.toDataURL("image/png").split(",")[1];
  }
  // "Put these people beside the table": the attached photos are people to add to the open picture.
  const people = (text) => /\b(put|place|add|insert)\s+((these|this|the|my|both|all|two|three|2|3)\s+){0,2}(attached\s+)?(people|person|man|woman|men|women|models?|guys?|lady|ladies|team|them|him|her)\b/i.test(text);
  globalThis.adPrompt = { read, people, place, words, protect, exact };
})();
