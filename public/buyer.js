// Spots comments that sound like a buyer. It only highlights; the seller decides what to do.
// Add the phrases your own buyers use.
(() => {
  const BUYER = [
    /\bhow much\b/, /\bprice\b/, /\bhow (e|much e) (cost|be)\b/, /\bwetin be (the )?(price|amount)\b/, /\bcost\b/,
    /\bi (want|need|wan|go take|will take|'?ll take)\b(?! (to (say|ask|know|greet)|say))/,
    /\b(want|wan|like) to (buy|order|pay)\b/, /\bwan (buy|order|pay)\b/, /\border\b/,
    /\b(do you|una( dey)?|can you) (deliver|send|ship)\b/, /\bdelivery\b/,
    /\b(is it |e )?(still )?(dey )?available\b/, /\baccount (number|details)\b/,
  ];
  globalThis.isBuyer = (text) => {
    const t = String(text).toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, " ");
    return BUYER.some((pattern) => pattern.test(t));
  };
})();
