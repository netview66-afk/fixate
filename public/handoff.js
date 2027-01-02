// Opens an ad sent from "Three ads from a photo": the photo first, then the rest as layers.
(async () => {
  if (location.hash !== "#ad") return;
  const note = (t) => (document.getElementById("note").textContent = t);
  try {
    const ad = JSON.parse(sessionStorage.getItem("adHandoff"));
    window.history.replaceState(null, "", location.pathname);
    const blob = await (await fetch(ad.photo)).blob();
    open(new File([blob], "ad.jpg", { type: "image/jpeg" }));
    const photo = document.getElementById("photo");
    for (let i = 0; i < 100 && photo.naturalWidth !== ad.W; i++) await new Promise((r) => setTimeout(r, 100));
    if (photo.naturalWidth !== ad.W || photo.naturalHeight !== ad.H) throw new Error("size");
    await layers.adopt(ad);
    sessionStorage.removeItem("adHandoff");
    note("Your ad is open as layers. Tap any word to change it.");
  } catch (e) { console.error(e); note("The ad could not be opened. Go back and try again."); }
})();
