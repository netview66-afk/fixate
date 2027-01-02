// Speak instead of typing. The words go into the box; nothing is sent until you press the button.
(() => {
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  const input = document.getElementById("ask"), go = document.getElementById("askGo");
  if (!Speech || !go) return; // browsers without speech recognition get no button
  const mic = Object.assign(document.createElement("button"), { type: "button", className: "mic", title: "Speak your request" });
  mic.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
  go.before(mic);
  let listening = null;
  const show = (on) => { mic.setAttribute("aria-pressed", on); mic.setAttribute("aria-label", on ? "Stop listening" : "Speak your request"); };
  const say = (text) => (document.getElementById("note").textContent = text);
  const stop = () => { listening?.abort(); listening = null; show(false); };
  show(false);
  mic.onclick = () => {
    if (listening) return listening.stop(); // keeps the last words
    const r = new Speech(), before = input.value.trim();
    Object.assign(r, { lang: navigator.language || "en-US", interimResults: true, continuous: true });
    r.onresult = (e) => {
      const heard = [...e.results].map((x) => x[0].transcript).join("").trim();
      input.value = [before, heard].filter(Boolean).join(" ").slice(0, input.maxLength);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };
    r.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") say("Allow the microphone in your browser to speak your request.");
      else if (e.error !== "aborted" && e.error !== "no-speech") say("Voice typing did not work. You can still type.");
    };
    r.onend = () => { if (listening === r) { listening = null; show(false); input.focus(); } };
    try { r.start(); listening = r; show(true); } catch { say("Voice typing did not start. You can still type."); }
  };
  // Sending or typing ends the listening, so late words never overwrite the box.
  go.addEventListener("click", stop, true);
  input.addEventListener("keydown", stop);
})();
