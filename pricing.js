// Credits per minute are worked out from what each engine costs you to run.
const n = (name, fallback) => Number(process.env[name] || fallback);
export const USD_PER_CREDIT = n("USD_PER_CREDIT", 0.01);
export const PACKS = [500, 1500, 5000];

// What each paid action costs, for the public price list. Defaults match the ones charged.
export const actionPrices = () => {
  const p = (name, fallback) => Math.max(0, Math.floor(Number(process.env[name] ?? fallback)) || 0); // as charged
  return {
    photo: p("STUDIO_IMAGE_CREDITS", 15), video: p("STUDIO_VIDEO_CREDITS", 150), exact: p("STUDIO_EXACT_CREDITS", 2),
    captions: p("STUDIO_CAPTION_CREDITS", 5), locate: p("STUDIO_LOCATE_CREDITS", 1), adExport: p("AD_CREDITS", 5),
  };
};

export function rates() {
  const margin = n("MARGIN", 0.4);         // 0.4 = 40% on top of cost
  const busy = n("UTILIZATION", 0.25);     // share of pod hours that are paid for by users
  const fee = n("PAYMENT_FEE", 0.03);      // share lost to payment fees
  if (!(USD_PER_CREDIT > 0 && busy > 0 && busy <= 1 && fee < 1)) return {};
  const credits = (usdPerMinute) =>
    usdPerMinute > 0 ? Math.ceil((usdPerMinute * (1 + margin)) / (1 - fee) / USD_PER_CREDIT) : 0;
  return {
    decart: credits(n("DECART_USD_SECOND", 0.02) * 60), // billed only while live
    styles: credits(n("SD_POD_USD_HOUR", 0) / 60 / busy),
    joy: credits(n("JOY_POD_USD_HOUR", 0) / 60 / busy),
    character: credits(n("CHARACTER_POD_USD_HOUR", 0) / 60 / busy),
    voice: credits(n("VOICE_POD_USD_HOUR", 0) / 60 / busy), // AI voice clone, same GPU-pod pricing shape as styles/joy
  };
}
export const cost = (engine, seconds) => Math.ceil(((rates()[engine] || 0) * seconds) / 60);
