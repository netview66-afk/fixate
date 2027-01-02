// Passes one request from the call page to the extension and the answer back.
window.addEventListener("message", ({ source, data }) => {
  if (source !== window || data?.from !== "live-studio-device") return;
  if (data.bye) return void chrome.runtime.sendMessage({ type: "bye", call: data.bye }).catch(() => {});
  const answer = (reply) => window.postMessage({ from: "live-studio-bridge", id: data.id, ...reply }, location.origin);
  chrome.runtime.sendMessage({ type: "offer", call: data.id, sdp: data.sdp }).then((r) => answer(r ?? { error: "Live Studio did not answer." }), () => answer({ error: "Reload this page: the Live Studio extension was restarted." }));
});

// Pick Live Studio by itself only while it is live and not turned off, so ordinary calls are untouched.
const share = () => chrome.storage.local.get(["off", "live"]).then(({ off, live }) => window.postMessage({ from: "live-studio-bridge", auto: !off && !!live }, location.origin));
chrome.storage.onChanged.addListener(share);
share();
