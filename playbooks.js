// Starting recipes for each kind of product. They follow general short-ad advice (product and price early, sound, words on screen, a clear last step).
// They are not proven sellers yet: change them as real sales show what works. Each shot: seconds (15 in all) and the kinds of photo wanted, best first.
const U = ["use", "detail", "whole"], D = ["detail", "use", "whole"], Wh = ["whole", "use", "detail"], P = ["whole", "detail", "use"];
const book = (seconds, kinds, beat, transition) => ({ seconds, kinds, beat, transition });
export const PLAYBOOKS = {
  food: book([2.5, 3, 3.5, 3.5, 2.5], [D, U, Wh, P, U], 0.5, "fade"), // close-up of the food first
  fashion: book([2, 2.5, 3, 4, 3.5], [U, D, U, P, U], 0.5, "smoothleft"), // worn first, quick cuts
  beauty: book([3, 3.5, 3.5, 3, 2], [U, D, U, P, Wh], 1, "fade"), // calm
  gadget: book([2.5, 3, 3, 4, 2.5], [U, D, D, P, Wh], 0.5, "smoothleft"), // in use, then features
  home: book([3, 3.5, 3.5, 3, 2], [Wh, D, U, P, Wh], 1, "fade"),
  other: book([3, 3, 3, 3, 3], [U, D, Wh, P, U], 0.5, "fade"),
};
