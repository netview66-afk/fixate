// Timers that keep their speed when the tab is in the background. Ordinary page timers slow to
// about once a second there, which would freeze a live stream while you read the chat.
const source = `const t = {}; onmessage = ({ data: [id, ms, repeat] }) => {
  if (ms === null) { clearTimeout(t[id]); clearInterval(t[id]); delete t[id]; return; }
  t[id] = (repeat ? setInterval : setTimeout)(() => postMessage(id), ms);
};`;
const worker = new Worker(URL.createObjectURL(new Blob([source], { type: "text/javascript" })));
const calls = new Map();
let next = 0;
worker.onmessage = ({ data: id }) => {
  const call = calls.get(id);
  if (!call) return;
  if (!call.repeat) calls.delete(id);
  call.fn();
};
const add = (fn, ms, repeat) => {
  calls.set(++next, { fn, repeat });
  worker.postMessage([next, ms, repeat]);
  return next;
};
export const after = (fn, ms) => add(fn, ms, false);
export const every = (fn, ms) => add(fn, ms, true);
export const cancel = (id) => { calls.delete(id); worker.postMessage([id, null]); };
