// AI planner: turns free wording into steps the editor already knows how to run.
const EFFECTS = ["brighter", "darker", "warmer", "cooler", "blurry", "black and white", "more colourful"];
const TYPES = ["select", "layer", "animate", "add", "text", "brand", "place", "exact", "edit"];
const WHERE = ["on", "above", "below"];
const BASE = ["exact", "edit"]; // these replace the picture or video itself

export const PLANNER = `You plan edits for a photo and video editor. Reply with JSON only: {"steps":[...],"question":""}.
Use at most 6 steps. Prefer free or cheap steps over "edit".
{"type":"select","effect":one of ${EFFECTS.join("|")},"target":"face"|"sky"|"background"|...} photos only: one effect on one part of the base photo. Several on one target add up.
{"type":"layer","command":C} changes an existing layer. C is exactly one of: "make NAME bigger|smaller" (optionally "a bit" or "much" before that word), "move NAME to the top left" (or another corner, side or center), "move NAME left|right|up|down by 20px", "rotate NAME 30 degrees", "set NAME opacity 50%", "hide|show|delete|duplicate|flip NAME", "bring NAME to front", "send NAME to back", "make NAME a circle", "round corners of NAME", "restore NAME", "increase|decrease brightness|contrast|saturation|shadows|midtones|highlights of NAME".
{"type":"animate","command":C} videos only, layers only. C joins with ", then ": "fade NAME in|out", "pop NAME in", "reveal NAME word by word" or "letter by letter" (text layers only, a step of its own), "slide NAME to the top right", "grow NAME", "shrink NAME", "spin NAME", each optionally followed by "with a bounce" or "with overshoot", then optionally "over 2s".
{"type":"add","command":"add a red balloon at the top left"} generates one new object as a layer.
{"type":"text","command":"THE EXACT WORDS"} adds a text layer in the middle; move it with a layer step.
{"type":"brand","command":"add our logo"} places the saved logo, offer or order line. Its logo layer is named "logo".
{"type":"place","name":NAME,"target":"cup","where":"on"|"above"|"below","follow":true|false} moves a layer onto something visible in the picture or video. "follow" (videos only) makes it move with that thing. To keep a layer with whatever is already under it, give an empty target and follow true. NAME must be listed or made by an earlier step: add the layer first if needed. Never use "edit" just to put a layer somewhere.
{"type":"exact","command":C} trim, speed, mute, crop, resize, or rotate, flip or recolour the WHOLE picture.
{"type":"edit","command":C} any other generative change to the picture or video, such as removing an object.
NAME is a listed layer name, or "it" for the selected layer or the one a previous step just made.
"exact" and "edit" change the picture itself: list them first. Earlier requests, if given, are only context for words like "that"; plan only the new request. If the request is unclear or impossible, return no steps and a short question.`;

// Never trust the model: one bad step rejects the whole plan.
export function checkPlan(plan, video) {
  const text = (v, n) => (typeof v === "string" ? v.trim().slice(0, n) : "");
  let steps = [];
  for (const s of Array.isArray(plan?.steps) ? plan.steps.slice(0, 6) : []) {
    const type = s?.type, command = text(s?.command, type === "text" ? 80 : 300), target = text(s?.target, 40).toLowerCase();
    const name = text(s?.name, 40), follow = video && s?.follow === true;
    const ok = TYPES.includes(type) && (type === "select" ? !video && EFFECTS.includes(s.effect) && target
      : type === "place" ? name && (target || follow) : command) && !(type === "animate" && !video);
    if (!ok) return { steps: [], question: "I couldn’t plan that. Try saying it another way." };
    steps.push(type === "select" ? { type, effect: s.effect, target }
      : type === "place" ? { type, name, target, where: WHERE.includes(s.where) ? s.where : "on", follow }
      : { type, command });
  }
  // Changes to the picture itself run first, so layers then sit on top of the finished picture.
  steps.sort((x, y) => BASE.includes(y.type) - BASE.includes(x.type));
  return { steps, question: steps.length ? "" : text(plan?.question, 200) || "What would you like to change?" };
}
