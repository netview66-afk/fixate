// Simple chat on a wide screen: the conversation on the left, the picture in the middle.
(() => {
  const studio = document.querySelector(".studio"), thread = document.querySelector(".thread");
  const toggle = Object.assign(document.createElement("button"), { type: "button", className: "chatToggle", textContent: "Hide chat" });
  toggle.onclick = () => {
    const hidden = studio.classList.toggle("noChat");
    toggle.textContent = hidden ? "Show chat" : "Hide chat";
  };
  document.querySelector(".topbar").prepend(toggle);
  new MutationObserver(() => {
    // Typing dots while the reply is still on its way.
    for (const say of thread.querySelectorAll(".them")) say.classList.toggle("typing", /^(Working|Planning)…$/.test(say.textContent));
    // The closing reply reads after the ticked steps, not above them.
    const card = thread.lastElementChild;
    let reply = card?.previousElementSibling;
    while (reply?.hidden) reply = reply.previousElementSibling; // the used price list
    if (card?.matches(".plan") && reply?.matches(".them") && /^(Done|Stopped|Undone|Here is)/.test(reply.textContent)) card.after(reply);
    // A finished request leaves the box empty. A failed one stays, ready to fix and resend.
    const ask = document.getElementById("ask"), sent = [...thread.querySelectorAll(".me")].pop();
    if (/^(Done|Here is)/.test(thread.lastElementChild?.textContent) && ask.value.trim() === sent?.textContent) ask.value = "";
    thread.scrollTop = thread.scrollHeight;
  }).observe(thread, { childList: true, subtree: true, characterData: true });
})();
// The box floats under the picture: keep that much room free, and keep the examples with it.
(() => {
  const studio = document.querySelector(".studio"), box = document.querySelector(".prompter > .ask"), tries = document.querySelector(".tries");
  new ResizeObserver(() => box.offsetHeight && studio.style.setProperty("--askH", `${box.offsetHeight + 24}px`)).observe(box);
  const place = () => { if (studio.classList.contains("simple")) box.prepend(tries); };
  new MutationObserver(place).observe(studio, { attributeFilter: ["class"] });
  place();
})();
