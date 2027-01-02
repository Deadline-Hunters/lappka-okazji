import type { Coupon, CouponFilter } from "./types";

const ENDING_SOON_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

// The "Kończą się wkrótce" chip covers offers that expire within a week. Expired
// coupons are not "ending soon", even on the day they lapse.
export function isEndingSoon(coupon: Coupon, now = Date.now()) {
  if (!coupon.validUntil) return false;

  const timeLeft = new Date(coupon.validUntil).getTime() - now;
  return timeLeft >= 0 && timeLeft <= ENDING_SOON_DAYS * DAY_MS;
}

// Fields the coupon search matches against. Codes are included so people can find
// an offer by typing (part of) the code they want to use.
export function couponSearchFields(coupon: Coupon) {
  return [
    coupon.brandName,
    coupon.title,
    coupon.description,
    coupon.categoryLabel,
    coupon.discountLabel,
    coupon.code,
    coupon.qrCode,
  ];
}

// Whether a coupon belongs to the selected chip. "ending_soon" also drops expired
// offers, in case one slips past the query filter.
export function matchesCouponFilter(
  coupon: Coupon,
  filter: CouponFilter,
  now = Date.now(),
) {
  switch (filter) {
    case "ending_soon":
      return isEndingSoon(coupon, now);
    case "code":
      return Boolean(coupon.hasCode ?? coupon.code);
    case "qr":
      return Boolean(coupon.hasQrCode ?? coupon.qrCode);
    default:
      return true;
  }
}
