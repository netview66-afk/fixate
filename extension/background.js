// Keeps track of the Live Studio tab and passes call requests to it. Nothing to set up.
const studio = async () => (await chrome.storage.session.get("studio")).studio;

async function connect(tabId) {
  await chrome.scripting.executeScript({ target: { tabId }, files: ["source.js"] });
  await chrome.storage.session.set({ studio: tabId });
}
// The site address is written into the download, so Live Studio can be opened for the person.
const site = () => chrome.runtime.getManifest().content_scripts.find((s) => s.js.includes("source.js"))?.matches[0].replace("/*", "");
// Closing or reloading the Live Studio tab, or restarting the browser, ends the live state.
const gone = async (tabId) => { if (tabId === (await studio())) chrome.storage.local.set({ live: false }); };
chrome.tabs.onRemoved.addListener(gone);
chrome.tabs.onUpdated.addListener((tabId, change) => { if (change.status === "loading") gone(tabId); });
chrome.runtime.onStartup.addListener(() => chrome.storage.local.set({ live: false }));
chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === "install" && site()) chrome.tabs.create({ url: `${site()}/studio.html` });
});

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  (async () => {
    const own = sender.url?.startsWith(chrome.runtime.getURL(""));
    if (message.type === "status" && own) return { studio: Boolean(await studio()), off: Boolean((await chrome.storage.local.get("off")).off), site: site() };
    if (message.type === "power" && own) return chrome.storage.local.set({ off: message.off }).then(() => ({ ok: true }));
    if (message.type === "connect" && own) return connect(message.tabId).then(() => ({ ok: true }));
    // Sent by source.js itself, which only runs in a Live Studio tab.
    if (message.type === "hello") {
      await chrome.storage.session.set({ studio: sender.tab.id });
      return chrome.storage.local.set({ live: Boolean(message.live) }).then(() => ({ ok: true }));
    }
    if (!["offer", "bye"].includes(message.type)) return { error: "Not allowed." };
    if (message.type === "offer" && (await chrome.storage.local.get("off")).off) return { error: "Live Studio camera is turned off." };
    const tab = await studio();
    if (!tab) return { error: "Open Live Studio and press Go live." };
    return chrome.tabs.sendMessage(tab, message);
  })().then(reply, () => reply({ error: "Open Live Studio and press Go live." }));
  return true;
});
