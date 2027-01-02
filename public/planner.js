// One box for any request: plan it, show previews and the cost, then run the steps in order.
(() => {
  let steps = [], started, working = false, recent = [], changedPicture = false, answer, turn = 0;
  const say = (t) => ($("note").textContent = t);
  const clear = () => { steps = []; $("askPlan").hidden = true; };
  window.isWorking = () => working || busy;
  window.stopWaiting = () => answer?.(false);
  const price = (s) => (s.type === "adpic" ? info.photo : s.type === "advideo" ? info.video : s.type === "people" ? info.photo : s.type === "exact" ? info.exact : s.type === "add" ? info.photo : s.type === "edit" ? (isVideo() ? Math.ceil(info.video * (video.duration > 10.5 ? 1.5 : 1)) : info.photo)
    : (s.type === "place" && s.target) || s.type === "printed" ? info.locate
    : s.type === "select" && !layers.found(s.target) ? info.photo : 0);
  const words = (s) => s.type === "tool" ? tools.says(s) : s.type === "printed" ? `In the picture, change “${s.find}”${s.words ? ` to “${s.words}”` : ""}${s.color ? ` (colour ${s.color})` : ""}`
    : s.type === "select" ? `Make the ${s.target} ${s.effect}`
    : s.type === "text" ? `Add the words “${s.command}”`
    : s.type === "place" ? (s.target ? `Put ${s.name} ${s.where} the ${s.target}${s.follow ? " and follow it" : ""}` : `Make ${s.name} follow what is under it`)
    : s.command;
  const label = (s) => words(s) + (price(s) ? ` (${price(s)} credits)` : " (free)");

  const isBase = (s) => s.type === "exact" || s.type === "edit";
  // What the last run changed, so one "undo" can take all of it back.
  let lastRun = null;
  const isAI = (s) => ["edit", "add", "select", "adpic"].includes(s.type);

  // Exact edits are shown before paying: the settings previewed here are the ones applied.
  async function prepare(todo) {
    if (!todo.some((s) => s.type === "exact")) return;
    const still = snapshot(isVideo() ? video : $("photo")).toDataURL("image/jpeg", 0.9).split(",")[1];
    const ops = [];
    let afterAI = false;
    for (const s of todo) {
      if (s.type === "edit") afterAI = true;
      if (s.type !== "exact") continue;
      const out = await api("/api/studio/plan", { prompt: s.command, kind: isVideo() ? "video" : "photo" });
      if (!out.ops.length) throw new Error(`“${s.command}” can’t be done as an exact edit. Try other words. Nothing was charged.`);
      s.ops = out.ops;
      ops.push(...out.ops);
      const look = await api("/api/studio/preview", { data: still, ops });
      s.preview = source(look);
      s.previewNote = [out.ops.some((o) => ["trim", "speed", "mute"].includes(o.op)) && "Timing and sound changes don’t show in a still.",
        afterAI && "Shown without the AI change above."].filter(Boolean).join(" ");
    }
  }
  function item(s) {
    const li = document.createElement("li"), cost = price(s);
    li.append(words(s), " ", Object.assign(document.createElement("span"), { className: cost ? "cost" : "cost free", textContent: cost ? `${cost} credits` : "Free" }));
    if (s.preview) li.append(Object.assign(document.createElement("img"), { src: s.preview, alt: `Preview: ${s.command}` }));
    // The full scene is there for anyone who wants it, without filling the chat.
    if (s.type === "adpic") {
      const more = document.createElement("details");
      more.append(Object.assign(document.createElement("summary"), { textContent: "Show the full scene" }), s.ad.scene);
      li.append(more);
    }
    if (s.previewNote) li.append(Object.assign(document.createElement("small"), { textContent: s.previewNote }));
    return li;
  }

  // Makes the result the working file, so the next step builds on it. "Undo" brings the old one back.
  async function keepResult() {
    const button = [...$("result").querySelectorAll("button")].find((b) => b.textContent === "Keep and continue editing");
    if (!button) return false;
    await button.onclick();
    for (let i = 0; i < 300; i++) {
      const ready = isVideo() ? video.readyState >= 2 && Number.isFinite(video.duration) : $("photo").complete && $("photo").naturalWidth;
      if (ready && file) { started = file; return true; }
      await new Promise((r) => setTimeout(r, 100));
    }
    return false;
  }

  // Finished ads are rendered on the server from the open file and offered as downloads.
  const adOut = Object.assign(document.createElement("ul"), { id: "adOut" });
  $("note").after(adOut);
  let adNote = "";
  async function makeAd(s) {
    if (file.size > 30e6) return say("Ads can be made from files up to 30 MB."), false;
    const ext = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov" }[file.type.split(";")[0]];
    if (!ext) return say("Ads can be made from JPG, PNG, WebP, MP4, WebM or MOV files."), false;
    const name = `upload.${ext}`;
    const data = await new Promise((done, fail) => { const r = new FileReader(); r.onload = () => done(r.result.split(",")[1]); r.onerror = fail; r.readAsDataURL(file); });
    try {
      say("Making your ad…");
      const plan = await api("/api/make/plan", { prompt: s.command, names: [name] });
      if (!plan.recipe) return say(plan.question), false;
      const out = await api("/api/make/run", { recipe: plan.recipe, files: [{ name, data }] });
      adOut.replaceChildren(...out.results.map((r) => {
        const li = document.createElement("li"), bytes = Uint8Array.from(atob(r.data), (c) => c.charCodeAt(0));
        li.append(Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([bytes])), download: r.name, textContent: `Download ${r.name}` }));
        return li;
      }));
      adNote = [out.results.length ? "Done. Check the words and prices, then download." : "Nothing was made.", layers.context().layers.length ? "Layers added in the editor are not included." : "", ...out.failed, ...out.warnings].filter(Boolean).join(" ");
      say(adNote);
      return out.results.length > 0;
    } catch (e) { say(e.message); return false; }
  }

  // The ad asked for in the prompt box: a scene around the product, then words, or a short video.
  async function adStep(s, chained) {
    const { ad, shape } = s;
    try {
      if (s.type === "adpic") {
        say("Making the ad picture…");
        const out = await api("/api/studio/edit", { kind: "photo", check: true, mime: "image/jpeg", data: await adPrompt.place(s.product, shape),
          prompt: `This is a product on a blank white canvas. Replace all of the white, including the margins, with this scene: ${ad.scene}. Keep the product exactly as it is, the same size and place, with a natural shadow. Add no words, logos or people.` });
        const safe = await adPrompt.protect(s.product, shape, `data:${out.mime};base64,${out.data}`);
        show(safe ? { ...out, mime: "image/jpeg", data: safe } : out, "photo");
        const warn = [!safe && "Your product photo has a busy background, so compare the product closely.", out.faults?.length && `Please check: ${out.faults.join("; ")}.`].filter(Boolean).join(" ");
        dropProduct(s.product);
        if (!(await keepResult())) return false;
        if (!chained) for (const [text, y] of [[ad.headline, 0.12], [ad.price, 0.84], [ad.action, 0.92]]) if (text) await layers.place({ text, x: 0.5, y });
        say(`${chained ? "Check the picture before the video is made." : `Done.${safe ? " Your product's own pixels are on top." : ""} ${ad.headline ? "Say “a bit smaller” or drag the words, free." : ""}`} ${warn}`);
        return true;
      }
      say("Making the video. This can take a few minutes…");
      const data = await new Promise((done, fail) => { const r = new FileReader(); r.onload = () => done(r.result.split(",")[1]); r.onerror = fail; r.readAsDataURL(file); });
      const out = await api("/api/studio/advideo", { mime: file.type, data, motion: ad.motion, aspect: shape.aspect, overlay: await adPrompt.words(ad, shape) });
      show(out, "video");
      say("Done. Watch it through and check the product before you post it.");
      return true;
    } catch (e) { say(e.message); return false; }
  }

  // A step that moves something already there.
  const moves = (s) => s.type === "place" || (s.type === "layer" && /^move /i.test(s.command));

  async function step(s, chained) {
    if (s.type === "ad") return makeAd(s);
    if (s.type === "tool") return tools.run(s);
    if (s.type === "adpic" || s.type === "advideo") return adStep(s, chained);
    if (s.type === "people") {
      const read = (f) => new Promise((done, fail) => { const r = new FileReader(); r.onload = () => done({ mime: f.type, data: r.result.split(",")[1] }); r.onerror = fail; r.readAsDataURL(f); });
      try {
        say("Putting them in the scene…");
        const out = await api("/api/studio/compose", { ...(await read(file)), people: await Promise.all(s.people.map(read)), note: s.note, agreed: true });
        show(out, "photo");
        s.people.forEach(dropProduct);
        say("Done. Compare faces and clothes with the originals before using it.");
        return true;
      } catch (e) { say(e.message); return false; }
    }
    if (s.type === "exact") {
      // Already previewed and approved with the price.
      last = pending = s.ops;
      await $("runPlan").onclick();
      if (!$("note").textContent.startsWith("Done")) return false;
      return chained ? keepResult() : true;
    }
    // A tapped spot goes with the AI step: as the place for a new item, or as the thing an edit is about.
    let todo = s;
    if (s.spot && moves(s)) return layers.moveTo(s.name ?? s.command.replace(/^move /i, "").replace(/\s+(to|left|right|up|down)\b.*$/i, ""), s.spot);
    if (s.spot && s.type === "add") { area.show(isVideo() ? video : $("photo")); area.place(s.spot); }
    else if (s.spot) todo = { ...s, command: `${s.command}\nThe spot meant is ${Math.round(s.spot.x * 100)}% from the left and ${Math.round(s.spot.y * 100)}% from the top. If something is moved or added, its centre must be exactly there.` };
    const ran = await layers.run(todo);
    if (s.spot && s.type === "add") area.reset();
    if (!ran) return false;
    return chained && s.type === "edit" ? keepResult() : true;
  }

  // Waits for the person to look at an AI result before the next paid step.
  const check = (next) => new Promise((done) => {
    say("");
    $("checkText").textContent = `Check the result. Next: ${label(next)}`;
    $("checkBox").hidden = false;
    answer = (ok) => { answer = undefined; $("checkBox").hidden = true; done(ok); };
  });
  $("checkGo").onclick = () => answer?.(true);
  $("checkStop").onclick = () => answer?.(false);

  // The button, total and balance always match the ticked steps.
  let balance = null;
  const funds = Object.assign(document.createElement("p"), { className: "funds" });
  const freeOnly = Object.assign(document.createElement("button"), { type: "button", className: "freeOnly" });
  $("askRun").after(freeOnly, funds);
  const ticks = () => [...$("askSteps").querySelectorAll("input.use")];
  let asked = 0;
  async function offer(need) {
    const mine = ++asked;
    const card = need > 0 ? await globalThis.topUp?.box(need) : null;
    if (mine !== asked) return; // the ticks changed while prices loaded
    $("askPlan").querySelector(".topup")?.remove();
    if (card) $("askPlan").append(card);
  }
  globalThis.topUp?.watch((credits) => {
    if (balance === null || $("askPlan").hidden || credits === balance) return;
    balance = credits;
    totals();
  });
  function totals() {
    const boxes = ticks(), chosen = steps.filter((_, i) => boxes[i]?.checked ?? true);
    const total = chosen.reduce((sum, s) => sum + price(s), 0), free = steps.filter((s) => !price(s)).length;
    const short = balance !== null && total > balance;
    $("askRun").textContent = total ? `Continue · ${total} credits` : "Continue (free)";
    $("askRun").disabled = !chosen.length || short;
    freeOnly.hidden = !free || !total;
    freeOnly.textContent = `Do only the free ${free === 1 ? "step" : "steps"}`;
    funds.textContent = balance === null ? "" : short ? `You have ${balance} credits. Untick a step, or top up below.` : `You have ${balance} credits.`;
    offer(short ? total - balance : 0);
    say(total ? `${total} credits in total. Nothing is charged until you continue.` : chosen.length ? "These steps are free." : "Tick at least one step.");
  }
  $("askSteps").addEventListener("change", totals);
  freeOnly.onclick = () => { ticks().forEach((b, i) => (b.checked = !price(steps[i]))); run(); };

  // The conversation the planner is given, so "yes, do that" or "a bit more" mean something.
  const remember = (who, text) => (recent = [...recent, `${who}: ${text}`].slice(-6));

  // A smaller copy is enough to see what changed.
  async function shrink(src) {
    const img = new Image();
    img.src = src;
    await img.decode();
    const k = Math.min(1, 768 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = Object.assign(document.createElement("canvas"), { width: Math.round(img.naturalWidth * k), height: Math.round(img.naturalHeight * k) });
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.85).split(",")[1];
  }
  const shrinkFile = async (f) => {
    const url = URL.createObjectURL(f);
    try { return await shrink(url); } finally { URL.revokeObjectURL(url); }
  };

  // Looks at the finished picture and replies, unless the person has already moved on.
  async function review(before, after, asked, lead, tail) {
    const mine = turn, waiting = $("note").textContent;
    try {
      const out = await api("/api/studio/review", { before: await before, after: await after(), request: asked });
      if (mine !== turn || $("note").textContent !== waiting) return;
      say([lead, out.say, tail].filter(Boolean).join(" "));
      remember("You replied", out.say);
    } catch {} // the plain reply already there is enough
  }

  async function run() {
    if (working || busy || !steps.length) return;
    if (file !== started) return clear();
    working = true;
    turn++;
    // The picture as it was, kept for comparing afterwards.
    const before = !isVideo() && steps.some((s) => s.type === "edit") ? shrinkFile(file).catch(() => null) : null;
    // Paid plans can have steps unticked before running.
    const boxes = [...$("askSteps").querySelectorAll("input.use")];
    const todo = steps.filter((_, i) => boxes[i]?.checked ?? true), cautions = [];
    if (!todo.length) { working = false; return say("Tick at least one step."); }
    const show = playback.plan(todo.map(label));
    clear();
    const before_ = { layers: layers.depth(), base: history.length };
    lastRun = null;
    let done = 0, stopped = false;
    try {
      for (const [i, s] of todo.entries()) {
        const cost = price(s);
        if (file !== started || !(await show.step(i, () => step(s, todo.length > 1)))) break;
        if (layers.warning() && (s.type === "place" || s.type === "printed")) cautions.push(layers.warning());
        changedPicture = isBase(s);
        done++;
        const next = todo.slice(i + 1).find((n) => price(n));
        if (next && cost && isAI(s) && $("pauseAI").checked && !(await check(todo[i + 1]))) { stopped = true; break; }
      }
      lastRun = { ...before_, afterLayers: layers.depth(), afterBase: history.length };
      if (done === todo.length && todo[0].type === "ad") say(adNote);
      else if (done === todo.length && todo[0].type === "adpic") {} // the ad steps say what to check
      else if (done === todo.length) {
        // Say what was asked for. The assistant does not look at the result, so it does not claim how it turned out.
        const asked = todo.map((s) => words(s).split("\nThe spot meant")[0].replace(/[.\s]+$/, "")).join("; ");
        if (todo.length === 1 && todo[0].type === "edit") say(`Here is your edit. I asked for: ${asked}. Compare it with your original, and choose “Keep and continue editing” if you like it.`);
        else if (todo.length > 1 || !isBase(todo[0])) say([`Done: ${asked}. Type “undo” to step back.`, ...cautions].join(" "));
        remember("You did", asked);
        if (before && todo.some((s) => s.type === "edit")) {
          const single = todo.length === 1;
          review(before, () => (single ? shrink($("result").querySelector("img").src) : shrinkFile(file)), asked,
            single ? "Here is your edit." : "Here is your result.", single ? "" : "Type “undo” to step back.");
        }
      } else if (stopped) say(`Stopped after step ${done}. Later steps were not run or charged.`);
      else say(`Stopped at step ${done + 1}: ${label(todo[done])}. Later steps were not run or charged. ${$("note").textContent}`);
    } finally {
      working = false;
    }
  }

  // 5, 10 or 15 seconds, whichever is nearest to what was typed.
  const length = (text) => Math.min(15, Math.max(5, Math.round(Number(text.match(/\b(\d{1,2})[\s-]*(?:s|secs?|seconds?)\b/i)?.[1] ?? 5) / 5) * 5));

  // "Animate this for 10 seconds": the open photo becomes the video.
  async function animate(prompt) {
    const seconds = length(prompt), cost = info.video * (seconds / 5), picture = file;
    if (!(await askUser(`Turn this photo into a ${seconds} second video?`, { text: `It costs ${cost} credits. Layers you added are not included. Check the product in the video.`, ok: `Spend ${cost} credits` }))) return say("Nothing was made or charged.");
    clear();
    working = true;
    say("Making the video. This can take a few minutes…");
    try {
      const shown = await createImageBitmap(picture), wide = shown.width > shown.height;
      const sheet = Object.assign(document.createElement("canvas"), { width: 2, height: 2 });
      const data = await new Promise((done, fail) => { const r = new FileReader(); r.onload = () => done(r.result.split(",")[1]); r.onerror = fail; r.readAsDataURL(picture); });
      const made = await api("/api/studio/advideo", { mime: picture.type, data, seconds, motion: prompt.slice(0, 200), aspect: wide ? "16:9" : "9:16", overlay: sheet.toDataURL("image/png").split(",")[1] });
      show(made, "video");
      $("ask").value = "";
      say("Here is your video. Watch it through and check the product before you post it.");
    } catch (e) { say(e.message); } finally { working = false; }
  }

  // A new scene for a product photo keeps the real product: only what is around it is generated.
  async function scene(prompt) {
    if (!(await askUser("Make a new scene around your product?", { text: `It costs ${info.photo} credits. Your product's own pixels stay. It is centred in the new picture.`, ok: `Spend ${info.photo} credits` }))) return say("Nothing was made or charged.");
    clear();
    working = true;
    try {
      const shown = await createImageBitmap(file), r = shown.width / shown.height;
      const [width, height, aspect] = r > 1.3 ? [1920, 1080, "16:9"] : r < 0.7 ? [1080, 1920, "9:16"] : r < 0.9 ? [1080, 1350, "4:5"] : [1080, 1080, "1:1"];
      if (await adStep({ type: "adpic", product: file, shape: { width, height, aspect }, ad: { scene: prompt, headline: "", price: "", action: "" } })) $("ask").value = "";
    } catch (e) { say(e.message); } finally { working = false; }
  }
  const NEW_SCENE = /^(please )?((put|place|show) (it|this|(my|the) product) (on|in|at|beside|next to) |(give (it|this) )?a new (background|scene)|(change|replace) the background (to|with) )/i;
  const ANIMATE = /^(please )?(animate (it|this)|(make|turn) (it|this) (in)?to a video|make a video of (it|this))\b/i;

  const AD_WORDS = /\b(ad|ads|advert|advertisement|commercial|banner|poster|flyer|cover|header|leaderboard)\b/i;
  const OWN_BANNER = /^(please )?(make|create|design|turn)\b.*\b(banner|facebook cover|header|leaderboard)\b/i;
  const toData = (blob) => new Promise((done, fail) => { const r = new FileReader(); r.onload = () => done(r.result.split(",")[1]); r.onerror = fail; r.readAsDataURL(blob); });
  const said = (ad) => [ad.headline, ad.price, ad.action].filter(Boolean).map((t) => `“${t}”`).join(", ");

  // A finished ad from words alone: the words are planned (free), then the picture or video is made.
  async function newAd(prompt) {
    const moving = /\b(video|commercial)\b/i.test(prompt);
    if (moving && askedSeconds(prompt) > 15 && !adReference.wants(prompt)) return longAd(prompt);
    let shape = banners.size(prompt);
    if (moving) shape = /\b(wide|landscape|16:9)\b/i.test(prompt) ? { width: 1920, height: 1080 } : { width: 1080, height: 1920 };
    const seconds = length(prompt), cost = info.video * (seconds / 5);
    clear();
    working = true;
    let pictured = false;
    try {
      say("Planning your ad…");
      const ad = await api("/api/studio/adplan", { about: prompt });
      if (!(await askUser(moving ? "Make this video ad?" : "Make this ad?", { text: `Words: ${said(ad) || "none"}. ${moving ? `A picture costs ${info.photo} credits. You check it, then a ${seconds} second video costs ${cost} more.` : `A ${shape.width}×${shape.height} ad costs ${info.photo} credits.`} The picture is made by AI and does not show your real product.`, ok: `Spend ${info.photo} credits` }))) return say("Nothing was made or charged.");
      say("Making your ad…");
      const out = await api("/api/studio/create", { aspect: banners.aspect(shape), prompt: `${ad.scene}. No words, letters or logos. Leave calm space for text.` });
      const plain = await (await fetch(source(out))).blob();
      const done = await banners.draw(plain, ad, shape);
      if (file) return say("You added a file while the ad was being made, so it was not opened.");
      history.push(new File([plain], "picture.png", { type: plain.type })); // Undo gives the picture without words
      const picture = new File([done], `ad-${shape.width}x${shape.height}.png`, { type: "image/png" });
      open(picture);
      pictured = true;
      $("ask").value = "";
      if (!moving) return say("Here is your ad. Download it, or press Undo for the picture without words.");
      await $("photo").decode().catch(() => {});
      await new Promise((ready) => setTimeout(ready, 300));
      if (!(await askUser(`Turn this into a ${seconds} second video?`, { text: `It costs ${cost} credits.`, ok: `Spend ${cost} credits`, cancel: "Keep picture only" }))) return say("Your picture is kept. No video was made or charged.");
      say("Making the video. This can take a few minutes…");
      // The video is made from the clean picture, and the words are laid over it so they stay exact.
      const made = await api("/api/studio/advideo", { mime: out.mime, data: out.data, seconds, motion: ad.motion, aspect: banners.aspect(shape), overlay: await adPrompt.words(ad, shape) });
      if (file !== picture) return void show(made, "video");
      history.push(picture);
      open(new File([await (await fetch(source(made))).blob()], "ad.mp4", { type: made.mime }));
      say("Here is your video ad. Watch it through before you post it.");
    } catch (e) {
      say(pictured ? `${e.message} Your picture is kept.` : e.message);
    } finally {
      working = false;
    }
  }

  // A banner from the person's own photo. No AI picture is made, so nothing is charged.
  async function ownBanner(prompt) {
    clear();
    working = true;
    try {
      say("Writing the words…");
      const picture = file;
      const small = Object.assign(document.createElement("canvas"), { width: 768, height: 768 });
      const shown = await createImageBitmap(picture), k = 768 / Math.max(shown.width, shown.height);
      small.width = Math.round(shown.width * k); small.height = Math.round(shown.height * k);
      small.getContext("2d").drawImage(shown, 0, 0, small.width, small.height);
      const ad = await api("/api/studio/adplan", { about: prompt, photo: small.toDataURL("image/jpeg", 0.85).split(",")[1] });
      const shape = banners.size(prompt);
      const done = await banners.draw(picture, ad, shape, true);
      if (file !== picture) return;
      history.push(picture);
      open(new File([done], `banner-${shape.width}x${shape.height}.png`, { type: "image/png" }));
      $("ask").value = "";
      say(`Your banner is ready, free, with ${said(ad) || "no words"}. Press Undo to get your photo back.`);
    } catch (e) { say(e.message); } finally { working = false; }
  }

  // The length asked for, up to a minute. Over 15 seconds the ad is made scene by scene.
  const askedSeconds = (text) => Math.min(60, Number(text.match(/\b(\d{1,2})[\s-]*(?:s|secs?|seconds?)\b/i)?.[1] ?? (/\bminute\b/i.test(text) ? 60 : 0)));

  async function longAd(prompt) {
    const seconds = Math.max(20, Math.round(askedSeconds(prompt) / 5) * 5), wide = /\b(wide|landscape|16:9)\b/i.test(prompt);
    if (!(await askUser(`Make a ${seconds} second ad?`, { text: `It is made scene by scene. First one picture of an item that stands for your business is made for ${info.photo} credits. Then you pick an idea and approve each paid step. It will not show your real product or premises.`, ok: `Spend ${info.photo} credits` }))) return say("Nothing was made or charged.");
    clear();
    working = true;
    try {
      say("Making the lead picture…");
      // One item on plain white is what the scene maker needs to keep it the same in every scene.
      const out = await api("/api/studio/create", { aspect: "1:1", prompt: `One single object or item that best stands for this business, whole, centred, on a plain pure white background, no shadow, no words: ${prompt}` });
      const lead = new File([await (await fetch(source(out))).blob()], "lead.png", { type: out.mime });
      const shape = wide ? { width: 1920, height: 1080, aspect: "16:9" } : { width: 1080, height: 1920, aspect: "9:16" };
      await storyAd.start({ about: prompt, seconds, product: lead, shape, after: $("note"), say, done: (made) => show(made, "video") });
      $("ask").value = "";
    } catch (e) { say(e.message); } finally { working = false; }
  }

  // With no file, the words make a new photo, which then opens like an upload.
  // For a video, that photo is shown first and only animated after a second yes.
  async function create(prompt) {
    if (!prompt) return say("Describe the picture or video you want, or add a photo or video.");
    const moving = /\b(video|clip|animate|animation)\b/i.test(prompt);
    if (moving && askedSeconds(prompt) > 15 && !adReference.wants(prompt)) return longAd(prompt);
    const wide = /\b(wide|landscape|banner|16:9)\b/i.test(prompt);
    const seconds = length(prompt), cost = info.video * (seconds / 5);
    if (!(await askUser(moving ? "Make a picture, then a video?" : "Make a new picture?", { text: moving
      ? `First a picture is made for ${info.photo} credits. You check it, then choose whether to turn it into a ${seconds} second video for ${cost} more. It will not show your real product: for that, cancel and add a photo.`
      : `Make a new picture from your words for ${info.photo} credits? It will not show your real product: for that, cancel and add a photo.`, ok: `Spend ${info.photo} credits` }))) return say("Nothing was made or charged.");
    clear();
    working = true;
    let pictured = false;
    const toFile = async (out, name) => new File([await (await fetch(source(out))).blob()], `${name}.${out.mime.split("/")[1]}`, { type: out.mime });
    try {
      say("Making your picture…");
      // Video comes in two shapes only, so its picture is tall unless a wide one was asked for.
      const out = await api("/api/studio/create", { prompt: moving && !wide ? `${prompt} (vertical)` : prompt });
      const picture = await toFile(out, "created");
      if (file) return say("You added a file while the picture was being made, so the picture was not opened.");
      open(picture);
      pictured = true;
      $("ask").value = "";
      if (!moving) return say("Here is your picture. Type what to change, or download it.");
      // Give the picture time to appear before asking.
      await $("photo").decode().catch(() => {});
      await new Promise((done) => setTimeout(done, 300));
      if (!(await askUser(`Turn this picture into a ${seconds} second video?`, { text: `It costs ${cost} credits.`, ok: `Spend ${cost} credits`, cancel: "Keep picture only" }))) return say("Your picture is kept. No video was made or charged.");
      say("Making the video. This can take a few minutes…");
      const clear1 = document.createElement("canvas"); // no words to lay over the video
      clear1.width = clear1.height = 2;
      const made = await api("/api/studio/advideo", { mime: out.mime, data: out.data, seconds, motion: prompt.slice(0, 200), aspect: wide ? "16:9" : "9:16", overlay: clear1.toDataURL("image/png").split(",")[1] });
      if (file !== picture) return void show(made, "video"); // they moved on: offer it as a download
      history.push(picture);
      open(await toFile(made, "created"));
      say("Here is your video. You can add text, captions and music, or download it.");
    } catch (e) {
      say(pictured ? `${e.message} Your picture is kept.` : e.message);
    } finally {
      working = false;
    }
  }

  $("askGo").onclick = async () => {
    turn++;
    if (working || busy) return;
    const prompt = $("ask").value.trim();
    // A request with more than one part goes to the planner, so nothing is dropped.
    const more = /\b(then|follow|put|place|crop|remove|trim|captions?|onto|on the)\b|,/i.test(prompt);
    // Brand kit requests are done here: free, and no sign-in needed.
    const panel = /\bbrand ads?\b/i.test(prompt) ? "brandBox" : /\b(other countries|locali[sz]e)\b/i.test(prompt) ? "locBox" : "";
    if (panel) { clear(); $(panel).open = true; $(panel).scrollIntoView(); return say("Fill in the details below."); }
    if (!file && info?.ready && AD_WORDS.test(prompt)) return void (await newAd(prompt));
    if (file && !isVideo() && info?.ready && OWN_BANNER.test(prompt) && !layers.timeline.layers().length) return void (await ownBanner(prompt));
    if (!(file && adPrompt.read(prompt)) && adTemplate.read(prompt)) return clear();
    const branded = layers.brand(prompt);
    if (branded) { clear(); return void (await playback.plan(["Add from your brand kit (free)"]).step(0, async () => await branded)); }
    const tint = file && layers.textColour(prompt);
    if (tint) {
      clear(); changedPicture = false;
      if (await playback.plan(["Change the text colour (free)"]).step(0, tint)) say("Done. Type “undo” to step back.");
      return;
    }
    const look = textStyle.parse(prompt);
    if (look && file && !more) {
      clear(); changedPicture = false;
      if (!layers.aimAt(prompt)) return;
      if (await playback.plan(["Change the text style (free)"]).step(0, () => layers.restyle(look))) say("Done. Type “undo” to step back.");
      return;
    }
    if (/^undo( that| it| the last (thing|change|step))?$/i.test(prompt)) {
      clear();
      // Straight after a run, take the whole run back; after anything done by hand, one step as usual.
      const run_ = lastRun;
      lastRun = null;
      if (run_ && run_.afterLayers === layers.depth() && run_.afterBase === history.length && (run_.afterLayers > run_.layers || run_.afterBase > run_.base)) {
        for (let n = layers.depth() - run_.layers; n > 0; n--) layers.stepBack();
        if (history.length > run_.base) { const first = history[run_.base]; history.length = run_.base; open(first); }
      } else $("undoLayer").click();
      return say("Undone.");
    }
    if (!file && info?.ready) return void (await create(prompt));
    if (!info?.ready || !file) return say(!file ? "Add a photo or video first." : info ? "The AI editor is not available right now. Manual tools still work." : "Sign in to use the AI editor.");
    if (!isVideo() && ANIMATE.test(prompt)) return void (await animate(prompt));
    // Only with a clear or one-colour background, and no layers that "it" could mean.
    if (!isVideo() && NEW_SCENE.test(prompt) && !layers.timeline.layers().length && (await adPrompt.exact(file).catch(() => false))) return void (await scene(prompt));
    if (isVideo() && /^(please )?add( some| the| a)? (music|voice ?over|sound)$/i.test(prompt)) { clear(); $("soundBox").open = true; $("soundBox").scrollIntoView(); return say("Choose your sound below, then “Apply sound”."); }
    if (/^(please )?(add|create|make|generate)( the| some)? (captions|subtitles)$/i.test(prompt)) { clear(); return $("capMake").click(); }
    if (isVideo() && /^(please )?remove( the)? (video )?background$/i.test(prompt)) { clear(); $("cutBox").open = true; $("cutBox").scrollIntoView(); return say("Choose a new background below, then “Preview and record”. This finds people only."); }
    if (!prompt) return say("Type what to change.");
    clear();
    adOut.replaceChildren();
    working = true;
    started = file;
    const people = adPrompt.people(prompt) ? adPeople() : [];
    say("Planning…");
    try {
      if (people.length) {
        if (isVideo() || people.length > 3) return say(isVideo() ? "Adding people works on photos only." : "Attach up to 3 people.");
      }
      let request = !people.length && adPrompt.read(prompt), ref, brief;
      let adSteps;
      if (adReference.wants(prompt)) {
        ref = await adReference.sort(prompt, adImages(), adVideos());
        brief = await adReference.study(ref, $("note"), say);
        if (!brief) return say("Nothing was made.");
        // A moving reference gives a video unless the owner asked for a picture.
        const moving = !/\b(photo|picture|poster|flyer) ad\b/i.test(prompt) && !ref.reference?.type.startsWith("image");
        const length = /\d\s*(s\b|sec|second)/i.test(prompt) ? "" : ` ${Math.min(60, Number(brief.match(/length[^\d]{0,30}(\d{1,2})/i)?.[1]) || 15)} seconds`;
        request = adPrompt.read(`${prompt.replace(/https:\S+/g, "")} ${moving ? `video${length} ` : ""}ad for my product`);
      }
      if (request?.seconds) {
        const product = ref?.product ?? adProduct();
        if (!product) return say("Attach a photo of your product first.");
        // The first photo is the product. A second one, if attached, is the person who presents it.
        const person = ref ? undefined : adPeople().find((f) => f !== product);
        await storyAd.start({ person, reference: brief, places: ref ? await adReference.places(ref.scenes, request.shape) : [], about: person ? `${prompt}\nThe attached person is the first cast member.` : prompt, seconds: request.seconds, product, shape: request.shape, after: $("note"), say,
          done: (out) => { show(out, "video"); dropProduct(product); if (person) dropProduct(person); } });
        return;
      }
      if (request) {
        const product = ref?.product ?? adProduct();
        if (!product) return say("Attach a photo of your product first.");
        const shape = request.shape;
        say("Looking at your product…");
        const ad = await api("/api/studio/adplan", { about: prompt, reference: brief, photo: await adPrompt.place(product, shape) });
        const said = [ad.headline, ad.price, ad.action].filter(Boolean).map((t) => `“${t}”`).join(", ");
        adSteps = [{ type: "adpic", command: `Photo ad: ${ad.scene.split(/[,.;]/)[0].trim()}. Words: ${said}`, ad, shape, product }];
        if (request.video) adSteps.push({ type: "advideo", command: `Turn the picture into a 5 second video with those words: ${ad.motion}`, ad, shape });
      }
      const tinted = textStyle.tint(prompt), quoted = tinted?.who.match(/["“‘']([^"“”‘’']+)["”’']/)?.[1];
      const inPicture = quoted && /\b(text|words?)\b/i.test(prompt);
      const out = inPicture ? { steps: [{ type: "printed", find: quoted, color: tinted.color, words: "" }] } : adSteps ? { steps: adSteps } : people.length ? { steps: [{ type: "people", command: `Put ${people.length === 1 ? "this person" : "these people"} in the photo`, note: prompt, people }] } : await api("/api/studio/assist", { prompt, kind: isVideo() ? "video" : "photo", recent, looking_at: document.querySelector(".about")?.textContent, ...layers.context() });
      if (file !== started) return;
      remember("They asked", prompt);
      if (!out.steps.length) { remember("You replied", out.question); $("ask").value = ""; return say(out.question); }
      if (out.steps.some((s) => s.type === "exact")) say("Making previews…");
      await prepare(out.steps);
      if (file !== started) return;
      steps = out.steps;
      const spot = window.takeSpot?.();
      if (spot) for (const s of steps) if (s.type === "edit" || s.type === "add" || s.type === "printed" || moves(s)) s.spot = spot;
      $("askSteps").replaceChildren(...steps.map(item));
      if (steps.some(price)) for (const li of $("askSteps").children) li.prepend(Object.assign(document.createElement("input"), { type: "checkbox", checked: true, className: "use", ariaLabel: "Include this step" }));
      // Free plans run at once; anything that spends credits waits for a click.
      if (steps.every((s) => !price(s))) { say(""); working = false; return await run(); }
      const me = await fetch("/api/me").then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (file !== started) return;
      balance = me && !me.unlimited && Number.isFinite(me.credits) ? me.credits : null;
      // The list is part of the conversation, so a long one scrolls there and never pushes the picture away.
      const thread = document.querySelector(".thread");
      if (thread && (matchMedia("(min-width:901px)").matches || document.querySelector(".studio.simple"))) thread.append($("askPlan"));
      $("askPlan").hidden = false;
      totals();
      $("askPlan").scrollIntoView({ block: "nearest" });
    } catch (e) {
      // Nothing is charged while planning: credits are only spent when steps run.
      const why = e instanceof TypeError ? "Could not reach the server. Check your connection and try again." : e.message;
      say(/charged/.test(why) ? why : `${why} Nothing was charged.`);
    }
    finally { working = false; }
  };
  $("askRun").onclick = run;
  $("ask").onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("askGo").click(); } };
  $("ask").oninput = clear;
  // A reopened project: the assistant gets its latest messages back, so "do that again" still works.
  document.addEventListener("chatloaded", (e) => (recent = e.detail.slice(-6).map(([who, text]) => `${who === "me" ? "They asked" : "You replied"}: ${text.slice(0, 300)}`)));
  $("file").addEventListener("change", () => { recent = []; changedPicture = false; answer?.(false); adOut.replaceChildren(); clear(); });
})();
