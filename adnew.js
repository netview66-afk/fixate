// An ad from the prompt box: the AI reads the request, and the app draws the words itself.
export const AD_PLAN = `A business owner asks for an ad around a photo of their product. Reply with JSON only: {"headline":"","price":"","action":"","scene":"","motion":""}.
Follow what they ask. headline (under 45 characters) is the big line. price is copied exactly from their request, or "". action (under 22) is what the buyer should do.
scene (under 250, English) is the setting, surface, light and mood around the product: no words, logos, signs, people or other brands.
motion (under 200, English) is a gentle camera or light movement for a short video; the product itself does not change.
Use words they put in quotes exactly. Write headline and action in their language. Never invent prices, discounts, delivery times, ratings, awards, health claims or contact details.`;

// Cuts each part to length. A number the owner never typed empties that part.
export function checkAd(out, said) {
  const known = new Set(said.match(/\d+/g) ?? []);
  const text = (k, max) => (typeof out?.[k] === "string" ? out[k].trim().slice(0, max) : "");
  const truthful = (v) => ((v.match(/\d+/g) ?? []).every((n) => known.has(n)) ? v : "");
  const ad = { headline: truthful(text("headline", 45)), price: truthful(text("price", 24)), action: truthful(text("action", 22)), scene: text("scene", 250), motion: text("motion", 200) || "slow push in" };
  return ad.scene && ad.headline ? ad : null;
}

export const videoRequest = (mime, data, motion, aspect, seconds = 5) => ({
  model: process.env.GEMINI_VIDEO_MODEL || "gemini-omni-1.2-flash",
  input: [{ type: "user_input", content: [{ type: "image", mime_type: mime, data }, { type: "text", text: `Animate this advertising picture: ${motion}. Keep the product exactly as it is, with the same shape, colours and labels. Add no words, logos or people. Keep the framing steady.` }] }],
  response_format: { type: "video", aspect_ratio: aspect, duration: `${seconds}s` },
  generation_config: { video_config: { task: "image_to_video" } },
});
