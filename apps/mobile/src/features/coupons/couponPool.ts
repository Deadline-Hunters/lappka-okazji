export type CouponPoolPhase =
  "claimed" | "general" | "reserved_verified" | "sold_out";

export type CouponPoolInput = {
  totalQuantity: number;
  claimedCount: number;
  isClaimedByMe: boolean;
  isUserVerified: boolean;
};

export type CouponPoolStatus = {
  remainingTotal: number;
  remainingGeneral: number;
  reservedQuantity: number;
  phase: CouponPoolPhase;
  canClaim: boolean;
};

/**
 * Matches SQL `public.coupon_reserved_quantity(p_total)`:
 * reserves the last 10% (rounded up) for verified users when total > 1.
 */
export function getReservedQuantity(totalQuantity: number): number {
  const safeTotal = Number.isFinite(totalQuantity)
    ? Math.max(0, Math.trunc(totalQuantity))
    : 0;
  if (safeTotal <= 1) {
    return 0;
  }
  return Math.ceil(safeTotal * 0.1);
}

export function getGeneralPoolLimit(totalQuantity: number): number {
  const safeTotal = Number.isFinite(totalQuantity)
    ? Math.max(0, Math.trunc(totalQuantity))
    : 0;
  return safeTotal - getReservedQuantity(safeTotal);
}

export function getCouponPoolStatus(input: CouponPoolInput): CouponPoolStatus {
  const total = Math.max(0, Math.trunc(input.totalQuantity));
  const claimed = Math.max(0, Math.min(Math.trunc(input.claimedCount), total));
  const reservedQuantity = getReservedQuantity(total);
  const generalLimit = total - reservedQuantity;
  const remainingTotal = total - claimed;
  const remainingGeneral = Math.max(0, generalLimit - claimed);

  if (input.isClaimedByMe) {
    return {
      remainingTotal,
      remainingGeneral,
      reservedQuantity,
      phase: "claimed",
      canClaim: false,
    };
  }

  if (remainingTotal <= 0) {
    return {
      remainingTotal: 0,
      remainingGeneral: 0,
      reservedQuantity,
      phase: "sold_out",
      canClaim: false,
    };
  }

  if (remainingGeneral > 0) {
    return {
      remainingTotal,
      remainingGeneral,
      reservedQuantity,
      phase: "general",
      canClaim: true,
    };
  }

  return {
    remainingTotal,
    remainingGeneral: 0,
    reservedQuantity,
    phase: "reserved_verified",
    canClaim: input.isUserVerified,
  };
}
