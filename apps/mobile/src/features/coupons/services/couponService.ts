import type { Database } from "@/lib/database.types";
import { supabase } from "@/lib/supabase";
import { couponsMessages } from "@/messages";

import type { ClaimCouponResult, Coupon } from "../types";

type AvailableCouponRow =
  Database["public"]["Functions"]["list_available_coupons"]["Returns"][number];

type RpcError = {
  code?: string;
  message?: string;
};

export function mapAvailableCouponRow(row: AvailableCouponRow): Coupon {
  return {
    id: row.id,
    brandName: row.brand_name,
    brandLogoUrl: row.brand_logo_url || undefined,
    brandLogoBackground: row.brand_logo_background ?? undefined,
    categoryLabel: `${row.category_emoji} ${row.category_label}`,
    title: row.title,
    description: row.description ?? undefined,
    price: row.price ?? undefined,
    oldPrice: row.old_price ?? undefined,
    discountLabel: row.discount_label ?? undefined,
    validUntil: row.valid_until ?? undefined,
    code: row.code ?? undefined,
    qrCode: row.qr_code ?? undefined,
    totalQuantity: row.total_quantity,
    claimedCount: row.claimed_count,
    reservedQuantity: row.reserved_quantity,
    hasCode: row.has_code,
    hasQrCode: row.has_qr_code,
    isClaimedByMe: row.is_claimed_by_me,
  };
}

export function mapClaimCouponError(error: RpcError): Error {
  const msg = (error.message ?? "").toLowerCase();

  if (error.code === "28000" || msg.includes("authentication required")) {
    return new Error(couponsMessages.errors.claimAuthRequired);
  }
  if (msg.includes("account is banned")) {
    return new Error(couponsMessages.errors.claimAccountBanned);
  }
  if (msg.includes("reserved for verified")) {
    return new Error(couponsMessages.errors.claimReservedForVerified);
  }
  if (msg.includes("sold out")) {
    return new Error(couponsMessages.errors.claimSoldOut);
  }
  if (msg.includes("expired")) {
    return new Error(couponsMessages.errors.claimExpired);
  }
  if (error.code === "23503" || msg.includes("unknown coupon")) {
    return new Error(couponsMessages.errors.claimNotFound);
  }

  return new Error(couponsMessages.errors.claimFailed);
}

/**
 * Fetches active coupons with pool availability from Supabase.
 * Codes and QR payloads stay masked until claimed by the signed-in user.
 */
export async function fetchCoupons(): Promise<Coupon[]> {
  const { data, error } = await supabase.rpc("list_available_coupons");

  if (error) {
    console.error("[couponService] Failed to fetch coupons:", error.message);
    throw new Error(couponsMessages.errors.loadFailed);
  }

  return (data ?? []).map(mapAvailableCouponRow);
}

/**
 * Atomically claims one unit of a coupon for the signed-in user.
 */
export async function claimCoupon(
  couponId: string,
): Promise<ClaimCouponResult> {
  const { data, error } = await supabase
    .rpc("claim_coupon", { p_coupon_id: couponId })
    .maybeSingle();

  if (error) {
    console.error("[couponService] Failed to claim coupon:", error.message);
    throw mapClaimCouponError(error);
  }

  if (!data) {
    throw new Error(couponsMessages.errors.claimFailed);
  }

  return {
    couponId: data.coupon_id,
    code: data.code ?? undefined,
    qrCode: data.qr_code ?? undefined,
    claimedCount: data.claimed_count,
    totalQuantity: data.total_quantity,
  };
}
