// Added to the Live Studio tab when the person presses Connect. Passes call requests to the page.
if (!window.liveStudioSource) {
  window.liveStudioSource = true;
  const waiting = new Map();
  let next = 0;
  window.addEventListener("message", ({ source, data }) => {
    if (source !== window || data?.from !== "live-studio-app") return;
    waiting.get(data.id)?.(data.error ? { error: data.error } : { sdp: data.sdp, silent: data.silent });
    waiting.delete(data.id);
  });
  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (message.type === "bye") return void window.postMessage({ from: "live-studio-extension", bye: message.call }, location.origin);
    if (message.type !== "offer") return;
    const id = ++next;
    waiting.set(id, reply);
    window.postMessage({ from: "live-studio-extension", id, call: message.call, sdp: message.sdp }, location.origin);
    return true;
  });
}
window.postMessage({ from: "live-studio-extension", connected: true }, location.origin);
// Tell the extension where Live Studio is and whether it is live.
if (!window.liveStudioHello) {
  window.liveStudioHello = () => chrome.runtime.sendMessage({ type: "hello", live: document.body.dataset.state === "live" }).catch(() => {});
  window.liveStudioHello();
  new MutationObserver(window.liveStudioHello).observe(document.body, { attributeFilter: ["data-state"] });
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && window.liveStudioHello());
}
