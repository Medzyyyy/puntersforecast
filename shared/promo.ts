export const MAY_PROMO_TIER = "may2026_promo";

export const MAY_PROMO_END = new Date("2026-05-31T23:59:59.999Z");

export const MAY_PROMO_LABEL = "May 2026 Free Pro Punter";

export function isMayPromoActive(now: Date = new Date()): boolean {
  return now.getTime() <= MAY_PROMO_END.getTime();
}
