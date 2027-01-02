// Ad pieces (buttons, badges, banners) and one-click alignment. Each piece is an ordinary layer, so it animates and exports.
(() => {
  const panel = document.createElement("details");
  panel.open = false; // closed, so the selected layer's settings come first
  panel.innerHTML = `<summary>Ad tools</summary>
<p><select id="pieceShape" aria-label="Piece"><option value="pill">Button</option><option value="burst">Price burst</option><option value="banner">Banner</option><option value="fade">Bottom fade (behind text)</option></select>
<input id="pieceWords" maxlength="30" placeholder="Shop now" aria-label="Words on it"></p>
<p><label>Fill <input id="pieceFill" type="color" value="#e0162b"></label> <label>Words <input id="pieceInk" type="color" value="#ffffff"></label> <button id="pieceAdd" type="button">Add (free)</button></p>
<p><button id="pieceSet" type="button" hidden>Update selected piece</button></p>
<p role="group" aria-label="Animate the selected layer (video)">${[["pop", "Pop in"], ["fade", "Fade in"], ["rise", "Rise up"], ["pulse", "Pulse"]].map(([k, t]) => `<button type="button" data-move="${k}">${t}</button>`).join(" ")}</p>
<p role="group" aria-label="Align the selected layer">${["Left", "Centre", "Right", "Top", "Middle", "Bottom"].map((a) => `<button type="button" data-align="${a.toLowerCase()}">${a}</button>`).join(" ")}</p>`;
  document.querySelector(".inspector").append(panel);
  const $id = (id) => document.getElementById(id), note = (text) => ($id("note").textContent = text);

  function picture(shape, words, fill, ink) {
    const c = document.createElement("canvas");
    const [w, h] = { pill: [640, 180], burst: [500, 500], banner: [1000, 200], fade: [1000, 500] }[shape];
    Object.assign(c, { width: w, height: h });
    const x = c.getContext("2d");
    x.fillStyle = fill;
    x.beginPath();
    if (shape === "pill") x.roundRect(0, 0, w, h, h / 2);
    else if (shape === "burst") for (let i = 0; i < 40; i++) x.lineTo(250 + Math.cos((i * Math.PI) / 20) * (i % 2 ? 210 : 250), 250 + Math.sin((i * Math.PI) / 20) * (i % 2 ? 210 : 250));
    else x.rect(0, 0, w, h);
    if (shape === "fade") {
      const g = x.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, `${fill}00`);
      g.addColorStop(1, `${fill}e6`);
      x.fillStyle = g;
    }
    x.fill();
    if (words && shape !== "fade") {
      Object.assign(x, { fillStyle: ink, textAlign: "center", textBaseline: "middle" });
      const room = shape === "burst" ? 340 : w * 0.82;
      x.font = "bold 90px system-ui, sans-serif";
      x.font = `bold ${Math.min(90, (90 * room) / x.measureText(words).width)}px system-ui, sans-serif`;
      x.fillText(words, w / 2, h / 2);
    }
    return c;
  }

  // What the fields say, as a piece that can be drawn now and changed later.
  function read() {
    const shape = $id("pieceShape").value;
    const words = $id("pieceWords").value.trim() || (shape === "pill" ? "Shop now" : shape === "burst" ? "50% OFF" : "");
    const piece = { shape, words, fill: shape === "fade" ? "#000000" : $id("pieceFill").value, ink: $id("pieceInk").value };
    const art = picture(shape, words, piece.fill, piece.ink);
    return { piece, art, name: shape === "fade" ? "fade" : words || shape };
  }
  $id("pieceAdd").onclick = async () => {
    const { W, H } = layers.size();
    if (!W) return note("Open a photo or video first.");
    const { piece, art, name } = read();
    const spot = { pill: { y: H * 0.85, width: W * 0.45 }, burst: { x: W * 0.8, y: H * 0.18, width: W * 0.28 }, banner: { y: H * 0.12, width: W }, fade: { y: H - (W * art.height) / art.width / 2, width: W } }[piece.shape];
    try {
      await layers.add(art.toDataURL(), name, { ...spot, piece });
      note("Added as its own layer. No credits used.");
    } catch (e) { note(e.message); }
  };
  $id("pieceSet").onclick = async () => {
    if (!layers.selectedLayer()?.piece) return note("Select a button, burst or banner first.");
    const { piece, art, name } = read();
    await layers.repaint(art.toDataURL(), piece, name);
    note("Updated. No credits used.");
  };
  // Choosing a piece fills the fields with its words and colours.
  let shown;
  new MutationObserver(() => {
    const l = layers.selectedLayer();
    $id("pieceSet").hidden = !l?.piece;
    if (l?.piece && l.id !== shown) for (const [id, key] of [["pieceShape", "shape"], ["pieceWords", "words"], ["pieceFill", "fill"], ["pieceInk", "ink"]]) $id(id).value = l.piece[key];
    shown = l?.id;
  }).observe($id("layerList"), { childList: true });
  for (const b of panel.querySelectorAll("[data-move]")) b.onclick = () => note(layers.quick(b.dataset.move) ? "Animated from this moment. Press play. No credits used." : "Open a video and select a layer first.");
  for (const b of panel.querySelectorAll("[data-align]")) b.onclick = () => { if (!layers.align(b.dataset.align)) note("Select a layer first."); };
})();
