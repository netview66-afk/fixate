// Landing page: the before and after slider, and the scroll story.
(() => {
  const $ = (id) => document.getElementById(id);
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const canvas = (w, h) => Object.assign(document.createElement("canvas"), { width: w, height: h });
  const shape = (g, color, path) => { g.fillStyle = color; g.beginPath(); path(); g.fill(); };
  const circle = (g, color, x, y, r) => shape(g, color, () => g.arc(x, y, r, 0, 7));
  const rect = (g, color, x, y, w, h, r = 0) => shape(g, color, () => g.roundRect(x, y, w, h, r));

  function start() {
    // The sample video plays only while on screen, and stays stopped if asked or if motion is reduced.
    const clip = $("ad"), button = $("play");
    let stopped = still.matches, seen = false;
    const sync = () => { if (seen && !stopped) clip.play().catch(() => {}); else clip.pause(); button.textContent = stopped ? "Play" : "Pause"; };
    button.onclick = () => { stopped = !stopped; sync(); };
    new IntersectionObserver(([e]) => { seen = e.isIntersecting; sync(); }, { threshold: 0.3 }).observe(clip);
    sync();

    const split = $("split");
    split.oninput = () => split.parentElement.style.setProperty("--at", `${split.value}%`);

    // Demo: uneven slices of a finished ad close up as the story beside it scrolls.
    const view = $("demo"), box = $("made"), art = canvas(832, 1472), grey = canvas(832, 1472);
    const photo = new Image();
    const steps = [...box.querySelectorAll(".step")];
    // Each column: width share, where it is cut, how far its top and bottom pieces start away, and when they set off.
    const COLUMNS = [
      { w: 0.21, cut: 0.62, up: 150, down: 60, wait: 0.12 },
      { w: 0.3, cut: 0.34, up: 55, down: 200, wait: 0 },
      { w: 0.24, cut: 0.71, up: 210, down: 110, wait: 0.06 },
      { w: 0.25, cut: 0.47, up: 95, down: 165, wait: 0.18 },
    ];
    const paintArt = () => {
      if (!photo.naturalWidth) return;
      art.getContext("2d").drawImage(photo, 0, 0, 832, 1472);
      const g = grey.getContext("2d");
      g.globalCompositeOperation = "source-over";
      g.drawImage(art, 0, 0);
      g.globalCompositeOperation = "saturation";
      rect(g, "#808080", 0, 0, 832, 1472);
    };
    // Sample words drawn over the finished photo, at the same offset as the pieces.
    const offer = (g, head, price) => {
      if (!head) return;
      const x = 120 + 416, top = 215;
      const shade = g.createLinearGradient(0, top + 1190, 0, top + 1472);
      shade.addColorStop(0, "#14090400");
      shade.addColorStop(1, "#140904e6");
      g.globalAlpha = head;
      g.fillStyle = shade;
      g.fillRect(120, top + 1190, 832, 282);
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillStyle = "#fff";
      g.font = "800 76px Bricolage, sans-serif";
      g.fillText("The Desert Edit", x, top + 1325 + (1 - head) * 30);
      g.globalAlpha = price;
      rect(g, "#ffc233", x - 130, top + 1377 + (1 - price) * 30, 260, 70, 35);
      g.fillStyle = "#151826";
      g.font = "700 42px Bricolage, sans-serif";
      g.fillText("$29", x, top + 1414 + (1 - price) * 30);
      g.globalAlpha = 1;
    };
    const paint = () => {
      const travel = box.offsetHeight - innerHeight;
      // Follows the scroll both ways, so scrolling back breaks the picture apart again.
      const most = still.matches ? 1 : Math.min(1, Math.max(0, -box.getBoundingClientRect().top / travel));
      const g = view.getContext("2d"), build = Math.min(1, most / 0.66), colour = Math.max(0, (build - 0.7) / 0.3);
      g.clearRect(0, 0, view.width, view.height);
      let sx = 0;
      COLUMNS.forEach((c, i) => {
        const sw = c.w * 832, k = Math.min(1, Math.max(0, (build - c.wait) / (1 - c.wait)));
        const apart = (1 - k) ** 3, gap = (i - 1.5) * 26 * apart;
        for (const [y, h, shift] of [[0, c.cut * 1472, -c.up], [c.cut * 1472, (1 - c.cut) * 1472, c.down]]) {
          // A seam between the two pieces closes last; a slight overlap hides hairlines.
          const dx = 120 + sx + gap, dy = 215 + y + shift * apart;
          for (const [image, alpha] of [[grey, 1], [art, colour]]) {
            g.globalAlpha = alpha;
            g.drawImage(image, sx, y, sw, h, dx, dy, sw + 1, h + 1);
          }
        }
        sx += sw;
      });
      g.globalAlpha = 1;
      // Once the picture is whole, the command types itself, then the words land on the picture.
      const ask = "Add a headline and price", typed = Math.min(1, Math.max(0, (most - 0.68) / 0.14));
      $("typed").textContent = ask.slice(0, Math.round(typed * ask.length));
      $("prompt").classList.toggle("show", most > 0.66);
      $("prompt").classList.toggle("sent", most > 0.84);
      offer(g, Math.min(1, Math.max(0, (most - 0.84) / 0.06)), Math.min(1, Math.max(0, (most - 0.89) / 0.06)));
      const middle = innerHeight * (innerWidth > 860 ? 0.5 : 0.78);
      let near = 0;
      steps.forEach((s, i) => { if (s.getBoundingClientRect().top < middle) near = i; });
      steps.forEach((s, i) => s.classList.toggle("on", i === near));
    };
    let queued = false;
    const update = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; paint(); }); } };
    addEventListener("scroll", update, { passive: true });
    addEventListener("resize", update);
    photo.onload = () => { paintArt(); paint(); };
    photo.src = "sample-fox.jpg";
    box.classList.add("live");
    paint();
  }
  document.fonts.load("800 40px Bricolage", "$").then(start, start);
})();
