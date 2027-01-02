// Typing as fast as talking: word and phrase completion from what this person already says. Pure, so it is easy to test.
export const BIG = ["I love you", "Give me a moment", "Can you repeat that?", "Yes", "No", "Thank you", "Hello", "Sorry, I did not catch that"];

// Common things people say, so completion helps from the first day.
export const COMMON = [
  "Hello, how are you?", "Good morning", "Good afternoon", "Good evening", "Goodbye, talk soon", "I am fine, thank you", "How are you?",
  "Yes, that works for me", "No, thank you", "Yes please", "No problem", "That sounds good", "I agree", "I do not agree", "I am not sure",
  "Can you say that again?", "Can you repeat that, please?", "Can you speak more slowly?", "Can you explain that?", "I did not understand",
  "Please wait a moment", "Give me a second", "Let me think about it", "I will get back to you", "Let me check and tell you",
  "I can hear you", "I cannot speak right now, so I am typing", "Thank you very much", "Thank you for waiting", "You are welcome",
  "I am sorry", "Sorry, I missed that", "Excuse me", "Please go on", "That is interesting", "Tell me more", "What do you think?",
  "What time is good for you?", "Where are you?", "Can we do this tomorrow?", "I need a little more time", "I will send it to you",
  "Please send me a message", "I am happy to help", "How can I help you?", "Is there anything else?", "Have a nice day",
  "I love you", "I miss you", "Take care", "See you soon", "Congratulations", "Well done", "I am on my way", "I am ready",
];

const words = (t) => String(t).toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];

/**
 * Up to `max` ways to finish what is being typed.
 * pool: { suggested: [], recent: [], saved: [] }, each most-important first. The AI's suggestions come first,
 * then what this person said lately, then their saved phrases, then common phrases.
 */
export function complete(text, pool = {}, max = 4) {
  const typed = String(text).replace(/^\s+/, "");
  if (!typed) return [];
  const lower = typed.toLowerCase(), all = [...(pool.suggested ?? []), ...(pool.recent ?? []), ...(pool.saved ?? []), ...COMMON];
  const out = [], seen = new Set();
  const add = (s) => { if (!seen.has(s.toLowerCase()) && out.length < max) { seen.add(s.toLowerCase()); out.push(s); } };
  for (const phrase of all) if (phrase.length > typed.length && phrase.toLowerCase().startsWith(lower)) add(phrase);
  // Not the start of any phrase: finish the word being typed, from words this person uses most.
  const last = /(\S+)$/.exec(typed)?.[1];
  if (out.length < max && last && last.length >= 2 && !/\s$/.test(typed)) {
    const bare = last.toLowerCase(), count = new Map();
    for (const p of all) for (const w of words(p)) if (w.length > bare.length && w.startsWith(bare)) count.set(w, (count.get(w) ?? 0) + 1);
    const ranked = [...count].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length).map(([w]) => w);
    for (const w of ranked) add(typed.slice(0, -last.length) + (last[0] !== last[0].toLowerCase() ? w[0].toUpperCase() + w.slice(1) : w));
  }
  return out;
}

/** A list with this phrase moved to the front, no repeats, at most `max` long. */
export const remember = (list, phrase, max = 50) => {
  const p = String(phrase).trim();
  return p ? [p, ...list.filter((x) => x.toLowerCase() !== p.toLowerCase())].slice(0, max) : list;
};
