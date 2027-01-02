const $ = (id) => document.getElementById(id);
const send = (message) => chrome.runtime.sendMessage(message);

async function show() {
  const s = await send({ type: "status" });
  $("note").textContent = s.off ? "Turned off. Calls use your normal camera."
    : s.studio ? "Ready. Press Go live, then join your call." : "Open Live Studio and press Go live.";
  $("power").textContent = s.off ? "Turn on" : "Turn off";
  $("power").onclick = async () => { await send({ type: "power", off: !s.off }); show(); };
  $("open").onclick = async () => {
    if (s.site) return chrome.tabs.create({ url: `${s.site}/studio.html` });
    // A copy without a built-in address connects the tab that is open now.
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    await send({ type: "connect", tabId: tab.id });
    show();
  };
  if (!s.site) $("open").textContent = "Connect this tab";
}
show();
