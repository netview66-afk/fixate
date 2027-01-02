// Turns a reference photo into words about its look, for engines that only understand text.
// People are left out on purpose: this copies a style, never anyone's face or likeness.
export const INSTRUCTION = `Describe only the visual style of this picture as a short comma-separated prompt:
art style, colour palette, lighting, texture, mood and the setting behind any subject.
Never mention or describe any person, face, body, clothing on a person, name, brand or written words.
At most 180 characters. Reply with the prompt only.`;

export async function describeStyle(image, send = fetch) {
  const m = String(image).match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!m) throw new Error("Choose a JPEG, PNG or WebP picture.");
  const model = process.env.GEMINI_TEXT_MODEL || "gemini-3.1-flash-lite";
  const r = await send(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY },
    body: JSON.stringify({ contents: [{ parts: [{ text: INSTRUCTION }, { inlineData: { mimeType: m[1], data: m[2] } }] }] }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!r.ok) throw new Error("Could not read that picture. Try again.");
  const text = (await r.json()).candidates?.[0]?.content?.parts?.[0]?.text?.replace(/\s+/g, " ").trim().slice(0, 200);
  if (!text) throw new Error("Could not read a style from that picture. Try another.");
  return text;
}
