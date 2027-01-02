// In-app replacement for confirm(). Resolves true only when the action button is pressed;
// Cancel, Escape and a tap outside all resolve false. Questions are shown one at a time.
(() => {
  let queue = Promise.resolve();
  const make = (tag, props) => Object.assign(document.createElement(tag), props);
  function show(title, { text = "", ok = "Continue", cancel = "Cancel", danger = false } = {}) {
    return new Promise((done) => {
      const no = make("button", { type: "button", textContent: cancel });
      const yes = make("button", { type: "button", textContent: ok, className: danger ? "danger" : "primary" });
      const box = make("dialog", { className: "ask" });
      const actions = make("div", { className: "askActions" });
      actions.append(no, yes);
      box.append(make("h2", { id: "askTitle", textContent: title }));
      if (text) box.append(make("p", { id: "askText", textContent: text }));
      box.append(actions);
      box.setAttribute("aria-labelledby", "askTitle");
      if (text) box.setAttribute("aria-describedby", "askText");
      let answer = false;
      no.onclick = () => box.close();
      yes.onclick = () => { answer = true; box.close(); };
      // Keep taps and keys here, so panels and shortcuts behind do not react to them.
      box.addEventListener("keydown", (e) => e.stopPropagation());
      box.addEventListener("click", (e) => {
        e.stopPropagation();
        const r = box.getBoundingClientRect();
        if (e.target === box && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) box.close();
      });
      box.addEventListener("close", () => { box.remove(); done(answer); });
      document.body.append(box);
      box.showModal();
      no.focus(); // a stray Enter never spends credits or deletes anything
    });
  }
  window.askUser = (title, options) => (queue = queue.then(() => show(title, options)));
})();
