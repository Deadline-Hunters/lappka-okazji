/** Affiliate coupon displayed in the Coupons tab. */
export type Coupon = {
  /** Stable identifier of the coupon coming from the backend. */
  id: string;
  /** Display name of the partner or brand. */
  brandName: string;
  /** Optional URL of the brand logo image. */
  brandLogoUrl?: string;
  /** Optional background color shown behind the logo while it loads. */
  brandLogoBackground?: string;
  /** Human-readable category or context line, e.g. "Kawiarnie stacjonarne". */
  categoryLabel: string;

  /** Short marketing title of the offer. */
  title: string;
  /** Optional longer description of what the offer includes. */
  description?: string;

  /** Optional current price in PLN. */
  price?: number;
  /** Optional regular price in PLN, displayed struck through. */
  oldPrice?: number;
  /** Optional discount or offer label, e.g. "-30%" or "2 za 1". */
  discountLabel?: string;

  /** ISO date after which the coupon can no longer be used. */
  validUntil?: string;

  /** Optional text code the user can show or type at checkout (present after claim). */
  code?: string;
  /** Optional payload encoded into the QR code popup (present after claim). */
  qrCode?: string;

  /** Total pool size of this coupon. */
  totalQuantity?: number;
  /** How many units have been claimed across all users. */
  claimedCount?: number;
  /** Number of final units reserved for verified users (10%, rounded up). */
  reservedQuantity?: number;
  /** Whether the coupon defines a text code (even before claiming). */
  hasCode?: boolean;
  /** Whether the coupon defines a QR code (even before claiming). */
  hasQrCode?: boolean;
  /** Whether the signed-in user has already claimed this coupon. */
  isClaimedByMe?: boolean;
};

export type ClaimCouponResult = {
  couponId: string;
  code?: string;
  qrCode?: string;
  claimedCount: number;
  totalQuantity: number;
};

export type CouponFilter = "all" | "ending_soon" | "code" | "qr";

export const COUPON_FILTERS: { id: CouponFilter; label: string }[] = [
  { id: "all", label: "Wszystkie" },
  { id: "ending_soon", label: "Kończą się wkrótce" },
  { id: "code", label: "Z kodem" },
  { id: "qr", label: "Z kodem QR" },
];
